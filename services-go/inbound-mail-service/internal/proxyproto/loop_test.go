package proxyproto

import (
	"errors"
	"net"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type tcpPipe struct {
	net.Conn
	remote net.Addr
}

func (p tcpPipe) RemoteAddr() net.Addr { return p.remote }

// fakeListener returns queued results; when the queue is empty it blocks until closed.
type fakeListener struct {
	mu      sync.Mutex
	queue   []func() (net.Conn, error)
	calls   atomic.Int32
	closed  chan struct{}
	wake    chan struct{}
	onClose sync.Once
}

func newFake() *fakeListener {
	return &fakeListener{closed: make(chan struct{}), wake: make(chan struct{}, 100)}
}

func (f *fakeListener) push(fn func() (net.Conn, error)) {
	f.mu.Lock()
	f.queue = append(f.queue, fn)
	f.mu.Unlock()
	f.wake <- struct{}{}
}

func (f *fakeListener) Accept() (net.Conn, error) {
	f.calls.Add(1)
	for {
		f.mu.Lock()
		if len(f.queue) > 0 {
			fn := f.queue[0]
			f.queue = f.queue[1:]
			f.mu.Unlock()
			return fn()
		}
		f.mu.Unlock()
		select {
		case <-f.wake:
		case <-f.closed:
			return nil, net.ErrClosed
		}
	}
}
func (f *fakeListener) Close() error   { f.onClose.Do(func() { close(f.closed) }); return nil }
func (f *fakeListener) Addr() net.Addr { return &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 25} }

type tempErr struct{}

func (tempErr) Error() string   { return "accept: too many open files" }
func (tempErr) Timeout() bool   { return false }
func (tempErr) Temporary() bool { return true }

func TestTransientAcceptErrorsAreRetried(t *testing.T) {
	f := newFake()
	var errs atomic.Int32
	l := &Listener{Listener: f, OnAcceptError: func(error) { errs.Add(1) }}
	defer l.Close()
	for i := 0; i < 4; i++ {
		f.push(func() (net.Conn, error) { return nil, tempErr{} })
	}
	f.push(func() (net.Conn, error) { return nil, errors.New("connection reset by peer") })
	client, server := net.Pipe()
	defer client.Close()
	f.push(func() (net.Conn, error) { return server, nil })

	got := make(chan net.Conn, 1)
	go func() {
		c, err := l.Accept()
		if err == nil {
			got <- c
		}
	}()
	select {
	case c := <-got:
		c.Close()
	case <-time.After(3 * time.Second):
		t.Fatal("listener died on transient errors")
	}
	if errs.Load() != 5 {
		t.Fatalf("errors seen %d", errs.Load())
	}
}

func TestClosedListenerMakesAcceptReturn(t *testing.T) {
	f := newFake()
	l := &Listener{Listener: f}
	_ = f.Close() // the base closes underneath (e.g. shutdown elsewhere)
	done := make(chan error, 2)
	go func() { _, err := l.Accept(); done <- err }()
	go func() { _, err := l.Accept(); done <- err }()
	for i := 0; i < 2; i++ {
		select {
		case err := <-done:
			if !errors.Is(err, net.ErrClosed) {
				t.Fatalf("err %v", err)
			}
		case <-time.After(2 * time.Second):
			t.Fatal("Accept blocked after the loop exited")
		}
	}
	_ = l.Close()
	if _, err := l.Accept(); err == nil {
		t.Fatal("Accept after Close succeeded")
	}
}

func TestPendingHandshakesAreCapped(t *testing.T) {
	f := newFake()
	trusted, _ := ParseCIDRs("10.0.0.0/8")
	l := &Listener{Listener: f, Trusted: trusted, MaxPending: 2, HeaderTimeout: 300 * time.Millisecond}
	defer l.Close()
	var clients []net.Conn
	for i := 0; i < 5; i++ {
		c, s := net.Pipe()
		clients = append(clients, c)
		conn := tcpPipe{Conn: s, remote: &net.TCPAddr{IP: net.IPv4(10, 0, 0, byte(i+1)), Port: 4000}}
		f.push(func() (net.Conn, error) { return conn, nil })
	}
	defer func() {
		for _, c := range clients {
			c.Close()
		}
	}()
	go func() { _, _ = l.Accept() }() // start the loop
	time.Sleep(100 * time.Millisecond)
	// Two trusted connections sit in the header read; the loop must not take a third.
	if n := f.calls.Load(); n != 2 {
		t.Fatalf("base Accept called %d times with 2 pending slots", n)
	}
	// Their header deadlines pass, they are closed and their slots free up.
	time.Sleep(500 * time.Millisecond)
	if n := f.calls.Load(); n < 4 {
		t.Fatalf("slots not released after the header timeout: %d calls", n)
	}
}
