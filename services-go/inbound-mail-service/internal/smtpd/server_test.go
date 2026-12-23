package smtpd

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/emersion/go-smtp"

	"github.com/jobocate/inbound-mail-service/internal/appclient"
	"github.com/jobocate/inbound-mail-service/internal/ratelimit"
	"github.com/jobocate/inbound-mail-service/internal/recipients"
)

type noDNS struct{}

func nf(n string) error                                                      { return &net.DNSError{Err: "no such host", Name: n, IsNotFound: true} }
func (noDNS) LookupTXT(_ context.Context, n string) ([]string, error)        { return nil, nf(n) }
func (noDNS) LookupMX(_ context.Context, n string) ([]*net.MX, error)        { return nil, nf(n) }
func (noDNS) LookupIPAddr(_ context.Context, n string) ([]net.IPAddr, error) { return nil, nf(n) }
func (noDNS) LookupAddr(_ context.Context, n string) ([]string, error)       { return nil, nf(n) }

// fakeApp stands in for application-service's internal API.
type fakeApp struct {
	mu         sync.Mutex
	accept     map[string]bool
	lookupDown bool
	storeCode  int
	block      chan struct{} // when set, the store waits on it
	lookups    int
	stored     []appclient.InboundMail
	auth       []string
}

func (f *fakeApp) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/internal/v1/inbound-mail/recipients", func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.lookups++
		f.auth = append(f.auth, r.Header.Get("Authorization"))
		if f.lookupDown {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		var q struct{ Address string }
		if r.Method != http.MethodPost || r.URL.RawQuery != "" || json.NewDecoder(r.Body).Decode(&q) != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if f.accept[q.Address] {
			_, _ = w.Write([]byte(`{"accept":true}`))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	})
	mux.HandleFunc("/internal/v1/inbound-mail", func(w http.ResponseWriter, r *http.Request) {
		if f.block != nil {
			<-f.block
		}
		f.mu.Lock()
		defer f.mu.Unlock()
		var m appclient.InboundMail
		if err := json.NewDecoder(r.Body).Decode(&m); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if f.storeCode != 0 && f.storeCode != 200 {
			w.WriteHeader(f.storeCode)
			return
		}
		f.stored = append(f.stored, m)
		_, _ = w.Write([]byte(`{"id":"m1","route":"THREAD","duplicate":false}`))
	})
	return mux
}

func start(t *testing.T, app *fakeApp, maxBytes int64) string {
	t.Helper()
	return startWith(t, app, maxBytes, nil, nil)
}

func startWith(t *testing.T, app *fakeApp, maxBytes int64, limiter *ratelimit.Limiter, tlsCfg *tls.Config) string {
	t.Helper()
	return startCfg(t, app, func(c *Config) { c.MaxBytes = maxBytes; c.TLS = tlsCfg }, limiter)
}

func startCfg(t *testing.T, app *fakeApp, mod func(*Config), limiter *ratelimit.Limiter) string {
	t.Helper()
	api := httptest.NewServer(app.handler())
	t.Cleanup(api.Close)
	client := appclient.New(api.URL, "test-internal-token")
	cfg := Config{Hostname: "mx.test", MaxBytes: 1 << 20, MaxRecipients: 3, Timeout: 5 * time.Second}
	mod(&cfg)
	srv := New(cfg, Deps{
		Limiter:    limiter,
		Recipients: recipients.New(client, time.Minute),
		Deliverer:  client,
		Resolver:   noDNS{},
		Log:        slog.New(slog.NewTextHandler(io.Discard, nil)),
		Now:        func() time.Time { return time.Date(2026, 12, 23, 9, 0, 0, 0, time.UTC) },
	})
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go func() { _ = srv.Serve(l) }()
	t.Cleanup(func() { _ = srv.Close() })
	return l.Addr().String()
}

const reply = "From: Dana <dana@client.example>\r\nTo: s-abc@reply.agency.example\r\nSubject: Re: Senior Accountant\r\nMessage-ID: <r1@client.example>\r\nIn-Reply-To: <o1@reply.agency.example>\r\n\r\nLet's interview her next week.\r\n"

func send(t *testing.T, addr, from string, rcpts []string, body string) error {
	t.Helper()
	c, err := smtp.Dial(addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if err := c.Hello("mx.client.example"); err != nil {
		return err
	}
	if err := c.Mail(from, nil); err != nil {
		return err
	}
	for _, r := range rcpts {
		if err := c.Rcpt(r, nil); err != nil {
			return err
		}
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := io.WriteString(w, body); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return c.Quit()
}

func code(err error) int {
	var se *smtp.SMTPError
	if errors.As(err, &se) {
		return se.Code
	}
	return 0
}

func TestReplyIsAcceptedAndPostedWithSignals(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true, "decisions@reply.agency.example": true}}
	addr := start(t, app, 1<<20)
	if err := send(t, addr, "dana@client.example", []string{"decisions@reply.agency.example", "S-ABC@reply.agency.example"}, reply); err != nil {
		t.Fatal(err)
	}
	if len(app.stored) != 1 {
		t.Fatalf("stored %d", len(app.stored))
	}
	m := app.stored[0]
	if m.Recipients[0] != "s-abc@reply.agency.example" || m.Recipients[1] != "decisions@reply.agency.example" {
		t.Fatalf("recipients %v (thread token must come first)", m.Recipients)
	}
	if *m.MessageID != "<r1@client.example>" || *m.InReplyTo != "<o1@reply.agency.example>" || *m.FromAddress != "dana@client.example" {
		t.Fatalf("ids %+v", m)
	}
	if !strings.Contains(*m.TextBody, "interview her") || m.Bounce || m.AutoSubmitted || len(m.RawSHA256) != 64 {
		t.Fatalf("payload %+v", m)
	}
	if m.Auth.SPF != "none" || m.Auth.DKIM != "none" || m.Auth.DMARC != "none" || *m.RemoteIP != "127.0.0.1" || m.ReceivedAt != "2026-12-23T09:00:00Z" {
		t.Fatalf("signals %+v %v", m.Auth, *m.RemoteIP)
	}
	for _, a := range app.auth {
		if a != "Bearer test-internal-token" {
			t.Fatalf("auth header %q", a)
		}
	}
}

func TestUnknownRecipientAndRelayAttemptsRejectedAtRcpt(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{}}
	addr := start(t, app, 1<<20)
	for _, rcpt := range []string{"nobody@reply.agency.example", "victim@gmail.example", "no-reply@reply.agency.example"} {
		err := send(t, addr, "spammer@bad.example", []string{rcpt}, reply)
		if code(err) != 550 {
			t.Fatalf("%s: want 550, got %v", rcpt, err)
		}
	}
	// A source route or quoted local part never reaches the lookup.
	if err := send(t, addr, "x@bad.example", []string{"\"a@b\"@reply.agency.example"}, reply); code(err) != 501 && code(err) != 550 {
		t.Fatalf("quoted: %v", err)
	}
	if len(app.stored) != 0 {
		t.Fatal("stored mail for an unknown recipient")
	}
}

func TestLookupOutageIsTemporaryFailure(t *testing.T) {
	app := &fakeApp{lookupDown: true}
	addr := start(t, app, 1<<20)
	if err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply); code(err) != 451 {
		t.Fatalf("want 451, got %v", err)
	}
}

func TestStoreAnswersMapToSmtpCodes(t *testing.T) {
	for want, status := range map[int]int{451: 503, 550: 404} {
		app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}, storeCode: status}
		addr := start(t, app, 1<<20)
		if err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply); code(err) != want {
			t.Fatalf("store %d: want %d, got %v", status, want, err)
		}
	}
}

func TestOversizedMessageIsRefused(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	addr := start(t, app, 2048)
	big := reply + strings.Repeat("x", 4000) + "\r\n"
	if err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, big); code(err) != 552 {
		t.Fatalf("want 552, got %v", err)
	}
	if len(app.stored) != 0 {
		t.Fatal("stored an oversized message")
	}
}

func TestOneRecipientDomainPerTransaction(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true, "s-xyz@reply.other.example": true}}
	addr := start(t, app, 1<<20)
	err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example", "s-xyz@reply.other.example"}, reply)
	var se *smtp.SMTPError
	if !errors.As(err, &se) || se.Code != 452 || se.EnhancedCode != (smtp.EnhancedCode{4, 5, 3}) {
		t.Fatalf("want 452 4.5.3, got %v", err)
	}
	if app.lookups != 1 {
		t.Fatalf("second domain was looked up: %d", app.lookups)
	}
}

func TestDuplicateFromIsRefused(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	addr := start(t, app, 1<<20)
	two := "From: boss@client.example\r\nFrom: attacker@evil.example\r\nSubject: Re: x\r\n\r\nPass.\r\n"
	if err := send(t, addr, "attacker@evil.example", []string{"s-abc@reply.agency.example"}, two); code(err) != 550 {
		t.Fatalf("want 550, got %v", err)
	}
	if len(app.stored) != 0 {
		t.Fatal("stored a message with two From fields")
	}
}

func TestQuotedLocalPartGetsDMARCPermerror(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	addr := start(t, app, 1<<20)
	spoof := "From: \"boss@client.example\"@evil.example\r\nSubject: Re: x\r\n\r\nInterview.\r\n"
	if err := send(t, addr, "x@evil.example", []string{"s-abc@reply.agency.example"}, spoof); err != nil {
		t.Fatal(err)
	}
	if len(app.stored) != 1 || app.stored[0].Auth.DMARC != "permerror" || app.stored[0].Auth.Aligned {
		t.Fatalf("%+v", app.stored)
	}
}

func TestTooManyRecipients(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"a@reply.agency.example": true, "b@reply.agency.example": true, "c@reply.agency.example": true, "d@reply.agency.example": true}}
	addr := start(t, app, 1<<20)
	err := send(t, addr, "dana@client.example", []string{"a@reply.agency.example", "b@reply.agency.example", "c@reply.agency.example", "d@reply.agency.example"}, reply)
	if code(err) != 452 {
		t.Fatalf("want 452, got %v", err)
	}
}

func TestBounceAndAutoReplyAreFlaggedNotDropped(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	addr := start(t, app, 1<<20)
	ooo := "From: dana@client.example\r\nSubject: Automatic reply: Senior Accountant\r\nAuto-Submitted: auto-replied\r\n\r\nI am out of the office.\r\n"
	if err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, ooo); err != nil {
		t.Fatal(err)
	}
	if err := send(t, addr, "", []string{"s-abc@reply.agency.example"}, "From: MAILER-DAEMON@mx.client.example\r\nSubject: Undeliverable\r\n\r\nfailed\r\n"); err != nil {
		t.Fatal(err)
	}
	if len(app.stored) != 2 || !app.stored[0].AutoSubmitted || app.stored[0].Bounce || !app.stored[1].Bounce || app.stored[1].EnvelopeFrom != nil {
		t.Fatalf("%+v", app.stored)
	}
}

func TestLookupsAreCached(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	addr := start(t, app, 1<<20)
	for i := 0; i < 3; i++ {
		if err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply); err != nil {
			t.Fatal(err)
		}
	}
	if app.lookups != 1 {
		t.Fatalf("lookups %d", app.lookups)
	}
}

func TestNoAuthOffered(t *testing.T) {
	addr := start(t, &fakeApp{}, 1<<20)
	c, err := smtp.Dial(addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if err := c.Hello("x.example"); err != nil {
		t.Fatal(err)
	}
	if ok, _ := c.Extension("AUTH"); ok {
		t.Fatal("AUTH offered")
	}
}

func TestMask(t *testing.T) {
	if Mask("dana@client.example") != "d***@client.example" || Mask("bad") != "***" {
		t.Fatal(Mask("dana@client.example"))
	}
}

func TestMessagesPerHourRefusedAtMailFrom(t *testing.T) {
	clock := time.Date(2026, 12, 23, 9, 0, 0, 0, time.UTC)
	lim := ratelimit.New(ratelimit.Limits{MessagesPerHour: 2}, func() time.Time { return clock })
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	addr := startWith(t, app, 1<<20, lim, nil)
	for i := 0; i < 2; i++ {
		if err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply); err != nil {
			t.Fatal(err)
		}
	}
	err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply)
	var se *smtp.SMTPError
	if !errors.As(err, &se) || se.Code != 451 || se.EnhancedCode != (smtp.EnhancedCode{4, 7, 1}) {
		t.Fatalf("want 451 4.7.1 at MAIL FROM, got %v", err)
	}
	if len(app.stored) != 2 {
		t.Fatalf("stored %d", len(app.stored))
	}
}

func selfSigned(t *testing.T) (tls.Certificate, *x509.CertPool) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "mx.test"},
		DNSNames: []string{"mx.test"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour),
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	leaf, _ := x509.ParseCertificate(der)
	pool := x509.NewCertPool()
	pool.AddCert(leaf)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key, Leaf: leaf}, pool
}

func TestStartTLSHandshakeAndDelivery(t *testing.T) {
	cert, pool := selfSigned(t)
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	addr := startWith(t, app, 1<<20, nil, &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12})

	plain, err := smtp.Dial(addr)
	if err != nil {
		t.Fatal(err)
	}
	if err := plain.Hello("client.example"); err != nil {
		t.Fatal(err)
	}
	if ok, _ := plain.Extension("STARTTLS"); !ok {
		t.Fatal("STARTTLS not offered")
	}
	plain.Close()

	c, err := smtp.DialStartTLS(addr, &tls.Config{ServerName: "mx.test", RootCAs: pool, MinVersion: tls.VersionTLS12})
	if err != nil {
		t.Fatalf("STARTTLS: %v", err)
	}
	defer c.Close()
	if err := c.Mail("dana@client.example", nil); err != nil {
		t.Fatal(err)
	}
	// The handshake runs on the first command after STARTTLS.
	state, ok := c.TLSConnectionState()
	if !ok || !state.HandshakeComplete || state.Version < tls.VersionTLS12 {
		t.Fatalf("tls state %+v", state)
	}
	if err := c.Rcpt("s-abc@reply.agency.example", nil); err != nil {
		t.Fatal(err)
	}
	w, err := c.Data()
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.WriteString(w, reply)
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	if len(app.stored) != 1 {
		t.Fatalf("stored %d over TLS", len(app.stored))
	}

	// A client that insists on TLS 1.1 is refused.
	old, err := smtp.DialStartTLS(addr, &tls.Config{ServerName: "mx.test", RootCAs: pool, MaxVersion: tls.VersionTLS11})
	if err == nil {
		err = old.Mail("dana@client.example", nil) // forces the handshake
		old.Close()
	}
	if err == nil {
		t.Fatal("TLS 1.1 accepted")
	}
}

func TestFailedRecipientsEndTheSession(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{}}
	addr := startCfg(t, app, func(c *Config) { c.MaxFailedRcpt = 3 }, nil)
	c, err := smtp.Dial(addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	_ = c.Hello("x.example")
	_ = c.Mail("h@bad.example", nil)
	for i := 1; i <= 3; i++ {
		err := c.Rcpt(fmt.Sprintf("guess%d@reply.agency.example", i), nil)
		want := 550
		if i == 3 {
			want = 421
		}
		if code(err) != want {
			t.Fatalf("rcpt %d: want %d, got %v", i, want, err)
		}
	}
	if err := c.Rcpt("guess4@reply.agency.example", nil); err == nil || code(err) == 550 {
		t.Fatalf("connection still answering after 421: %v", err)
	}
}

func TestOverTheCeilingEveryRecipientGetsTheSameTemporaryFailure(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	clock := time.Date(2026, 12, 23, 9, 0, 0, 0, time.UTC)
	var mu sync.Mutex
	now := func() time.Time { mu.Lock(); defer mu.Unlock(); return clock }
	lim := ratelimit.New(ratelimit.Limits{FailedRcpts: 2, FailWindow: 10 * time.Minute}, now)
	addr := startCfg(t, app, func(*Config) {}, lim)
	for i := 0; i < 2; i++ {
		if err := send(t, addr, "relay@provider.example", []string{fmt.Sprintf("guess%d@reply.agency.example", i)}, reply); code(err) != 550 {
			t.Fatalf("below the ceiling: %v", err)
		}
	}
	lookups := app.lookups
	c, err := smtp.Dial(addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	_ = c.Hello("relay.provider.example")
	_ = c.Mail("relay@provider.example", nil)
	answers := map[string]string{}
	// On one connection: the session stays open, and valid, unknown and other-domain recipients
	// all get the identical answer.
	for _, rcpt := range []string{"s-abc@reply.agency.example", "guess9@reply.agency.example", "x@reply.other.example"} {
		err := c.Rcpt(rcpt, nil)
		var se *smtp.SMTPError
		if !errors.As(err, &se) || se.Code != 450 || se.EnhancedCode != (smtp.EnhancedCode{4, 7, 1}) {
			t.Fatalf("%s: want 450 4.7.1, got %v", rcpt, err)
		}
		answers[rcpt] = se.Error()
	}
	if answers["s-abc@reply.agency.example"] != answers["guess9@reply.agency.example"] ||
		answers["guess9@reply.agency.example"] != answers["x@reply.other.example"] {
		t.Fatalf("answers differ: %v", answers)
	}
	if app.lookups != lookups {
		t.Fatal("a recipient was looked up over the ceiling (timing oracle)")
	}
	// Still within the window: still 450. After it, the relay's retry gets through.
	mu.Lock()
	clock = clock.Add(5 * time.Minute)
	mu.Unlock()
	if err := send(t, addr, "relay@provider.example", []string{"s-abc@reply.agency.example"}, reply); code(err) != 450 {
		t.Fatalf("inside the window: %v", err)
	}
	mu.Lock()
	clock = clock.Add(16 * time.Minute)
	mu.Unlock()
	if err := send(t, addr, "relay@provider.example", []string{"s-abc@reply.agency.example"}, reply); err != nil {
		t.Fatalf("after the window: %v", err)
	}
	if len(app.stored) != 1 {
		t.Fatalf("stored %d", len(app.stored))
	}
}

func TestDataSemaphoreAnswers452WhenFull(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}, block: make(chan struct{})}
	addr := startCfg(t, app, func(c *Config) { c.MaxConcurrentData = 1; c.DataSlotWait = 200 * time.Millisecond }, nil)
	first := make(chan error, 1)
	go func() { first <- send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply) }()
	// Wait until the first message is inside DATA (its store is blocked).
	deadline := time.Now().Add(3 * time.Second)
	for {
		app.mu.Lock()
		n := app.lookups
		app.mu.Unlock()
		if n > 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("first message never started")
		}
		time.Sleep(10 * time.Millisecond)
	}
	time.Sleep(100 * time.Millisecond)
	err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply)
	var se *smtp.SMTPError
	if !errors.As(err, &se) || se.Code != 452 || se.EnhancedCode != (smtp.EnhancedCode{4, 3, 1}) {
		t.Fatalf("want 452 4.3.1, got %v", err)
	}
	close(app.block)
	if err := <-first; err != nil {
		t.Fatalf("first: %v", err)
	}
	if err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply); err != nil {
		t.Fatalf("after the slot freed: %v", err)
	}
}

func TestSlowlorisBodyIsCutAtTheDeadlineAndFreesItsSlot(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	lim := ratelimit.New(ratelimit.Limits{MaxDataPerNetwork: 1}, nil)
	addr := startCfg(t, app, func(c *Config) { c.DataDeadline = 300 * time.Millisecond }, lim)
	conn, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	r := bufio.NewReader(conn)
	expect := func(prefix string) {
		t.Helper()
		_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				t.Fatalf("waiting for %s: %v", prefix, err)
			}
			if strings.HasPrefix(line, prefix+" ") {
				return
			}
		}
	}
	expect("220")
	for _, cmd := range []struct{ send, want string }{
		{"EHLO slow.example", "250"}, {"MAIL FROM:<dana@client.example>", "250"},
		{"RCPT TO:<s-abc@reply.agency.example>", "250"}, {"DATA", "354"},
	} {
		_, _ = io.WriteString(conn, cmd.send+"\r\n")
		expect(cmd.want)
	}
	// Dribble one byte every 50ms on the raw socket: each read is well inside the per-command
	// timeout, so only the absolute DATA deadline (300ms) can stop it.
	start := time.Now()
	closed := make(chan time.Duration, 1)
	go func() {
		_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
		_, _ = io.Copy(io.Discard, r) // returns when the server closes
		closed <- time.Since(start)
	}()
	stop := time.After(4 * time.Second)
dribble:
	for {
		select {
		case <-closed:
			break dribble
		case <-stop:
			t.Fatal("dribbling client was never cut off")
		default:
			_, _ = conn.Write([]byte("x"))
			time.Sleep(50 * time.Millisecond)
		}
	}
	if took := time.Since(start); took > 1500*time.Millisecond {
		t.Fatalf("cut off late: %v", took)
	}
	if len(app.stored) != 0 {
		t.Fatal("stored a partial body")
	}
	// The network's only DATA slot is free again: a normal message from it goes through.
	time.Sleep(50 * time.Millisecond)
	if err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply); err != nil {
		t.Fatalf("slot not freed: %v", err)
	}
}

func TestPerNetworkDataSlots(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}, block: make(chan struct{})}
	lim := ratelimit.New(ratelimit.Limits{MaxDataPerNetwork: 1}, nil)
	addr := startCfg(t, app, func(*Config) {}, lim)
	first := make(chan error, 1)
	go func() { first <- send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply) }()
	time.Sleep(200 * time.Millisecond)
	err := send(t, addr, "dana@client.example", []string{"s-abc@reply.agency.example"}, reply)
	var se *smtp.SMTPError
	if !errors.As(err, &se) || se.Code != 452 {
		t.Fatalf("second body from the same network: %v", err)
	}
	close(app.block)
	if err := <-first; err != nil {
		t.Fatal(err)
	}
}

func TestBouncePostsDSNActionToAVERPAddress(t *testing.T) {
	verp := "bounces+0123456789abcdef0123456789abcdef-89abcdef01234567@reply.agency.example"
	app := &fakeApp{accept: map[string]bool{verp: true, "sam@reply.agency.example": true}}
	addr := start(t, app, 1<<20)
	dsn := "From: MAILER-DAEMON@mx.client.example\r\nSubject: Undeliverable\r\n" +
		"Content-Type: multipart/report; report-type=delivery-status; boundary=\"r\"\r\n\r\n" +
		"--r\r\nContent-Type: message/delivery-status\r\n\r\nReporting-MTA: dns; mx\r\n\r\n" +
		"Final-Recipient: rfc822; dana@client.example\r\nAction: failed\r\nStatus: 5.1.1\r\n" +
		"--r\r\nContent-Type: text/rfc822-headers\r\n\r\nMessage-ID: <out-7@reply.agency.example>\r\n\r\n--r--\r\n"
	// A '+' local (VERP) passes address checks and is looked up lowercased.
	if err := send(t, addr, "", []string{strings.ToUpper(verp[:8]) + verp[8:]}, dsn); err != nil {
		t.Fatal(err)
	}
	if len(app.stored) != 1 || !app.stored[0].Bounce || app.stored[0].DSNAction == nil || *app.stored[0].DSNAction != "failed" ||
		app.stored[0].Recipients[0] != verp {
		t.Fatalf("%+v", app.stored)
	}
	// A plain reply carries none.
	if err := send(t, addr, "dana@client.example", []string{"sam@reply.agency.example"}, reply); err != nil {
		t.Fatal(err)
	}
	if app.stored[1].DSNAction != nil {
		t.Fatal("dsnAction on a plain reply")
	}
}
