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

func TestOverTheCeilingValidAndInvalidRecipientsLookTheSame(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	lim := ratelimit.New(ratelimit.Limits{FailedRcptsPerHour: 2}, nil)
	addr := startCfg(t, app, func(*Config) {}, lim)
	for i := 0; i < 2; i++ {
		if err := send(t, addr, "h@bad.example", []string{fmt.Sprintf("guess%d@reply.agency.example", i)}, reply); code(err) != 550 {
			t.Fatalf("below the ceiling: %v", err)
		}
	}
	lookups := app.lookups
	answers := map[string]string{}
	for _, rcpt := range []string{"s-abc@reply.agency.example", "guess9@reply.agency.example", "x@reply.other.example"} {
		err := send(t, addr, "h@bad.example", []string{rcpt}, reply)
		var se *smtp.SMTPError
		if !errors.As(err, &se) || se.Code != 421 {
			t.Fatalf("%s: want 421, got %v", rcpt, err)
		}
		answers[rcpt] = fmt.Sprintf("%d %v %s", se.Code, se.EnhancedCode, se.Message)
	}
	if answers["s-abc@reply.agency.example"] != answers["guess9@reply.agency.example"] ||
		answers["guess9@reply.agency.example"] != answers["x@reply.other.example"] {
		t.Fatalf("answers differ: %v", answers)
	}
	if app.lookups != lookups {
		t.Fatal("the recipient was looked up over the ceiling (timing oracle)")
	}
	if len(app.stored) != 0 {
		t.Fatal("stored mail over the ceiling")
	}
}

// rcptAnswers runs one transaction and returns each RCPT's answer and the DATA result.
func rcptAnswers(t *testing.T, addr string, rcpts []string) ([]string, error) {
	t.Helper()
	c, err := smtp.Dial(addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if err := c.Hello("relay.provider.example"); err != nil {
		t.Fatal(err)
	}
	if err := c.Mail("relay@provider.example", nil); err != nil {
		t.Fatal(err)
	}
	var answers []string
	for _, r := range rcpts {
		answers = append(answers, fmt.Sprint(c.Rcpt(r, nil)))
	}
	w, err := c.Data()
	if err != nil {
		return answers, err
	}
	_, _ = io.WriteString(w, reply)
	return answers, w.Close()
}

func TestGoodRelayOverTheCeilingAcceptsThenDecides(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	lim := ratelimit.New(ratelimit.Limits{FailedRcptsPerHour: 2}, nil)
	addr := startCfg(t, app, func(*Config) {}, lim)
	if err := send(t, addr, "relay@provider.example", []string{"s-abc@reply.agency.example"}, reply); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := send(t, addr, "relay@provider.example", []string{fmt.Sprintf("typo%d@reply.agency.example", i)}, reply); code(err) != 550 {
			t.Fatalf("typo %d below the ceiling: %v", i, err)
		}
	}
	lookups := app.lookups
	// Over the ceiling: valid, unknown and malformed recipients all get the same answer.
	answers, err := rcptAnswers(t, addr, []string{"s-abc@reply.agency.example", "typo9@reply.agency.example", "a%b@reply.agency.example"})
	if err != nil {
		t.Fatalf("DATA: %v", err)
	}
	for _, a := range answers {
		if a != "<nil>" {
			t.Fatalf("RCPT answers differ: %v", answers)
		}
	}
	if len(app.stored) != 2 || len(app.stored[1].Recipients) != 1 || app.stored[1].Recipients[0] != "s-abc@reply.agency.example" {
		t.Fatalf("delivered %+v", app.stored)
	}
	if app.lookups != lookups+1 {
		t.Fatalf("lookups at RCPT time: %d -> %d (want only the cached valid one after DATA, plus typo9)", lookups, app.lookups)
	}
	// Only unknown recipients: still 250 after DATA, nothing stored, no bounce.
	if _, err := rcptAnswers(t, addr, []string{"nobody1@reply.agency.example", "nobody2@reply.agency.example"}); err != nil {
		t.Fatalf("all-discarded DATA: %v", err)
	}
	if len(app.stored) != 2 {
		t.Fatal("stored a message with no valid recipient")
	}
}

// deferredSetup makes a relay with good standing that is over its failed-recipient ceiling.
func deferredSetup(t *testing.T, ratio float64) (*fakeApp, string) {
	t.Helper()
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	lim := ratelimit.New(ratelimit.Limits{FailedRcptsPerHour: 1, GoodMinValidRatio: ratio}, nil)
	addr := startCfg(t, app, func(*Config) {}, lim)
	if err := send(t, addr, "relay@provider.example", []string{"s-abc@reply.agency.example"}, reply); err != nil {
		t.Fatal(err)
	}
	_ = send(t, addr, "relay@provider.example", []string{"typo@reply.agency.example"}, reply)
	return app, addr
}

func TestDeferredMalformedBodyGetsTheSameReplyForValidAndUnknown(t *testing.T) {
	_, addr := deferredSetup(t, 0.01)
	twoFroms := "From: a@provider.example\r\nFrom: b@provider.example\r\nSubject: x\r\n\r\nbody\r\n"
	var replies []string
	for _, rcpt := range []string{"s-abc@reply.agency.example", "nobody@reply.agency.example"} {
		err := send(t, addr, "relay@provider.example", []string{rcpt}, twoFroms)
		replies = append(replies, fmt.Sprint(err))
	}
	if replies[0] != replies[1] || !strings.Contains(replies[0], "550") {
		t.Fatalf("replies differ or are not the malformed refusal: %q", replies)
	}
}

func TestLostStandingIsReevaluatedPerTransaction(t *testing.T) {
	app, addr := deferredSetup(t, 0.5) // 1 valid, 1 invalid so far: exactly 50%
	c, err := smtp.Dial(addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	_ = c.Hello("relay.provider.example")
	// Transaction 1 (deferred): junk only; still 250, but the discards drop the ratio below 50%.
	_ = c.Mail("relay@provider.example", nil)
	if err := c.Rcpt("junk@reply.agency.example", nil); err != nil {
		t.Fatalf("deferred RCPT: %v", err)
	}
	w, _ := c.Data()
	_, _ = io.WriteString(w, reply)
	if err := w.Close(); err != nil {
		t.Fatalf("deferred DATA: %v", err)
	}
	// Transaction 2 on the same connection: standing is gone, the session is ended with 421.
	if err := c.Mail("relay@provider.example", nil); code(err) != 421 {
		t.Fatalf("want 421 after losing standing, got %v", err)
	}
	if len(app.stored) != 1 {
		t.Fatalf("stored %d", len(app.stored))
	}
}

func TestUnknownNetworkOverTheCeilingGets421(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	lim := ratelimit.New(ratelimit.Limits{FailedRcptsPerHour: 1}, nil)
	addr := startCfg(t, app, func(*Config) {}, lim)
	_ = send(t, addr, "h@bad.example", []string{"guess@reply.agency.example"}, reply)
	if err := send(t, addr, "h@bad.example", []string{"s-abc@reply.agency.example"}, reply); code(err) != 421 {
		t.Fatalf("want 421, got %v", err)
	}
}

func TestDiscardsDropGoodStanding(t *testing.T) {
	app := &fakeApp{accept: map[string]bool{"s-abc@reply.agency.example": true}}
	lim := ratelimit.New(ratelimit.Limits{FailedRcptsPerHour: 1, GoodMinValidRatio: 0.5}, nil)
	addr := startCfg(t, app, func(*Config) {}, lim)
	if err := send(t, addr, "relay@provider.example", []string{"s-abc@reply.agency.example"}, reply); err != nil {
		t.Fatal(err)
	}
	_ = send(t, addr, "relay@provider.example", []string{"typo@reply.agency.example"}, reply) // 1 valid, 1 invalid: 50%
	if _, err := rcptAnswers(t, addr, []string{"junk1@reply.agency.example", "junk2@reply.agency.example"}); err != nil {
		t.Fatalf("deferred junk: %v", err)
	}
	// 1 of 4 valid is below 50%: the network is now treated like any other over the ceiling.
	if err := send(t, addr, "relay@provider.example", []string{"s-abc@reply.agency.example"}, reply); code(err) != 421 {
		t.Fatalf("want 421 after losing standing, got %v", err)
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
