// Package proxyproto reads HAProxy PROXY protocol v1 and v2 headers from trusted load balancers,
// so rate limits, SPF and logs see the real client address instead of the balancer's.
//
// Rules:
//   - A connection from a trusted proxy (TrustedCIDRs) must start with a valid PROXY header
//     (v1 TCP4/TCP6, or v2 PROXY command over TCP/IPv4 or TCP/IPv6), read within HeaderTimeout.
//     A missing, malformed, LOCAL or UNKNOWN header closes the connection.
//   - A connection from anywhere else is passed through, but if the first bytes it sends look
//     like a PROXY header, it is closed: only a trusted proxy may name a client address.
//
// Headers are parsed by github.com/pires/go-proxyproto. This package adds the policy (who may
// send one), reads the header off the accept loop with a deadline and a cap on connections in
// the handshake, and the guard for untrusted sources.
package proxyproto

import (
	"bytes"
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"
	"time"

	pp "github.com/pires/go-proxyproto"
)

var v2Sig = []byte("\r\n\r\n\x00\r\nQUIT\n")

// ErrBadHeader is returned for a trusted connection whose header is missing, malformed, LOCAL or
// UNKNOWN, or not TCP over IPv4 or IPv6: there is no client address to rate-limit by.
var ErrBadHeader = errors.New("proxyproto: missing or unusable PROXY header from a trusted proxy")

// Handshake reads the PROXY header a trusted proxy must send, within timeout. The returned
// connection's RemoteAddr is the client the proxy named.
func Handshake(c net.Conn, timeout time.Duration) (net.Conn, error) {
	pc := pp.NewConn(c, pp.WithPolicy(pp.REQUIRE), pp.SetReadHeaderTimeout(timeout),
		pp.ValidateHeader(func(h *pp.Header) error {
			if !h.Command.IsProxy() {
				return ErrBadHeader
			}
			if _, _, ok := h.TCPAddrs(); !ok {
				return ErrBadHeader
			}
			return nil
		}))
	if pc.ProxyHeader() == nil {
		return nil, ErrBadHeader
	}
	return pc, nil
}

// ErrUntrustedProxyHeader is returned by Read on an untrusted connection that sent a PROXY header.
var ErrUntrustedProxyHeader = errors.New("proxyproto: PROXY header from an untrusted source")

// ParseCIDRs reads a comma-separated list. Empty input means PROXY is disabled.
func ParseCIDRs(list string) ([]*net.IPNet, error) {
	var out []*net.IPNet
	for _, part := range strings.Split(list, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if !strings.Contains(part, "/") {
			if ip := net.ParseIP(part); ip != nil {
				if ip.To4() != nil {
					part += "/32"
				} else {
					part += "/128"
				}
			}
		}
		_, n, err := net.ParseCIDR(part)
		if err != nil {
			return nil, fmt.Errorf("bad CIDR %q", part)
		}
		out = append(out, n)
	}
	return out, nil
}

// Listener wraps the base listener.
type Listener struct {
	net.Listener
	Trusted       []*net.IPNet
	HeaderTimeout time.Duration
	// MaxPending caps connections accepted but not yet handed on (still in the PROXY header
	// read). Default 64. When full, the loop stops accepting until one finishes.
	MaxPending int
	// OnReject is told why a connection was closed (optional).
	OnReject func(remote net.Addr, err error)
	// OnAcceptError is told about a transient accept error before the loop backs off (optional).
	OnAcceptError func(err error)

	once    sync.Once
	ready   chan accepted
	done    chan struct{}
	close   sync.Once
	sem     chan struct{}
	exited  chan struct{}
	exitErr error
}

type accepted struct {
	conn net.Conn
	err  error
}

func (l *Listener) trusted(a net.Addr) bool {
	tcp, ok := a.(*net.TCPAddr)
	if !ok {
		return false
	}
	for _, n := range l.Trusted {
		if n.Contains(tcp.IP) {
			return true
		}
	}
	return false
}

func (l *Listener) start() {
	l.ready = make(chan accepted)
	l.done = make(chan struct{})
	l.exited = make(chan struct{})
	n := l.MaxPending
	if n <= 0 {
		n = 64
	}
	l.sem = make(chan struct{}, n)
	go l.loop()
}

const (
	minBackoff = 5 * time.Millisecond
	maxBackoff = time.Second
)

// loop accepts until the listener is closed. Any other accept error (too many open files, a
// reset during the handshake) is retried with capped exponential backoff, so the listener never
// dies quietly. If it does stop, Accept returns the error instead of blocking.
func (l *Listener) loop() {
	backoff := time.Duration(0)
	for {
		select {
		case l.sem <- struct{}{}:
		case <-l.done:
			l.exit(net.ErrClosed)
			return
		}
		c, err := l.Listener.Accept()
		if err != nil {
			<-l.sem
			if errors.Is(err, net.ErrClosed) || l.isClosed() {
				l.exit(err)
				return
			}
			if l.OnAcceptError != nil {
				l.OnAcceptError(err)
			}
			if backoff == 0 {
				backoff = minBackoff
			} else if backoff *= 2; backoff > maxBackoff {
				backoff = maxBackoff
			}
			select {
			case <-time.After(backoff):
			case <-l.done:
				l.exit(net.ErrClosed)
				return
			}
			continue
		}
		backoff = 0
		go l.handle(c)
	}
}

func (l *Listener) exit(err error) {
	l.exitErr = err
	close(l.exited)
}

func (l *Listener) isClosed() bool {
	select {
	case <-l.done:
		return true
	default:
		return false
	}
}

func (l *Listener) handle(c net.Conn) {
	var out net.Conn
	if l.trusted(c.RemoteAddr()) {
		timeout := l.HeaderTimeout
		if timeout <= 0 {
			timeout = 5 * time.Second
		}
		pc, err := Handshake(c, timeout)
		if err != nil {
			<-l.sem
			if l.OnReject != nil {
				l.OnReject(c.RemoteAddr(), err)
			}
			_ = c.Close()
			return
		}
		out = pc
	} else {
		out = &guardConn{Conn: c, onReject: l.OnReject}
	}
	<-l.sem // the handshake is over; waiting for Accept does not hold a pending slot
	select {
	case l.ready <- accepted{conn: out}:
	case <-l.done:
		_ = out.Close()
	}
}

// Accept returns the next connection whose header (if any) has been read.
func (l *Listener) Accept() (net.Conn, error) {
	l.once.Do(l.start)
	select {
	case a := <-l.ready:
		return a.conn, a.err
	case <-l.done:
		return nil, net.ErrClosed
	case <-l.exited:
		return nil, l.exitErr
	}
}

func (l *Listener) Close() error {
	l.once.Do(l.start)
	l.close.Do(func() { close(l.done) })
	return l.Listener.Close()
}

// guardConn closes a direct connection whose first bytes are a PROXY header.
type guardConn struct {
	net.Conn
	onReject func(net.Addr, error)
	checked  bool
	pending  []byte
}

func (g *guardConn) Read(p []byte) (int, error) {
	if !g.checked {
		g.checked = true
		// Collect just enough of the client's first bytes to tell (a v2 signature is 12 bytes).
		buf := make([]byte, 0, len(v2Sig))
		var err error
		for looksLikeProxy(buf) == maybe && err == nil {
			tmp := make([]byte, len(v2Sig)-len(buf))
			var n int
			n, err = g.Conn.Read(tmp)
			buf = append(buf, tmp[:n]...)
		}
		if looksLikeProxy(buf) == yes {
			if g.onReject != nil {
				g.onReject(g.Conn.RemoteAddr(), ErrUntrustedProxyHeader)
			}
			_ = g.Conn.Close()
			return 0, ErrUntrustedProxyHeader
		}
		g.pending = buf
		if len(buf) == 0 {
			return 0, err
		}
	}
	if len(g.pending) > 0 {
		n := copy(p, g.pending)
		g.pending = g.pending[n:]
		return n, nil
	}
	return g.Conn.Read(p)
}

type verdict int

const (
	maybe verdict = iota
	yes
	no
)

// looksLikeProxy says whether a prefix is a PROXY header start ("PROXY " or the v2 signature).
func looksLikeProxy(b []byte) verdict {
	v1 := []byte("PROXY ")
	match := func(sig []byte) verdict {
		n := len(b)
		if n > len(sig) {
			n = len(sig)
		}
		if !bytes.Equal(b[:n], sig[:n]) {
			return no
		}
		if len(b) >= len(sig) {
			return yes
		}
		return maybe
	}
	a, c := match(v1), match(v2Sig)
	switch {
	case a == yes || c == yes:
		return yes
	case a == no && c == no:
		return no
	}
	return maybe
}
