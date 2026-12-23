// Package ratelimit implements the receiver's abuse limits. The model is described in the
// service README ("Abuse limits: the model"); in short:
//
//   - Global caps: open connections. (Concurrent processing and the body byte budget are global
//     caps held by smtpd; this package clamps each network's share of them.)
//   - Every client is counted at network levels: IPv4 /32 and /24, IPv6 /64, /56 and /48. Wider
//     levels multiply the per-network values by a factor, but a level's share of any global
//     resource is clamped to a quarter of the global cap.
//   - Failed recipients: one counter per level per hour with a ceiling, checked before the
//     recipient lookup. Over it, a network in good standing (valid mail delivered in the last 7
//     days, and a distinct-valid-recipient ratio kept over a rolling 24h window) is switched to
//     accept-then-decide, up to an absolute ceiling; any other gets 421.
//   - Per-domain message counts, for good-standing networks only, under domains the lookup has
//     confirmed; other domains share one bucket, in a separate bounded table.
//   - Tables are bounded. Idle entries not at a limit are evicted least recently used first
//     (O(1)); held or busy entries are never evicted, and a newcomer is refused instead.
package ratelimit

import (
	"container/heap"
	"container/list"
	"hash/fnv"
	"net"
	"strings"
	"sync"
	"time"
)

// GoodFor is how long a successful delivery earns a network the higher failure ceiling.
const GoodFor = 7 * 24 * time.Hour

// unconfirmedDomain is the single bucket for any recipient domain the lookup never confirmed.
const unconfirmedDomain = "~unconfirmed"

// Limits are the per-network values for the narrowest level (/32 or /64) and the global caps
// used to clamp every level's share. Zero means no limit for that dimension.
type Limits struct {
	MaxConcurrent   int // open connections per network
	ConnsPerMinute  int
	MessagesPerHour int

	MaxDataPerNetwork int // bodies in flight per network

	FailedRcptsPerHour int // ceiling
	// GoodMinValidRatio is the share of valid recipients a network must keep to stay in good
	// standing (default 0.1).
	GoodMinValidRatio float64
	// GoodMaxFailedRcptsPerHour is the absolute hourly failure ceiling even for a good-standing
	// network; above it the verdict is Blocked (default 10 x FailedRcptsPerHour).
	GoodMaxFailedRcptsPerHour int

	MessagesPerDomainPerHour int // per network per confirmed recipient domain

	// Global caps; a level's share is clamped to a quarter of each.
	MaxConnections    int
	MaxConcurrentData int
	DataByteBudget    int64

	IPv4Factor24 int // default 4
	IPv6Factor56 int // default 4
	IPv6Factor48 int // default 16

	MaxTracked       int // network table, default 100,000
	MaxScoped        int // per-domain table, default 20,000
	MaxGood          int // delivery history (narrowest level only), default 50,000
	MaxConfirmedDoms int // confirmed domain cache, default 10,000
}

// Share is the fraction of a global cap one network level may hold.
const Share = 4

type entry struct {
	key    string
	factor int

	concLimit int
	connLimit int
	msgLimit  int
	dataLimit int
	byteLimit int64

	active     int
	connStart  time.Time
	conns      int
	msgStart   time.Time
	msgs       int
	failStart  time.Time
	fails      int
	dataActive int
	bytes      int64

	failCeil func() int // the entry's current failure ceiling

	lru        *list.Element
	heapIdx    int
	throttleTo time.Time
}

// table is one bounded set of entries with the eviction rules.
type table struct {
	max     int
	entries map[string]*entry
	idle    *list.List
	waiting expiryHeap
}

func newTable(max int) *table {
	return &table{max: max, entries: map[string]*entry{}, idle: list.New()}
}

// Limiter is safe for concurrent use.
type Limiter struct {
	lim Limits
	now func() time.Time

	mu        sync.Mutex
	nets      *table
	scoped    *table
	rep       *reputation
	confirmed *recency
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
	def(&lim.MaxScoped, 20_000)
	def(&lim.MaxGood, 50_000)
	def(&lim.MaxConfirmedDoms, 10_000)
	if lim.GoodMinValidRatio <= 0 {
		lim.GoodMinValidRatio = 0.1
	}
	if lim.GoodMaxFailedRcptsPerHour < lim.FailedRcptsPerHour {
		lim.GoodMaxFailedRcptsPerHour = 10 * lim.FailedRcptsPerHour
	}
	return &Limiter{lim: lim, now: now, nets: newTable(lim.MaxTracked), scoped: newTable(lim.MaxScoped),
		rep: newReputation(lim.MaxGood), confirmed: newRecency(lim.MaxConfirmedDoms)}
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
		connStart: now, msgStart: now, failStart: now, heapIdx: -1,
	}
	if l.lim.DataByteBudget > 0 {
		e.byteLimit = l.lim.DataByteBudget / Share
	}
	e.failCeil = func() int { return l.lim.FailedRcptsPerHour * f }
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

// lookup finds or creates the network entries for ip, detached from the eviction lists until
// settled, so creating one level can never evict another level of the same address.
func (l *Limiter) lookup(t *table, ip net.IP, suffix string, now time.Time) ([]*entry, Reason) {
	lv := l.levels(ip)
	out := make([]*entry, 0, len(lv))
	for _, v := range lv {
		key := v.key + suffix
		e, ok := t.entries[key]
		if !ok {
			if len(t.entries) >= t.max && !t.evictOne(now) {
				for _, made := range out {
					t.settle(made, now)
				}
				return nil, TooMany
			}
			e = l.newEntry(key, v.factor, now)
			t.entries[key] = e
		}
		t.detach(e)
		out = append(out, e)
	}
	return out, OK
}

func (t *table) settleAll(es []*entry, now time.Time) {
	for _, e := range es {
		t.settle(e, now)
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
	es, r := l.lookup(l.nets, ip, "", now)
	if r != OK {
		return nil, r
	}
	defer l.nets.settleAll(es, now)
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
				l.nets.detach(e)
				l.nets.settle(e, at)
			}
		})
	}
}

// AllowMessage counts one message (at MAIL FROM). False means over the hourly limit.
func (l *Limiter) AllowMessage(ip net.IP) bool {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(l.nets, ip, "", now)
	if r != OK {
		return false
	}
	defer l.nets.settleAll(es, now)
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

// Verdict is how a session treats recipients.
type Verdict int

const (
	// Normal: look each recipient up; unknown ones get 550 and are counted.
	Normal Verdict = iota
	// Deferred (accept-then-decide): the network is over its failed-recipient ceiling but has good
	// standing. Every RCPT gets the same 250 without a lookup; after DATA the message goes only to
	// recipients the lookup confirms and the rest are discarded silently.
	Deferred
	// Blocked: over the ceiling without good standing. Every RCPT gets the same 421 and the
	// connection closes.
	Blocked
)

// RcptVerdict is checked before every recipient lookup, once per transaction.
func (l *Limiter) RcptVerdict(ip net.IP) Verdict {
	if l.lim.FailedRcptsPerHour <= 0 {
		return Normal
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(l.nets, ip, "", now)
	if r != OK {
		return Blocked
	}
	defer l.nets.settleAll(es, now)
	over, overAbsolute := false, false
	for _, e := range es {
		roll(&e.failStart, &e.fails, now, time.Hour)
		if e.fails >= e.failCeil() {
			over = true
		}
		if e.fails >= l.lim.GoodMaxFailedRcptsPerHour*e.factor {
			overAbsolute = true
		}
	}
	switch {
	case !over:
		return Normal
	case !overAbsolute && l.goodLocked(ip, now):
		return Deferred
	default:
		return Blocked
	}
}

// FailedRcpt counts n refused or discarded recipients at every level of the network and in its
// reputation window.
func (l *Limiter) FailedRcpt(ip net.IP, n int) {
	if n <= 0 {
		return
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rep.invalid(Key(ip), n, now)
	if l.lim.FailedRcptsPerHour <= 0 {
		return
	}
	es, r := l.lookup(l.nets, ip, "", now)
	if r != OK {
		return
	}
	for _, e := range es {
		roll(&e.failStart, &e.fails, now, time.Hour)
		e.fails += n
	}
	l.nets.settleAll(es, now)
}

// Delivered records mail application-service accepted for these (confirmed) recipients. Each
// distinct recipient counts once per reputation window, so repeat deliveries to one address
// build no credit.
func (l *Limiter) Delivered(ip net.IP, rcpts []string) {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rep.delivered(Key(ip), rcpts, now)
}

// Good reports whether the sending network (its narrowest level) is in good standing: it
// delivered valid mail within GoodFor, and over the last RepWindow at least GoodMinValidRatio of
// the recipients it named were distinct valid ones.
func (l *Limiter) Good(ip net.IP) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.goodLocked(ip, l.now())
}

func (l *Limiter) goodLocked(ip net.IP, now time.Time) bool {
	st := l.rep.get(Key(ip))
	if st == nil || now.Sub(st.lastDelivered) >= GoodFor {
		return false
	}
	valid, invalid := st.window(now)
	total := valid + invalid
	return total == 0 || float64(valid) >= l.lim.GoodMinValidRatio*float64(total)
}

// ConfirmDomain records a recipient domain the lookup has accepted (a verified reply subdomain).
func (l *Limiter) ConfirmDomain(domain string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.confirmed.touch(domain, l.now())
}

// AllowDomainMessage counts one message from ip to a recipient domain. Only confirmed domains get
// their own counter; every other domain shares one bucket. Counters live in the scoped table.
func (l *Limiter) AllowDomainMessage(ip net.IP, domain string) bool {
	if l.lim.MessagesPerDomainPerHour <= 0 {
		return true
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	// Only good-standing networks get past the failed-recipient ceiling into accept-then-decide;
	// these counters bound what they can send per agency.
	if !l.goodLocked(ip, now) {
		return true
	}
	scope := unconfirmedDomain
	if l.confirmed.has(domain) {
		scope = domain
	}
	es, r := l.lookup(l.scoped, ip, "|"+scope, now)
	if r != OK {
		return false
	}
	defer l.scoped.settleAll(es, now)
	for _, e := range es {
		limit := l.lim.MessagesPerDomainPerHour * e.factor
		roll(&e.msgStart, &e.msgs, now, time.Hour)
		e.msgLimit = limit
		if e.msgs >= limit {
			return false
		}
	}
	for _, e := range es {
		e.msgs++
	}
	return true
}

// AcquireData takes one of the network's body slots (every level); release when done.
func (l *Limiter) AcquireData(ip net.IP) (release func(), ok bool) {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(l.nets, ip, "", now)
	if r != OK {
		return nil, false
	}
	for _, e := range es {
		if e.dataLimit > 0 && e.dataActive >= e.dataLimit {
			l.nets.settleAll(es, now)
			return nil, false
		}
	}
	for _, e := range es {
		e.dataActive++
	}
	l.nets.settleAll(es, now)
	return l.releaser(es, func(e *entry) { e.dataActive-- }, nil), true
}

// TakeBytes reserves n body bytes against every level's share of the byte budget. The caller
// must hold a slot from AcquireData and return the bytes with ReleaseBytes.
func (l *Limiter) TakeBytes(ip net.IP, n int64) bool {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(l.nets, ip, "", now)
	if r != OK {
		return false
	}
	defer l.nets.settleAll(es, now)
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
		if e, ok := l.nets.entries[v.key]; ok {
			e.bytes -= n
			if e.bytes < 0 {
				e.bytes = 0
			}
			l.nets.detach(e)
			l.nets.settle(e, now)
		}
	}
}

// Tracked, ScopedTracked and Has are for tests and metrics.
func (l *Limiter) Tracked() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.nets.entries)
}

func (l *Limiter) ScopedTracked() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.scoped.entries)
}

func (l *Limiter) Has(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	_, ok := l.nets.entries[key]
	return ok
}

// heldUntil is when e may next be evicted, or zero when it may be evicted now.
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
	if e.fails > 0 && now.Sub(e.failStart) < time.Hour {
		if c := e.failCeil(); c > 0 && 2*e.fails >= c {
			later(e.failStart.Add(time.Hour))
		}
	}
	return until
}

func (e *entry) expired(now time.Time) bool {
	return now.Sub(e.msgStart) >= time.Hour && now.Sub(e.connStart) >= time.Minute && now.Sub(e.failStart) >= time.Hour
}

func (t *table) detach(e *entry) {
	if e.lru != nil {
		t.idle.Remove(e.lru)
		e.lru = nil
	}
	if e.heapIdx >= 0 {
		heap.Remove(&t.waiting, e.heapIdx)
	}
}

// settle files a detached entry: busy entries in no list, held entries in the expiry heap, the
// rest at the back of the idle LRU.
func (t *table) settle(e *entry, now time.Time) {
	if e.active > 0 || e.dataActive > 0 || e.bytes > 0 {
		return
	}
	if until := e.heldUntil(now); !until.IsZero() {
		e.throttleTo = until
		heap.Push(&t.waiting, e)
		return
	}
	e.lru = t.idle.PushBack(e)
}

// evictOne frees one slot. Held entries whose hold ended rejoin the LRU: at the front when all
// their windows have ended, otherwise at the back. Then the least recently used idle entry goes.
func (t *table) evictOne(now time.Time) bool {
	for t.waiting.Len() > 0 && !t.waiting[0].throttleTo.After(now) {
		e := heap.Pop(&t.waiting).(*entry)
		if until := e.heldUntil(now); !until.IsZero() {
			e.throttleTo = until
			heap.Push(&t.waiting, e)
			continue
		}
		if e.expired(now) {
			e.lru = t.idle.PushFront(e)
		} else {
			e.lru = t.idle.PushBack(e)
		}
	}
	front := t.idle.Front()
	if front == nil {
		return false
	}
	e := t.idle.Remove(front).(*entry)
	e.lru = nil
	delete(t.entries, e.key)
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

// recency is a bounded set of keys with the time each was last touched (LRU eviction).
type recency struct {
	max   int
	order *list.List // front = oldest
	items map[string]*list.Element
}

type stamp struct {
	key string
	at  time.Time
}

func newRecency(max int) *recency {
	return &recency{max: max, order: list.New(), items: map[string]*list.Element{}}
}

func (r *recency) touch(key string, now time.Time) {
	if el, ok := r.items[key]; ok {
		el.Value.(*stamp).at = now
		r.order.MoveToBack(el)
		return
	}
	if len(r.items) >= r.max {
		oldest := r.order.Front()
		r.order.Remove(oldest)
		delete(r.items, oldest.Value.(*stamp).key)
	}
	r.items[key] = r.order.PushBack(&stamp{key: key, at: now})
}

func (r *recency) has(key string) bool {
	_, ok := r.items[key]
	return ok
}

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

// RepWindow is the rolling window over which the valid-recipient ratio is computed, kept in
// RepBuckets hourly buckets.
const (
	RepWindow  = 24 * time.Hour
	RepBuckets = 24
	// MaxDistinctPerBucket bounds the distinct-recipient set kept per hourly bucket; recipients
	// beyond it earn no further credit that hour.
	MaxDistinctPerBucket = 256
)

type repBucket struct {
	hour    int64 // unix hour this bucket holds; other values mean empty
	valid   int
	invalid int
	seen    map[uint64]struct{}
}

type repEntry struct {
	key           string
	lastDelivered time.Time
	buckets       [RepBuckets]repBucket
}

func (e *repEntry) bucket(now time.Time) *repBucket {
	h := now.Unix() / 3600
	b := &e.buckets[h%RepBuckets]
	if b.hour != h {
		*b = repBucket{hour: h}
	}
	return b
}

// window sums the buckets of the last RepWindow.
func (e *repEntry) window(now time.Time) (valid, invalid int) {
	h := now.Unix() / 3600
	for i := range e.buckets {
		b := &e.buckets[i]
		if b.hour > h-RepBuckets && b.hour <= h {
			valid += b.valid
			invalid += b.invalid
		}
	}
	return valid, invalid
}

func (e *repEntry) seenInWindow(id uint64, now time.Time) bool {
	h := now.Unix() / 3600
	for i := range e.buckets {
		b := &e.buckets[i]
		if b.hour > h-RepBuckets && b.hour <= h {
			if _, ok := b.seen[id]; ok {
				return true
			}
		}
	}
	return false
}

// reputation is a bounded LRU of per-network delivery history.
type reputation struct {
	max   int
	order *list.List
	items map[string]*list.Element
}

func newReputation(max int) *reputation {
	return &reputation{max: max, order: list.New(), items: map[string]*list.Element{}}
}

func (r *reputation) get(key string) *repEntry {
	if el, ok := r.items[key]; ok {
		return el.Value.(*repEntry)
	}
	return nil
}

func (r *reputation) getOrMake(key string) *repEntry {
	if el, ok := r.items[key]; ok {
		r.order.MoveToBack(el)
		return el.Value.(*repEntry)
	}
	if len(r.items) >= r.max {
		oldest := r.order.Front()
		r.order.Remove(oldest)
		delete(r.items, oldest.Value.(*repEntry).key)
	}
	e := &repEntry{key: key}
	r.items[key] = r.order.PushBack(e)
	return e
}

func (r *reputation) delivered(key string, rcpts []string, now time.Time) {
	e := r.getOrMake(key)
	e.lastDelivered = now
	b := e.bucket(now)
	for _, rc := range rcpts {
		id := hashAddr(rc)
		if e.seenInWindow(id, now) || len(b.seen) >= MaxDistinctPerBucket {
			continue
		}
		if b.seen == nil {
			b.seen = map[uint64]struct{}{}
		}
		b.seen[id] = struct{}{}
		b.valid++
	}
}

// invalid counts discarded or refused recipients for a network with history (a network without
// any has no standing to lose).
func (r *reputation) invalid(key string, n int, now time.Time) {
	if e := r.get(key); e != nil {
		e.bucket(now).invalid += n
	}
}

func hashAddr(a string) uint64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(strings.ToLower(a)))
	return h.Sum64()
}
