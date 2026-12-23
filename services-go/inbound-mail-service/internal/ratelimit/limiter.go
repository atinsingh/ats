// Package ratelimit bounds what one sending network can ask of the receiver: concurrent
// connections, new connections per minute and messages per hour, plus a cap on all concurrent
// connections. IPv4 addresses are counted one by one. IPv6 addresses are counted at /64 (one
// host commonly holds a whole /64) and also at /56 and /48 with larger limits, so a sender that
// spreads over many /64s of one allocation is still limited.
//
// Memory is bounded: at most MaxTracked entries are kept. Only idle entries that are not at a
// limit can be evicted, oldest first, from an LRU list (O(1)). An entry at a limit waits in an
// expiry heap until its window ends, so a throttled sender cannot evict its own throttle by
// flooding new networks. If nothing can be evicted, new networks are refused.
package ratelimit

import (
	"container/heap"
	"container/list"
	"net"
	"sync"
	"time"
)

// Limits are per network. Zero means no limit for that dimension.
type Limits struct {
	MaxConcurrent   int
	ConnsPerMinute  int
	MessagesPerHour int
	// MaxDataPerNetwork caps messages being received at once from one network.
	MaxDataPerNetwork int
	// FailedRcptsPerHour caps refused recipients per network per hour (directory harvesting).
	FailedRcptsPerHour int
	// MaxConnections caps concurrent connections from everyone together.
	MaxConnections int
	// IPv6Factor56 and IPv6Factor48 multiply the per-network limits for the /56 and /48 that
	// hold a /64. Zero means the defaults, 4 and 16.
	IPv6Factor56 int
	IPv6Factor48 int
	MaxTracked   int
}

type entry struct {
	key        string
	connLimit  int
	concLimit  int
	msgLimit   int
	active     int
	connStart  time.Time
	conns      int
	msgStart   time.Time
	msgs       int
	failLimit  int
	dataLimit  int
	dataActive int
	failStart  time.Time
	fails      int
	lru        *list.Element // set while idle and evictable
	heapIdx    int           // >= 0 while idle and at a limit
	throttleTo time.Time
}

// Limiter is safe for concurrent use.
type Limiter struct {
	lim Limits
	now func() time.Time

	mu       sync.Mutex
	entries  map[string]*entry
	idle     *list.List // of *entry, least recently used first
	waiting  expiryHeap
	inFlight int
}

// New builds a limiter. now may be nil (time.Now).
func New(lim Limits, now func() time.Time) *Limiter {
	if now == nil {
		now = time.Now
	}
	if lim.MaxTracked <= 0 {
		lim.MaxTracked = 100_000
	}
	if lim.IPv6Factor56 <= 0 {
		lim.IPv6Factor56 = 4
	}
	if lim.IPv6Factor48 <= 0 {
		lim.IPv6Factor48 = 16
	}
	return &Limiter{lim: lim, now: now, entries: map[string]*entry{}, idle: list.New()}
}

// Key is the narrowest network an address is counted under.
func Key(ip net.IP) string {
	return levels(ip)[0].key
}

type level struct {
	key    string
	factor int
}

func levels(ip net.IP) []level {
	if ip == nil {
		return []level{{"unknown", 1}}
	}
	if v4 := ip.To4(); v4 != nil {
		return []level{{v4.String(), 1}}
	}
	return []level{
		{ip.Mask(net.CIDRMask(64, 128)).String() + "/64", 1},
		{ip.Mask(net.CIDRMask(56, 128)).String() + "/56", 0},
		{ip.Mask(net.CIDRMask(48, 128)).String() + "/48", -1},
	}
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

func (l *Limiter) factor(f int) int {
	switch f {
	case 0:
		return l.lim.IPv6Factor56
	case -1:
		return l.lim.IPv6Factor48
	}
	return 1
}

// lookup finds or creates the entries for ip. New entries sit in neither list until settled, so
// creating one level can never evict another level of the same address.
func (l *Limiter) lookup(ip net.IP, now time.Time) ([]*entry, Reason) {
	return l.lookupScoped(ip, "", now)
}

// lookupScoped is lookup with the network keys suffixed by scope (e.g. a recipient domain), so
// one network has separate counters per scope.
func (l *Limiter) lookupScoped(ip net.IP, scope string, now time.Time) ([]*entry, Reason) {
	lv := levels(ip)
	out := make([]*entry, 0, len(lv))
	for _, v := range lv {
		if scope != "" {
			v.key += "|" + scope
		}
		e, ok := l.entries[v.key]
		if !ok {
			if len(l.entries) >= l.lim.MaxTracked && !l.evictOne(now) {
				for _, made := range out {
					l.settle(made, now)
				}
				return nil, TooMany
			}
			f := l.factor(v.factor)
			e = &entry{key: v.key, connLimit: l.lim.ConnsPerMinute * f, concLimit: l.lim.MaxConcurrent * f,
				msgLimit: l.lim.MessagesPerHour * f, failLimit: l.lim.FailedRcptsPerHour * f, dataLimit: l.lim.MaxDataPerNetwork * f,
				connStart: now, msgStart: now, failStart: now, heapIdx: -1}
			l.entries[v.key] = e
		}
		l.detach(e)
		out = append(out, e)
	}
	return out, OK
}

// OpenConn counts a new connection. When it returns OK the caller must call the release func
// once the connection closes.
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
	defer func() {
		for _, e := range es {
			l.settle(e, now)
		}
	}()
	for _, e := range es {
		if now.Sub(e.connStart) >= time.Minute {
			e.connStart, e.conns = now, 0
		}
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
	var once sync.Once
	return func() {
		once.Do(func() {
			l.mu.Lock()
			defer l.mu.Unlock()
			at := l.now()
			l.inFlight--
			for _, e := range es {
				e.active--
				l.detach(e)
				l.settle(e, at)
			}
		})
	}, OK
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
	defer func() {
		for _, e := range es {
			l.settle(e, now)
		}
	}()
	for _, e := range es {
		if now.Sub(e.msgStart) >= time.Hour {
			e.msgStart, e.msgs = now, 0
		}
		if e.msgLimit > 0 && e.msgs >= e.msgLimit {
			return false
		}
	}
	for _, e := range es {
		e.msgs++
	}
	return true
}

// FailedRcptsBlocked reports, without counting, whether a network is already over its hourly
// limit of refused recipients for one recipient domain.
func (l *Limiter) FailedRcptsBlocked(ip net.IP, rcptDomain string) bool {
	if l.lim.FailedRcptsPerHour <= 0 {
		return false
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookupScoped(ip, "rcpt:"+rcptDomain, now)
	if r != OK {
		return true
	}
	defer func() {
		for _, e := range es {
			l.settle(e, now)
		}
	}()
	for _, e := range es {
		if now.Sub(e.failStart) < time.Hour && e.fails >= e.failLimit {
			return true
		}
	}
	return false
}

// FailedRcpt counts one refused recipient for a recipient domain. It returns true when the
// network has now reached its hourly limit for that domain.
func (l *Limiter) FailedRcpt(ip net.IP, rcptDomain string) bool {
	if l.lim.FailedRcptsPerHour <= 0 {
		return false
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookupScoped(ip, "rcpt:"+rcptDomain, now)
	if r != OK {
		return true
	}
	over := false
	for _, e := range es {
		if now.Sub(e.failStart) >= time.Hour {
			e.failStart, e.fails = now, 0
		}
		e.fails++
		if e.fails >= e.failLimit {
			over = true
		}
		l.settle(e, now)
	}
	return over
}

// AcquireData takes one of the network's message-receiving slots. ok is false when the network
// (at any of its levels) already has MaxDataPerNetwork messages in flight; otherwise release
// must be called when the message is done.
func (l *Limiter) AcquireData(ip net.IP) (release func(), ok bool) {
	if l.lim.MaxDataPerNetwork <= 0 {
		return func() {}, true
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	es, r := l.lookup(ip, now)
	if r != OK {
		return nil, false
	}
	for _, e := range es {
		if e.dataActive >= e.dataLimit {
			for _, x := range es {
				l.settle(x, now)
			}
			return nil, false
		}
	}
	for _, e := range es {
		e.dataActive++
		l.settle(e, now)
	}
	var once sync.Once
	return func() {
		once.Do(func() {
			l.mu.Lock()
			defer l.mu.Unlock()
			at := l.now()
			for _, e := range es {
				e.dataActive--
				l.detach(e)
				l.settle(e, at)
			}
		})
	}, true
}

// Tracked is the number of entries held (for tests and metrics).
func (l *Limiter) Tracked() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.entries)
}

// Has reports whether a network key is tracked (for tests).
func (l *Limiter) Has(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	_, ok := l.entries[key]
	return ok
}

// heldUntil is when e may next be evicted, or zero when it may be evicted now. An entry is held
// while it is at a limit in an active window, and while its live hourly message count is at
// least half the limit: dropping it would hand a heavy sender a fresh count.
func (e *entry) heldUntil(now time.Time) time.Time {
	var until time.Time
	if e.connLimit > 0 && e.conns >= e.connLimit && now.Sub(e.connStart) < time.Minute {
		until = e.connStart.Add(time.Minute)
	}
	if e.msgLimit > 0 && 2*e.msgs >= e.msgLimit && now.Sub(e.msgStart) < time.Hour {
		if t := e.msgStart.Add(time.Hour); t.After(until) {
			until = t
		}
	}
	if e.failLimit > 0 && 2*e.fails >= e.failLimit && now.Sub(e.failStart) < time.Hour {
		if t := e.failStart.Add(time.Hour); t.After(until) {
			until = t
		}
	}
	return until
}

// expired is true when both windows have ended, so the entry holds no live count at all.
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

// settle files a detached entry: busy entries in no list, entries at a limit in the expiry heap,
// the rest at the back of the idle LRU.
func (l *Limiter) settle(e *entry, now time.Time) {
	if e.active > 0 || e.dataActive > 0 {
		return
	}
	if until := e.heldUntil(now); !until.IsZero() {
		e.throttleTo = until
		heap.Push(&l.waiting, e)
		return
	}
	e.lru = l.idle.PushBack(e)
}

// evictOne frees one slot: held entries whose hold has ended rejoin the LRU (at the front only
// when both their windows have ended, otherwise at the back by last use), then the least
// recently used idle entry goes. False when every entry is busy or held.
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
