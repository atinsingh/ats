// Package ratelimit implements the receiver's abuse limits (README, "Abuse limits: the model"):
//
//   - Global cap on open connections. (Concurrent processing and the body byte budget are global
//     caps held by smtpd; this package clamps each network's share of them.)
//   - Every client is counted at network levels: IPv4 /32 and /24, IPv6 /64, /56 and /48. Wider
//     levels multiply the per-network values by a factor, but a level's share of any global
//     resource is clamped to a quarter of the global cap. Any level over refuses.
//   - One failed-recipient ceiling per network level per hour. Over it, smtpd answers every RCPT
//     from that network with the same temporary failure, without a lookup.
//   - The table is bounded. Idle entries not at a limit are evicted least recently used first
//     (O(1)); held or busy entries are never evicted, and a newcomer is refused instead.
package ratelimit

import (
	"container/heap"
	"container/list"
	"net"
	"sync"
	"time"
)

// Limits are the per-network values for the narrowest level (/32 or /64) and the global caps used
// to clamp every level's share. Zero means no limit for that dimension.
type Limits struct {
	MaxConcurrent      int // open connections per network
	ConnsPerMinute     int
	MessagesPerHour    int
	MaxDataPerNetwork  int // bodies in flight per network
	FailedRcptsPerHour int // the failed-recipient ceiling

	// Global caps; a level's share is clamped to a quarter of each.
	MaxConnections    int
	MaxConcurrentData int
	DataByteBudget    int64

	IPv4Factor24 int // default 4
	IPv6Factor56 int // default 4
	IPv6Factor48 int // default 16

	MaxTracked int // default 100,000
}

// Share is the fraction of a global cap one network level may hold (1/Share).
const Share = 4

type entry struct {
	key    string
	factor int

	concLimit int
	connLimit int
	msgLimit  int
	dataLimit int
	byteLimit int64
	failLimit int

	active     int
	connStart  time.Time
	conns      int
	msgStart   time.Time
	msgs       int
	failStart  time.Time
	fails      int
	dataActive int
	bytes      int64

	lru        *list.Element
	heapIdx    int
	throttleTo time.Time
}

// Limiter is safe for concurrent use.
type Limiter struct {
	lim Limits
	now func() time.Time

	mu       sync.Mutex
	entries  map[string]*entry
	idle     *list.List // least recently used first
	waiting  expiryHeap // held entries by hold end
	inFlight int
}

// New builds a limiter. now may be nil (time.Now).
func New(lim Limits, now func() time.Time) *Limiter {
	if now == nil {
		now = time.Now
	}
	def := func(v *int, d int) {
		if *v <= 0 {
			*v = d
		}
	}
	def(&lim.IPv4Factor24, 4)
	def(&lim.IPv6Factor56, 4)
	def(&lim.IPv6Factor48, 16)
	def(&lim.MaxTracked, 100_000)
	return &Limiter{lim: lim, now: now, entries: map[string]*entry{}, idle: list.New()}
}

type level struct {
	key    string
	factor int
}

func (l *Limiter) levels(ip net.IP) []level {
	if ip == nil {
		return []level{{"unknown", 1}}
	}
	if v4 := ip.To4(); v4 != nil {
		return []level{
			{v4.String(), 1},
			{v4.Mask(net.CIDRMask(24, 32)).String() + "/24", l.lim.IPv4Factor24},
		}
	}
	return []level{
		{ip.Mask(net.CIDRMask(64, 128)).String() + "/64", 1},
		{ip.Mask(net.CIDRMask(56, 128)).String() + "/56", l.lim.IPv6Factor56},
		{ip.Mask(net.CIDRMask(48, 128)).String() + "/48", l.lim.IPv6Factor48},
	}
}

// Key is the narrowest network an address is counted under.
func Key(ip net.IP) string {
	if ip == nil {
		return "unknown"
	}
	if v4 := ip.To4(); v4 != nil {
		return v4.String()
	}
	return ip.Mask(net.CIDRMask(64, 128)).String() + "/64"
}

func clamp(v, global int) int {
	if global > 0 && v > global/Share {
		return global / Share
	}
	return v
}

func (l *Limiter) newEntry(key string, f int, now time.Time) *entry {
	e := &entry{
		key: key, factor: f,
		concLimit: clamp(l.lim.MaxConcurrent*f, l.lim.MaxConnections),
		connLimit: l.lim.ConnsPerMinute * f,
		msgLimit:  l.lim.MessagesPerHour * f,
		dataLimit: clamp(l.lim.MaxDataPerNetwork*f, l.lim.MaxConcurrentData),
		failLimit: l.lim.FailedRcptsPerHour * f,
		connStart: now, msgStart: now, failStart: now, heapIdx: -1,
	}
	if l.lim.DataByteBudget > 0 {
		e.byteLimit = l.lim.DataByteBudget / Share
	}
	return e
}

// Reason says which limit refused.
type Reason string

const (
	OK            Reason = ""
	TooConcurrent Reason = "concurrent"
	TooFrequent   Reason = "per_minute"
	TooMany       Reason = "tracked_full"
	TooManyTotal  Reason = "total_connections"
)

// lookup finds or creates the entries for ip, detached from the eviction lists until settled, so
// creating one level can never evict another level of the same address.
func (l *Limiter) lookup(ip net.IP, now time.Time) ([]*entry, Reason) {
	lv := l.levels(ip)
	out := make([]*entry, 0, len(lv))
	for _, v := range lv {
		e, ok := l.entries[v.key]
		if !ok {
			if len(l.entries) >= l.lim.MaxTracked && !l.evictOne(now) {
				l.settleAll(out, now)
				return nil, TooMany
			}
			e = l.newEntry(v.key, v.factor, now)
			l.entries[v.key] = e
		}
		l.detach(e)
		out = append(out, e)
	}
	return out, OK
}

func (l *Limiter) settleAll(es []*entry, now time.Time) {
	for _, e := range es {
		l.settle(e, now)
	}
}

func roll(start *time.Time, count *int, now time.Time, window time.Duration) {
	if now.Sub(*start) >= window {
		*start, *count = now, 0
	}
}

// OpenConn counts a new connection; on OK the caller must call release when it closes.
func (l *Limiter) OpenConn(ip net.IP) (func(), Reason) {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.lim.MaxConnections > 0 && l.inFlight >= l.lim.MaxConnections {
		return nil, TooManyTotal
	}
	es, r := l.lookup(ip, now)
	if r != OK {
		return nil, r
	}
	defer l.settleAll(es, now)
	for _, e := range es {
		roll(&e.connStart, &e.conns, now, time.Minute)
		if e.concLimit > 0 && e.active >= e.concLimit {
			return nil, TooConcurrent
		}
		if e.connLimit > 0 && e.conns >= e.connLimit {
			return nil, TooFrequent
		}
	}
	for _, e := range es {
		e.conns++
		e.active++
	}
	l.inFlight++
	return l.releaser(es, func(e *entry) { e.active-- }, func() { l.inFlight-- }), OK
}

func (l *Limiter) releaser(es []*entry, undo func(*entry), global func()) func() {
	var once sync.Once
	return func() {
		once.Do(func() {
			l.mu.Lock()
			defer l.mu.Unlock()
			at := l.now()
			if global != nil {
				global()
			}
			for _, e := range es {
				undo(e)
				l.detach(e)
				l.settle(e, at)
			}
		})
	}
}

// AllowMessage counts one message (at MAIL FROM). False means over the hourly limit.
func (l *Limiter) AllowMessage(ip net.IP) bool {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(ip, now)
	if r != OK {
		return false
	}
	defer l.settleAll(es, now)
	for _, e := range es {
		roll(&e.msgStart, &e.msgs, now, time.Hour)
		if e.msgLimit > 0 && e.msgs >= e.msgLimit {
			return false
		}
	}
	for _, e := range es {
		e.msgs++
	}
	return true
}

// RcptBlocked is checked before every recipient lookup: true when any level of the network is at
// its failed-recipient ceiling for this hour. The caller then answers every RCPT alike.
func (l *Limiter) RcptBlocked(ip net.IP) bool {
	if l.lim.FailedRcptsPerHour <= 0 {
		return false
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(ip, now)
	if r != OK {
		return true
	}
	defer l.settleAll(es, now)
	for _, e := range es {
		roll(&e.failStart, &e.fails, now, time.Hour)
		if e.fails >= e.failLimit {
			return true
		}
	}
	return false
}

// FailedRcpt counts one refused recipient at every level of the network.
func (l *Limiter) FailedRcpt(ip net.IP) {
	if l.lim.FailedRcptsPerHour <= 0 {
		return
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(ip, now)
	if r != OK {
		return
	}
	for _, e := range es {
		roll(&e.failStart, &e.fails, now, time.Hour)
		e.fails++
	}
	l.settleAll(es, now)
}

// AcquireData takes one of the network's body slots (every level); release when done.
func (l *Limiter) AcquireData(ip net.IP) (release func(), ok bool) {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(ip, now)
	if r != OK {
		return nil, false
	}
	for _, e := range es {
		if e.dataLimit > 0 && e.dataActive >= e.dataLimit {
			l.settleAll(es, now)
			return nil, false
		}
	}
	for _, e := range es {
		e.dataActive++
	}
	l.settleAll(es, now)
	return l.releaser(es, func(e *entry) { e.dataActive-- }, nil), true
}

// TakeBytes reserves n body bytes against every level's share of the byte budget. The caller
// must hold a slot from AcquireData and return the bytes with ReleaseBytes.
func (l *Limiter) TakeBytes(ip net.IP, n int64) bool {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(ip, now)
	if r != OK {
		return false
	}
	defer l.settleAll(es, now)
	for _, e := range es {
		if e.byteLimit > 0 && e.bytes+n > e.byteLimit {
			return false
		}
	}
	for _, e := range es {
		e.bytes += n
	}
	return true
}

// ReleaseBytes returns bytes reserved with TakeBytes.
func (l *Limiter) ReleaseBytes(ip net.IP, n int64) {
	if n == 0 {
		return
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, v := range l.levels(ip) {
		if e, ok := l.entries[v.key]; ok {
			e.bytes -= n
			if e.bytes < 0 {
				e.bytes = 0
			}
			l.detach(e)
			l.settle(e, now)
		}
	}
}

// Tracked and Has are for tests and metrics.
func (l *Limiter) Tracked() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.entries)
}

func (l *Limiter) Has(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	_, ok := l.entries[key]
	return ok
}

// heldUntil is when e may next be evicted, or zero when it may be evicted now: an entry at a
// limit, or with at least half its hourly messages or failures used, keeps its counts.
func (e *entry) heldUntil(now time.Time) time.Time {
	var until time.Time
	later := func(t time.Time) {
		if t.After(until) {
			until = t
		}
	}
	if e.connLimit > 0 && e.conns >= e.connLimit && now.Sub(e.connStart) < time.Minute {
		later(e.connStart.Add(time.Minute))
	}
	if e.msgLimit > 0 && 2*e.msgs >= e.msgLimit && now.Sub(e.msgStart) < time.Hour {
		later(e.msgStart.Add(time.Hour))
	}
	if e.failLimit > 0 && 2*e.fails >= e.failLimit && now.Sub(e.failStart) < time.Hour {
		later(e.failStart.Add(time.Hour))
	}
	return until
}

func (e *entry) expired(now time.Time) bool {
	return now.Sub(e.msgStart) >= time.Hour && now.Sub(e.connStart) >= time.Minute && now.Sub(e.failStart) >= time.Hour
}

func (l *Limiter) detach(e *entry) {
	if e.lru != nil {
		l.idle.Remove(e.lru)
		e.lru = nil
	}
	if e.heapIdx >= 0 {
		heap.Remove(&l.waiting, e.heapIdx)
	}
}

// settle files a detached entry: busy entries in no list, held entries in the expiry heap, the
// rest at the back of the idle LRU.
func (l *Limiter) settle(e *entry, now time.Time) {
	if e.active > 0 || e.dataActive > 0 || e.bytes > 0 {
		return
	}
	if until := e.heldUntil(now); !until.IsZero() {
		e.throttleTo = until
		heap.Push(&l.waiting, e)
		return
	}
	e.lru = l.idle.PushBack(e)
}

// evictOne frees one slot. Held entries whose hold ended rejoin the LRU: at the front when all
// their windows have ended, otherwise at the back. Then the least recently used idle entry goes.
func (l *Limiter) evictOne(now time.Time) bool {
	for l.waiting.Len() > 0 && !l.waiting[0].throttleTo.After(now) {
		e := heap.Pop(&l.waiting).(*entry)
		if until := e.heldUntil(now); !until.IsZero() {
			e.throttleTo = until
			heap.Push(&l.waiting, e)
			continue
		}
		if e.expired(now) {
			e.lru = l.idle.PushFront(e)
		} else {
			e.lru = l.idle.PushBack(e)
		}
	}
	front := l.idle.Front()
	if front == nil {
		return false
	}
	e := l.idle.Remove(front).(*entry)
	e.lru = nil
	delete(l.entries, e.key)
	return true
}

type expiryHeap []*entry

func (h expiryHeap) Len() int           { return len(h) }
func (h expiryHeap) Less(i, j int) bool { return h[i].throttleTo.Before(h[j].throttleTo) }
func (h expiryHeap) Swap(i, j int) {
	h[i], h[j] = h[j], h[i]
	h[i].heapIdx, h[j].heapIdx = i, j
}
func (h *expiryHeap) Push(x any) {
	e := x.(*entry)
	e.heapIdx = len(*h)
	*h = append(*h, e)
}
func (h *expiryHeap) Pop() any {
	old := *h
	e := old[len(old)-1]
	*h = old[:len(old)-1]
	e.heapIdx = -1
	return e
}

// Listener refuses connections over the limits with "421 4.7.0" and closes them before the SMTP
// server sees them.
type Listener struct {
	net.Listener
	Limiter  *Limiter
	Hostname string
	OnRefuse func(ip net.IP, r Reason)
}

func (ln *Listener) Accept() (net.Conn, error) {
	for {
		c, err := ln.Listener.Accept()
		if err != nil {
			return nil, err
		}
		var ip net.IP
		if a, ok := c.RemoteAddr().(*net.TCPAddr); ok {
			ip = a.IP
		}
		release, r := ln.Limiter.OpenConn(ip)
		if r != OK {
			if ln.OnRefuse != nil {
				ln.OnRefuse(ip, r)
			}
			_ = c.SetWriteDeadline(time.Now().Add(2 * time.Second))
			_, _ = c.Write([]byte("421 4.7.0 " + ln.Hostname + " Too many connections from your network, try again later\r\n"))
			_ = c.Close()
			continue
		}
		return &conn{Conn: c, release: release}, nil
	}
}

type conn struct {
	net.Conn
	release func()
}

func (c *conn) Close() error {
	c.release()
	return c.Conn.Close()
}
