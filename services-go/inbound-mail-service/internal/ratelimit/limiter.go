// Package ratelimit bounds what one sending network can ask of the receiver: concurrent
// connections, new connections per minute and messages per hour. IPv4 addresses are counted one
// by one; IPv6 addresses are grouped by /64, since one host commonly holds a whole /64.
//
// Memory is bounded: at most MaxTracked networks are kept. Idle networks whose windows have ended
// are evicted first; if every tracked network is busy, new networks are refused until one frees.
package ratelimit

import (
	"net"
	"sync"
	"time"
)

// Limits are per network. Zero means no limit for that dimension.
type Limits struct {
	MaxConcurrent   int
	ConnsPerMinute  int
	MessagesPerHour int
	MaxTracked      int
}

type state struct {
	active      int
	connStart   time.Time
	conns       int
	msgStart    time.Time
	msgs        int
	lastTouched time.Time
}

// Limiter is safe for concurrent use.
type Limiter struct {
	lim Limits
	now func() time.Time

	mu    sync.Mutex
	state map[string]*state
}

// New builds a limiter. now may be nil (time.Now).
func New(lim Limits, now func() time.Time) *Limiter {
	if now == nil {
		now = time.Now
	}
	if lim.MaxTracked <= 0 {
		lim.MaxTracked = 100_000
	}
	return &Limiter{lim: lim, now: now, state: map[string]*state{}}
}

// Key is the network an address is counted under.
func Key(ip net.IP) string {
	if ip == nil {
		return "unknown"
	}
	if v4 := ip.To4(); v4 != nil {
		return v4.String()
	}
	return ip.Mask(net.CIDRMask(64, 128)).String() + "/64"
}

// Reason says which limit refused.
type Reason string

const (
	OK            Reason = ""
	TooConcurrent Reason = "concurrent"
	TooFrequent   Reason = "per_minute"
	TooMany       Reason = "tracked_full"
)

// OpenConn counts a new connection. When it returns OK the caller must call the release func
// once the connection closes.
func (l *Limiter) OpenConn(ip net.IP) (func(), Reason) {
	key := Key(ip)
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	s, r := l.get(key, now)
	if r != OK {
		return nil, r
	}
	if l.lim.MaxConcurrent > 0 && s.active >= l.lim.MaxConcurrent {
		return nil, TooConcurrent
	}
	if now.Sub(s.connStart) >= time.Minute {
		s.connStart, s.conns = now, 0
	}
	if l.lim.ConnsPerMinute > 0 && s.conns >= l.lim.ConnsPerMinute {
		return nil, TooFrequent
	}
	s.conns++
	s.active++
	var once sync.Once
	return func() {
		once.Do(func() {
			l.mu.Lock()
			s.active--
			s.lastTouched = l.now()
			l.mu.Unlock()
		})
	}, OK
}

// AllowMessage counts one message (at MAIL FROM). False means over the hourly limit.
func (l *Limiter) AllowMessage(ip net.IP) bool {
	key := Key(ip)
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	s, r := l.get(key, now)
	if r != OK {
		return false
	}
	if now.Sub(s.msgStart) >= time.Hour {
		s.msgStart, s.msgs = now, 0
	}
	if l.lim.MessagesPerHour > 0 && s.msgs >= l.lim.MessagesPerHour {
		return false
	}
	s.msgs++
	return true
}

// Tracked is the number of networks held (for tests and metrics).
func (l *Limiter) Tracked() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.state)
}

func (l *Limiter) get(key string, now time.Time) (*state, Reason) {
	if s, ok := l.state[key]; ok {
		s.lastTouched = now
		return s, OK
	}
	if len(l.state) >= l.lim.MaxTracked {
		l.evict(now)
		if len(l.state) >= l.lim.MaxTracked {
			return nil, TooMany
		}
	}
	s := &state{connStart: now, msgStart: now, lastTouched: now}
	l.state[key] = s
	return s, OK
}

// evict drops idle networks whose windows have both ended; failing that, the least recently
// touched idle network. A network with an open connection is never dropped (its count matters).
func (l *Limiter) evict(now time.Time) {
	var oldestKey string
	var oldest time.Time
	for k, s := range l.state {
		if s.active > 0 {
			continue
		}
		if now.Sub(s.msgStart) >= time.Hour && now.Sub(s.connStart) >= time.Minute {
			delete(l.state, k)
			continue
		}
		if oldestKey == "" || s.lastTouched.Before(oldest) {
			oldestKey, oldest = k, s.lastTouched
		}
	}
	if len(l.state) >= l.lim.MaxTracked && oldestKey != "" {
		delete(l.state, oldestKey)
	}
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
