// Package ratelimit implements the receiver's abuse limits (README, "Abuse limits: the model"):
//
//   - Global cap on open connections. (Concurrent processing and the body byte budget are global
//     caps held by smtpd; this package clamps each network's share of them.)
//   - Every client is counted at network levels: IPv4 /32 and /24, IPv6 /64, /56 and /48. Wider
//     levels multiply the per-network values by a factor, but a level's share of any global
//     resource is clamped to a quarter of the global cap. Any level over refuses.
//   - One failed-recipient ceiling per network level over a short sliding window (default 10m),
//     raised for known relays by CIDR overrides. Over it, smtpd answers every RCPT from that
//     network with the same temporary failure, without a lookup.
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
	MaxConcurrent     int // open connections per network
	ConnsPerMinute    int
	MessagesPerHour   int
	MaxDataPerNetwork int // bodies in flight per network
	FailedRcpts       int // the failed-recipient ceiling per FailWindow
	// FailWindow is the sliding window the ceiling counts over (default 10m).
	FailWindow time.Duration
	// Overrides raise the ceiling for known relays: every level whose network lies inside an
	// override's CIDR uses its Limit. For an address inside an override, only those levels
	// count, so a relay's failures never fill its neighbours' wider counters.
	Overrides []Override

	// Global caps; a level's share is clamped to a quarter of each.
	MaxConnections    int
	MaxConcurrentData int
	DataByteBudget    int64

	IPv4Factor24 int // default 4
	IPv6Factor56 int // default 4
	IPv6Factor48 int // default 16

	MaxTracked int // default 100,000
}

// Override raises the failed-recipient ceiling for one CIDR.
type Override struct {
	Net   *net.IPNet
	Limit int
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
	failStart  time.Time // start of the current failure window
	fails      int       // failures in the current window
	prevFails  int       // failures in the window before it
	hits       uint64    // ceiling hits (narrowest level only)
	failWindow time.Duration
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

	mu        sync.Mutex
	totalHits uint64
	entries   map[string]*entry
	idle      *list.List // least recently used first
	waiting   expiryHeap // held entries by hold end
	inFlight  int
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
	if lim.FailWindow <= 0 {
		lim.FailWindow = 10 * time.Minute
	}
	return &Limiter{lim: lim, now: now, entries: map[string]*entry{}, idle: list.New()}
}

type level struct {
	key    string
	factor int
	net    *net.IPNet
}

func (l *Limiter) levels(ip net.IP) []level {
	if ip == nil {
		return []level{{"unknown", 1, nil}}
	}
	mk := func(ip net.IP, bits, total, factor int, suffix string) level {
		n := &net.IPNet{IP: ip.Mask(net.CIDRMask(bits, total)), Mask: net.CIDRMask(bits, total)}
		return level{n.IP.String() + suffix, factor, n}
	}
	if v4 := ip.To4(); v4 != nil {
		return []level{mk(v4, 32, 32, 1, ""), mk(v4, 24, 32, l.lim.IPv4Factor24, "/24")}
	}
	return []level{
		mk(ip, 64, 128, 1, "/64"),
		mk(ip, 56, 128, l.lim.IPv6Factor56, "/56"),
		mk(ip, 48, 128, l.lim.IPv6Factor48, "/48"),
	}
}

// within reports whether network n lies entirely inside cidr.
func within(n, cidr *net.IPNet) bool {
	if n == nil || cidr == nil {
		return false
	}
	nOnes, nBits := n.Mask.Size()
	cOnes, cBits := cidr.Mask.Size()
	return nBits == cBits && cOnes <= nOnes && cidr.Contains(n.IP)
}

// override is the ceiling override covering network n, or nil.
func (l *Limiter) override(n *net.IPNet) *Override {
	for i := range l.lim.Overrides {
		if within(n, l.lim.Overrides[i].Net) {
			return &l.lim.Overrides[i]
		}
	}
	return nil
}

// failLevels are the entries the failure ceiling applies to for ip: all of them, or for an
// address inside an override only the levels inside it.
func (l *Limiter) failLevels(ip net.IP, es []*entry) []*entry {
	lv := l.levels(ip)
	if len(lv) == 0 || l.override(lv[0].net) == nil {
		return es
	}
	var out []*entry
	for i, v := range lv {
		if l.override(v.net) != nil {
			out = append(out, es[i])
		}
	}
	return out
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

func (l *Limiter) newEntry(key string, f int, n *net.IPNet, now time.Time) *entry {
	e := &entry{
		key: key, factor: f,
		concLimit: clamp(l.lim.MaxConcurrent*f, l.lim.MaxConnections),
		connLimit: l.lim.ConnsPerMinute * f,
		msgLimit:  l.lim.MessagesPerHour * f,
		dataLimit: clamp(l.lim.MaxDataPerNetwork*f, l.lim.MaxConcurrentData),
		failLimit: l.lim.FailedRcpts * f,
		connStart: now, msgStart: now, failStart: now, heapIdx: -1, failWindow: l.lim.FailWindow,
	}
	if l.lim.DataByteBudget > 0 {
		e.byteLimit = l.lim.DataByteBudget / Share
	}
	if o := l.override(n); o != nil {
		e.failLimit = o.Limit * f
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
			e = l.newEntry(v.key, v.factor, v.net, now)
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

// rollFails moves the two-bucket sliding window forward.
func (l *Limiter) rollFails(e *entry, now time.Time) {
	w := l.lim.FailWindow
	switch d := now.Sub(e.failStart); {
	case d >= 2*w:
		e.failStart, e.fails, e.prevFails = now, 0, 0
	case d >= w:
		e.failStart, e.prevFails, e.fails = e.failStart.Add(w), e.fails, 0
	}
}

// failEstimate is the sliding-window count: the previous window weighted by how much of it
// still overlaps the last FailWindow, plus the current one.
func (l *Limiter) failEstimate(e *entry, now time.Time) float64 {
	w := float64(l.lim.FailWindow)
	overlap := 1 - float64(now.Sub(e.failStart))/w
	if overlap < 0 {
		overlap = 0
	}
	return float64(e.prevFails)*overlap + float64(e.fails)
}

// RcptBlocked is checked before every recipient lookup: true when any applicable level of the
// network is at its failed-recipient ceiling over the last FailWindow. hits is how many times
// this network (its narrowest level) has hit the ceiling. The caller answers every RCPT alike.
func (l *Limiter) RcptBlocked(ip net.IP) (blocked bool, hits uint64) {
	if l.lim.FailedRcpts <= 0 {
		return false, 0
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(ip, now)
	if r != OK {
		l.totalHits++
		return true, 0
	}
	defer l.settleAll(es, now)
	for _, e := range l.failLevels(ip, es) {
		l.rollFails(e, now)
		if l.failEstimate(e, now) >= float64(e.failLimit) {
			es[0].hits++
			l.totalHits++
			return true, es[0].hits
		}
	}
	return false, es[0].hits
}

// CeilingHits is the total number of ceiling hits since start (for /metrics).
func (l *Limiter) CeilingHits() uint64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.totalHits
}

// FailedRcpt counts one refused recipient at every applicable level of the network.
func (l *Limiter) FailedRcpt(ip net.IP) {
	if l.lim.FailedRcpts <= 0 {
		return
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(ip, now)
	if r != OK {
		return
	}
	for _, e := range l.failLevels(ip, es) {
		l.rollFails(e, now)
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
	if e.failLimit > 0 && 2*(e.fails+e.prevFails) >= e.failLimit && now.Sub(e.failStart) < 2*e.failWindow {
		later(e.failStart.Add(2 * e.failWindow))
	}
	return until
}

func (e *entry) expired(now time.Time) bool {
	return now.Sub(e.msgStart) >= time.Hour && now.Sub(e.connStart) >= time.Minute && now.Sub(e.failStart) >= 2*e.failWindow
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
