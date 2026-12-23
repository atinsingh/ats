package smtpd

import (
	"bufio"
	"encoding/binary"
	"io"
	"log/slog"
	"net"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/emersion/go-smtp"

	"github.com/jobocate/inbound-mail-service/internal/appclient"
	"github.com/jobocate/inbound-mail-service/internal/proxyproto"
	"github.com/jobocate/inbound-mail-service/internal/ratelimit"
	"github.com/jobocate/inbound-mail-service/internal/recipients"
)

// startChain runs the production listener chain: TCP -> PROXY -> rate limit -> SMTP.
func startChain(t *testing.T, app *fakeApp, trusted string, lim *ratelimit.Limiter) string {
	t.Helper()
	api := httptest.NewServer(app.handler())
	t.Cleanup(api.Close)
	client := appclient.New(api.URL, "test-internal-token")
	srv := New(Config{Hostname: "mx.test", MaxBytes: 1 << 20, MaxRecipients: 3, Timeout: 5 * time.Second}, Deps{
		Recipients: recipients.New(client, time.Minute), Deliverer: client, Resolver: noDNS{},
		Log: slog.New(slog.NewTextHandler(io.Discard, nil)), Limiter: lim,
	})
	cidrs, err := proxyproto.ParseCIDRs(trusted)
	if err != nil {
		t.Fatal(err)
	}
	base, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	pl := &proxyproto.Listener{Listener: base, Trusted: cidrs, HeaderTimeout: 300 * time.Millisecond}
	ln := &ratelimit.Listener{Listener: pl, Limiter: lim, Hostname: "mx.test"}
	go func() { _ = srv.Serve(ln) }()
	t.Cleanup(func() { _ = srv.Close() })
	return base.Addr().String()
}

func deliverOver(t *testing.T, c net.Conn) error {
	t.Helper()
	cl := smtp.NewClient(c)
	defer cl.Close()
	if err := cl.Hello("lb-client.example"); err != nil {
		return err
	}
	if err := cl.Mail("dana@client.example", nil); err != nil {
		return err
	}
	if err := cl.Rcpt("s-abc@reply.agency.example", nil); err != nil {
		return err
	}
	w, err := cl.Data()
	if err != nil {
		return err
	}
	_, _ = io.WriteString(w, reply)
	return w.Close()
}

func proxyV2(src string) []byte {
	out := []byte("\r\n\r\n\x00\r\nQUIT\n")
	out = append(out, 0x21, 0x11, 0, 12)
	body := make([]byte, 12)
	copy(body[0:4], net.ParseIP(src).To4())
	copy(body[4:8], net.ParseIP("127.0.0.1").To4())
	binary.BigEndian.PutUint16(body[8:10], 40000)
	binary.BigEndian.PutUint16(body[10:12], 25)
	return append(out, body...)
}

func TestTrustedProxyV1AndV2GiveRealClient(t *testing.T) {
	for name, header := range map[string][]byte{
		"v1": []byte("PROXY TCP4 203.0.113.7 127.0.0.1 40000 25\r\n"),
		"v2": proxyV2("203.0.113.7"),
	} {
		app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
		lim := ratelimit.New(ratelimit.Limits{MaxConcurrent: 5, MessagesPerHour: 100}, nil)
		addr := startChain(t, app, "127.0.0.0/8", lim)
		c, err := net.Dial("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := c.Write(header); err != nil {
			t.Fatal(err)
		}
		if err := deliverOver(t, c); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if len(app.stored) != 1 || *app.stored[0].RemoteIP != "203.0.113.7" {
			t.Fatalf("%s: smtpd saw %+v", name, app.stored)
		}
		if !lim.Has("203.0.113.7") || lim.Has("127.0.0.1") {
			t.Fatalf("%s: limiter keyed on the proxy, not the client", name)
		}
	}
}

func TestUntrustedSourceSendingProxyHeaderIsClosed(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	addr := startChain(t, app, "10.0.0.0/8", ratelimit.New(ratelimit.Limits{}, nil))
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	r := bufio.NewReader(c)
	_ = c.SetReadDeadline(time.Now().Add(3 * time.Second))
	if greet, _ := r.ReadString('\n'); !strings.HasPrefix(greet, "220") {
		t.Fatalf("greeting %q", greet)
	}
	_, _ = c.Write([]byte("PROXY TCP4 198.51.100.1 127.0.0.1 1 25\r\nEHLO x\r\n"))
	rest, _ := io.ReadAll(r)
	if strings.Contains(string(rest), "250") {
		t.Fatalf("connection kept going: %q", rest)
	}
	// A plain client from the same untrusted source still works (PROXY detection does not misfire).
	c2, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	if err := deliverOver(t, c2); err != nil || len(app.stored) != 1 || *app.stored[0].RemoteIP != "127.0.0.1" {
		t.Fatalf("plain client: %v %+v", err, app.stored)
	}
}

func TestTrustedProxyWithoutHeaderIsClosed(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	addr := startChain(t, app, "127.0.0.1", ratelimit.New(ratelimit.Limits{}, nil))
	// Sends SMTP straight away, no header.
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	_ = c.SetReadDeadline(time.Now().Add(3 * time.Second))
	_, _ = c.Write([]byte("EHLO x\r\n"))
	if out, _ := io.ReadAll(c); len(out) != 0 {
		t.Fatalf("got %q", out)
	}
	c.Close()
	// Sends nothing: closed at the header deadline.
	c, err = net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	_ = c.SetReadDeadline(time.Now().Add(3 * time.Second))
	start := time.Now()
	out, err := io.ReadAll(c)
	if len(out) != 0 || err != nil || time.Since(start) > 2*time.Second {
		t.Fatalf("got %q err=%v after %v", out, err, time.Since(start))
	}
	if len(app.stored) != 0 {
		t.Fatal("stored without a header")
	}
}
