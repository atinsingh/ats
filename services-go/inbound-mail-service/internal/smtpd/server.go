// Package smtpd is the inbound SMTP receiver for reply.<agency-domain> (the MX target).
//
// It is a final-destination server only: it never relays, offers no AUTH, and accepts a
// recipient only when application-service says it belongs to a verified reply subdomain. A
// message is handed to application-service before the 250 reply, so a refusal is said in the
// SMTP session and this service never sends a bounce of its own (no backscatter).
package smtpd

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/mail"
	"sort"
	"strings"
	"sync/atomic"
	"time"

	"github.com/emersion/go-smtp"

	"github.com/jobocate/inbound-mail-service/internal/appclient"
	"github.com/jobocate/inbound-mail-service/internal/mailauth"
	"github.com/jobocate/inbound-mail-service/internal/mailparse"
	"github.com/jobocate/inbound-mail-service/internal/ratelimit"
)

// Recipients answers whether an address is accepted (cached in production).
type Recipients interface {
	Accepts(ctx context.Context, address string) (bool, error)
}

// Deliverer stores one parsed message in application-service.
type Deliverer interface {
	Deliver(ctx context.Context, m appclient.InboundMail) (appclient.Stored, error)
}

// Config for one server.
type Config struct {
	Addr          string
	Hostname      string
	MaxBytes      int64
	MaxRecipients int
	TLS           *tls.Config // nil: no STARTTLS
	Timeout       time.Duration
	// MaxFailedRcpt refused recipients end a session with 421 (default 5).
	MaxFailedRcpt int
	// MaxConcurrentData messages are parsed, checked and delivered at once (default 32). The body
	// is read before a slot is taken, so a slow client never holds one.
	MaxConcurrentData int
	// DataDeadline is the absolute time allowed to receive one whole body, BDAT chunks included
	// (default 2m). On expiry the connection is closed.
	DataDeadline time.Duration
	// DataByteBudget caps bytes of message bodies held in memory across all sessions (default
	// 256 MB). A body that would exceed it gets 452 4.3.1.
	DataByteBudget int64
	// DataSlotWait is how long a received body waits for a processing slot before 452 (default 30s).
	DataSlotWait time.Duration
}

// Deps are the collaborators.
type Deps struct {
	Recipients Recipients
	Deliverer  Deliverer
	Resolver   mailauth.Resolver
	Log        *slog.Logger
	// Limiter counts messages per sending network at MAIL FROM (nil: no message limit). The
	// connection limits are applied by ratelimit.Listener in front of the server.
	Limiter *ratelimit.Limiter
	Now     func() time.Time
}

// New builds the go-smtp server.
func New(cfg Config, deps Deps) *smtp.Server {
	if deps.Now == nil {
		deps.Now = time.Now
	}
	if cfg.Timeout == 0 {
		cfg.Timeout = 60 * time.Second
	}
	if cfg.MaxFailedRcpt <= 0 {
		cfg.MaxFailedRcpt = 5
	}
	if cfg.MaxConcurrentData <= 0 {
		cfg.MaxConcurrentData = 32
	}
	if cfg.DataDeadline <= 0 {
		cfg.DataDeadline = 2 * time.Minute
	}
	if cfg.DataByteBudget <= 0 {
		cfg.DataByteBudget = 256 << 20
	}
	if cfg.DataSlotWait <= 0 {
		cfg.DataSlotWait = 30 * time.Second
	}
	s := smtp.NewServer(&backend{cfg: cfg, deps: deps, data: make(chan struct{}, cfg.MaxConcurrentData),
		budget: &byteBudget{max: cfg.DataByteBudget}})
	s.Addr = cfg.Addr
	s.Domain = cfg.Hostname
	s.MaxMessageBytes = cfg.MaxBytes
	s.MaxRecipients = cfg.MaxRecipients
	s.MaxLineLength = 4096
	s.ReadTimeout = cfg.Timeout
	s.WriteTimeout = cfg.Timeout
	s.TLSConfig = cfg.TLS
	s.AllowInsecureAuth = false
	return s
}

type backend struct {
	cfg    Config
	deps   Deps
	data   chan struct{} // parse/auth/deliver semaphore
	budget *byteBudget   // bytes of bodies held in memory
}

func (b *backend) NewSession(c *smtp.Conn) (smtp.Session, error) {
	var ip net.IP
	if addr, ok := c.Conn().RemoteAddr().(*net.TCPAddr); ok {
		ip = addr.IP
	}
	return &session{b: b, conn: c, ip: ip}, nil
}

type session struct {
	b      *backend
	conn   *smtp.Conn
	ip     net.IP
	from   string
	rcpts  []string
	failed int
	hasMsg bool
	// deferred: accept-then-decide for this session (a good-standing network over its
	// failed-recipient ceiling). pending holds recipients not yet looked up; malformed counts
	// ones that did not parse, discarded after DATA like unknown ones.
	deferred  bool
	pending   []string
	malformed int
	// lost: the network lost good standing in this session; the next MAIL FROM gets 421.
	lost bool
}

var (
	errNoSuchUser  = &smtp.SMTPError{Code: 550, EnhancedCode: smtp.EnhancedCode{5, 1, 1}, Message: "No such recipient here"}
	errBadAddress  = &smtp.SMTPError{Code: 501, EnhancedCode: smtp.EnhancedCode{5, 1, 3}, Message: "Bad recipient address"}
	errTempLookup  = &smtp.SMTPError{Code: 451, EnhancedCode: smtp.EnhancedCode{4, 4, 3}, Message: "Temporary lookup failure, try again later"}
	errTempStore   = &smtp.SMTPError{Code: 451, EnhancedCode: smtp.EnhancedCode{4, 3, 0}, Message: "Temporary failure, try again later"}
	errRejected    = &smtp.SMTPError{Code: 550, EnhancedCode: smtp.EnhancedCode{5, 7, 1}, Message: "Message refused"}
	errMalformed   = &smtp.SMTPError{Code: 550, EnhancedCode: smtp.EnhancedCode{5, 6, 0}, Message: "Malformed message"}
	errTooBig      = &smtp.SMTPError{Code: 552, EnhancedCode: smtp.EnhancedCode{5, 3, 4}, Message: "Message too big"}
	errOtherDomain = &smtp.SMTPError{Code: 452, EnhancedCode: smtp.EnhancedCode{4, 5, 3}, Message: "Too many recipient domains, send separately"}
	errMsgRate     = &smtp.SMTPError{Code: 451, EnhancedCode: smtp.EnhancedCode{4, 7, 1}, Message: "Too many messages from your network, try again later"}
	errHungUp      = &smtp.SMTPError{Code: 421, EnhancedCode: smtp.EnhancedCode{4, 7, 0}, Message: "Too many invalid recipients, closing connection"}
	errDataBusy    = &smtp.SMTPError{Code: 452, EnhancedCode: smtp.EnhancedCode{4, 3, 1}, Message: "Too busy to accept a message now, try again later"}
	errNoRcpt      = &smtp.SMTPError{Code: 554, EnhancedCode: smtp.EnhancedCode{5, 5, 1}, Message: "No valid recipients"}
)

func (s *session) Mail(from string, _ *smtp.MailOptions) error {
	if s.lost {
		return s.hangUp()
	}
	if s.b.deps.Limiter != nil && !s.b.deps.Limiter.AllowMessage(s.ip) {
		s.b.deps.Log.Info("message_rate_limited", "network", ratelimit.Key(s.ip))
		return errMsgRate
	}
	if from != "" {
		if _, err := mail.ParseAddress("<" + from + ">"); err != nil || len(from) > 254 {
			return &smtp.SMTPError{Code: 501, EnhancedCode: smtp.EnhancedCode{5, 1, 7}, Message: "Bad sender address"}
		}
	}
	s.from = from
	s.rcpts, s.pending, s.malformed, s.deferred = nil, nil, 0, false
	return nil
}

// normalize lowercases and checks one plain address (no source routes, no quoted local parts).
func normalize(addr string) (string, bool) {
	a := strings.ToLower(strings.TrimSpace(addr))
	if len(a) > 254 || strings.Count(a, "@") != 1 || strings.ContainsAny(a, " \t\r\n\"<>,;:\\()[]%!") {
		return "", false
	}
	local, domain, _ := strings.Cut(a, "@")
	if local == "" || len(local) > 64 || domain == "" || !strings.Contains(domain, ".") || strings.HasPrefix(domain, ".") || strings.HasSuffix(domain, ".") {
		return "", false
	}
	return a, true
}

// hangUp sends 421 and closes the connection: the address harvester gets no more answers.
func (s *session) hangUp() error {
	raw := s.conn.Conn()
	_ = raw.SetWriteDeadline(time.Now().Add(2 * time.Second))
	_, _ = io.WriteString(raw, "421 4.7.0 Too many invalid recipients, closing connection\r\n")
	_ = raw.Close()
	return errHungUp
}

// refused counts a recipient the lookup did not confirm (or that did not parse) for the session
// and the network. The session is hung up at MaxFailedRcpt.
func (s *session) refused(err error) error {
	s.failed++
	if s.b.deps.Limiter != nil {
		s.b.deps.Limiter.FailedRcpt(s.ip, 1)
	}
	if s.failed >= s.b.cfg.MaxFailedRcpt {
		s.b.deps.Log.Info("rcpt_harvest_disconnect", "network", ratelimit.Key(s.ip), "failed", s.failed)
		return s.hangUp()
	}
	return err
}

func (s *session) Rcpt(to string, _ *smtp.RcptOptions) error {
	// Before anything else, so the answer cannot depend on whether the address exists. Over the
	// failed-recipient ceiling a network without good standing gets the same 421 for every
	// recipient; one with good standing gets the same 250 for every recipient (accept-then-decide).
	if s.b.deps.Limiter != nil && !s.deferred {
		switch s.b.deps.Limiter.RcptVerdict(s.ip) {
		case ratelimit.Blocked:
			s.b.deps.Log.Info("rcpt_ceiling_disconnect", "network", ratelimit.Key(s.ip))
			return s.hangUp()
		case ratelimit.Deferred:
			s.deferred = true
			s.b.deps.Log.Info("rcpt_accept_then_decide", "network", ratelimit.Key(s.ip))
		}
	}
	if s.deferred {
		return s.deferRcpt(to)
	}
	addr, ok := normalize(to)
	if !ok {
		return s.refused(errBadAddress)
	}
	// One recipient domain (so one agency) per transaction: the sender retries the others
	// separately, and a payload can never carry two tenants' recipients.
	if len(s.rcpts) > 0 && domainOf(s.rcpts[0]) != domainOf(addr) {
		return errOtherDomain
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	accept, err := s.b.deps.Recipients.Accepts(ctx, addr)
	if err != nil {
		// Fail closed: the sender keeps the mail and retries; we never guess.
		s.b.deps.Log.Warn("rcpt_lookup_failed", "rcpt", Mask(addr), "error", err)
		return errTempLookup
	}
	if !accept {
		// Covers relay attempts too: any domain that is not a verified reply subdomain is unknown.
		s.b.deps.Log.Info("rcpt_rejected", "rcpt", Mask(addr), "remote_ip", s.ip.String())
		return s.refused(errNoSuchUser)
	}
	if s.b.deps.Limiter != nil {
		s.b.deps.Limiter.ConfirmDomain(domainOf(addr))
	}
	for _, r := range s.rcpts {
		if r == addr {
			return nil
		}
	}
	s.rcpts = append(s.rcpts, addr)
	return nil
}

// deferRcpt accepts a recipient without looking it up. Every recipient gets the same 250 (only
// the one-domain-per-transaction rule, which says nothing about whether an address exists, can
// answer differently).
func (s *session) deferRcpt(to string) error {
	addr, ok := normalize(to)
	if !ok {
		s.malformed++
		return nil
	}
	first := ""
	if len(s.pending) > 0 {
		first = s.pending[0]
	} else if len(s.rcpts) > 0 {
		first = s.rcpts[0]
	}
	if first != "" && domainOf(first) != domainOf(addr) {
		return errOtherDomain
	}
	for _, p := range s.pending {
		if p == addr {
			return nil
		}
	}
	s.pending = append(s.pending, addr)
	return nil
}

// transactionDomain is the one recipient domain of this transaction.
func (s *session) transactionDomain() string {
	if len(s.rcpts) > 0 {
		return domainOf(s.rcpts[0])
	}
	if len(s.pending) > 0 {
		return domainOf(s.pending[0])
	}
	return ""
}

// decide looks up the deferred recipients after DATA. Unknown and malformed ones are discarded
// silently and counted against the network. It returns false when nothing is left to deliver.
func (s *session) decide() (bool, error) {
	discarded := s.malformed
	for _, addr := range s.pending {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		ok, err := s.b.deps.Recipients.Accepts(ctx, addr)
		cancel()
		if err != nil {
			s.b.deps.Log.Warn("rcpt_lookup_failed", "rcpt", Mask(addr), "error", err)
			return false, errTempLookup
		}
		if !ok {
			discarded++
			continue
		}
		s.rcpts = append(s.rcpts, addr)
		if s.b.deps.Limiter != nil {
			s.b.deps.Limiter.ConfirmDomain(domainOf(addr))
		}
	}
	s.pending, s.malformed = nil, 0
	if discarded > 0 && s.b.deps.Limiter != nil {
		s.b.deps.Limiter.FailedRcpt(s.ip, discarded)
	}
	if discarded > 0 {
		s.b.deps.Log.Info("rcpt_discarded_after_data", "network", ratelimit.Key(s.ip), "discarded", discarded, "kept", len(s.rcpts))
	}
	return len(s.rcpts) > 0, nil
}

func (s *session) Data(r io.Reader) error {
	if len(s.rcpts) == 0 && len(s.pending) == 0 && s.malformed == 0 {
		return errNoRcpt
	}
	// One network may have only a few bodies in flight (on any of its levels).
	if s.b.deps.Limiter != nil {
		release, ok := s.b.deps.Limiter.AcquireData(s.ip)
		if !ok {
			s.b.deps.Log.Info("data_network_busy", "network", ratelimit.Key(s.ip))
			return errDataBusy // go-smtp discards the unread body
		}
		defer release()
	}
	raw, err := s.readBody(r)
	if err != nil {
		return err
	}
	defer s.b.budget.release(int64(len(raw)))
	if s.b.deps.Limiter != nil {
		defer s.b.deps.Limiter.ReleaseBytes(s.ip, int64(len(raw)))
	}
	// Only parsing, the auth checks and the hand-off use a shared slot; the body is already here.
	wait := time.NewTimer(s.b.cfg.DataSlotWait)
	defer wait.Stop()
	select {
	case s.b.data <- struct{}{}:
		defer func() { <-s.b.data }()
	case <-wait.C:
		return errDataBusy
	}
	// Everything that can refuse the message is decided before the recipients are: in a deferred
	// session the reply must not depend on which of them exist.
	msg, err := mailparse.Parse(raw, mailparse.DefaultLimits)
	if err != nil {
		return errMalformed
	}
	if s.b.deps.Limiter != nil && !s.b.deps.Limiter.AllowDomainMessage(s.ip, s.transactionDomain()) {
		return errMsgRate
	}
	if s.deferred {
		keep, err := s.decide()
		if err != nil {
			return err
		}
		if s.b.deps.Limiter != nil && !s.b.deps.Limiter.Good(s.ip) {
			s.lost = true // this message still gets 250; the session ends at the next MAIL FROM
			s.b.deps.Log.Info("good_standing_lost", "network", ratelimit.Key(s.ip))
		}
		if !keep {
			return nil // nothing valid: still 250, no bounce, no 5xx after DATA
		}
	}
	auth := mailauth.Check(context.Background(), s.b.deps.Resolver, mailauth.Input{
		Raw: raw, RemoteIP: s.ip, Helo: s.conn.Hostname(), EnvelopeFrom: s.from,
		FromDomain: msg.FromDomain, FromInvalid: msg.FromInvalid,
	})
	payload := buildPayload(msg, auth, s.from, orderRecipients(s.rcpts), s.ip, s.conn.Hostname(), s.b.deps.Now())

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	stored, err := s.b.deps.Deliverer.Deliver(ctx, payload)
	switch {
	case err == nil:
		if s.b.deps.Limiter != nil {
			s.b.deps.Limiter.Delivered(s.ip, s.rcpts) // earns or keeps good standing
		}
		s.b.deps.Log.Info("mail_stored", "id", stored.ID, "route", stored.Route, "duplicate", stored.Duplicate,
			"rcpts", len(s.rcpts), "bytes", len(raw), "spf", auth.SPF, "dkim", auth.DKIM, "dmarc", auth.DMARC,
			"auto", payload.AutoSubmitted, "bounce", payload.Bounce)
		return nil
	case s.deferred && (errors.Is(err, appclient.ErrUnknownRecipient) || errors.Is(err, appclient.ErrRejected)):
		// A permanent refusal after decide() would tell the sender a recipient was valid: discard
		// silently with 250 instead.
		if s.b.deps.Limiter != nil {
			s.b.deps.Limiter.FailedRcpt(s.ip, len(s.rcpts))
		}
		s.b.deps.Log.Info("deferred_refusal_discarded", "network", ratelimit.Key(s.ip), "error", err)
		return nil
	case errors.Is(err, appclient.ErrUnknownRecipient):
		return errNoSuchUser
	case errors.Is(err, appclient.ErrRejected):
		return errRejected
	default:
		s.b.deps.Log.Warn("mail_store_failed", "error", err, "rcpts", len(s.rcpts))
		return errTempStore
	}
}

// readBody reads the whole body under an absolute deadline and the shared byte budget. The
// deadline is a timer that closes the connection, so it also covers BDAT, whose chunks arrive
// as separate commands that reset the per-command read timeout.
func (s *session) readBody(r io.Reader) ([]byte, error) {
	var expired atomic.Bool
	timer := time.AfterFunc(s.b.cfg.DataDeadline, func() {
		expired.Store(true)
		_ = s.conn.Conn().Close()
	})
	defer timer.Stop()

	buf := make([]byte, 0, 64<<10)
	held := int64(0)
	chunk := make([]byte, 32<<10)
	for {
		n, err := r.Read(chunk)
		if n > 0 {
			if int64(len(buf)+n) > s.b.cfg.MaxBytes {
				s.b.budget.release(held)
				s.releaseNetBytes(held)
				_, _ = io.Copy(io.Discard, r)
				return nil, errTooBig
			}
			if !s.b.budget.take(int64(n)) {
				s.b.budget.release(held)
				s.releaseNetBytes(held)
				s.b.deps.Log.Warn("data_byte_budget_full")
				return nil, errDataBusy
			}
			if s.b.deps.Limiter != nil && !s.b.deps.Limiter.TakeBytes(s.ip, int64(n)) {
				s.b.budget.release(held + int64(n))
				s.releaseNetBytes(held)
				s.b.deps.Log.Info("data_network_bytes_full", "network", ratelimit.Key(s.ip))
				return nil, errDataBusy
			}
			held += int64(n)
			buf = append(buf, chunk[:n]...)
		}
		if err == io.EOF {
			return buf, nil
		}
		if err != nil {
			s.b.budget.release(held)
			s.releaseNetBytes(held)
			if expired.Load() {
				s.b.deps.Log.Info("data_deadline_closed", "network", ratelimit.Key(s.ip))
				return nil, errTempStore
			}
			if errors.Is(err, smtp.ErrDataTooLarge) {
				return nil, errTooBig
			}
			return nil, errTempStore
		}
	}
}

func (s *session) releaseNetBytes(n int64) {
	if s.b.deps.Limiter != nil {
		s.b.deps.Limiter.ReleaseBytes(s.ip, n)
	}
}

// byteBudget is a shared allowance of body bytes held in memory.
type byteBudget struct {
	max  int64
	used atomic.Int64
}

func (b *byteBudget) take(n int64) bool {
	for {
		cur := b.used.Load()
		if cur+n > b.max {
			return false
		}
		if b.used.CompareAndSwap(cur, cur+n) {
			return true
		}
	}
}

func (b *byteBudget) release(n int64) { b.used.Add(-n) }

func (s *session) Reset() {
	s.from = ""
	s.rcpts, s.pending, s.malformed, s.deferred = nil, nil, 0, false
}

func (s *session) Logout() error { return nil }

// orderRecipients puts thread addresses (s-<token>@) first: application-service routes by the first
// recipient it recognises, and a thread token is the exact match.
func orderRecipients(rcpts []string) []string {
	out := append([]string(nil), rcpts...)
	sort.SliceStable(out, func(i, j int) bool {
		return strings.HasPrefix(out[i], "s-") && !strings.HasPrefix(out[j], "s-")
	})
	return out
}

func buildPayload(m *mailparse.Message, auth mailauth.Results, envFrom string, rcpts []string, ip net.IP, helo string, now time.Time) appclient.InboundMail {
	p := appclient.InboundMail{
		RawSHA256:     m.RawSHA256,
		MessageID:     opt(m.MessageID),
		EnvelopeFrom:  opt(strings.ToLower(envFrom)),
		Recipients:    rcpts,
		FromAddress:   opt(m.FromAddress),
		FromName:      opt(m.FromName),
		To:            nonNil(m.To),
		Cc:            nonNil(m.Cc),
		Subject:       opt(m.Subject),
		InReplyTo:     opt(m.InReplyTo),
		References:    nonNil(m.References),
		ReceivedAt:    now.UTC().Format(time.RFC3339),
		TextBody:      opt(m.TextBody),
		Attachments:   []appclient.Attachment{},
		AutoSubmitted: m.AutoSubmitted,
		Bounce:        m.Report || mailparse.IsBounceSender(envFrom, m.FromAddress),
		Auth: appclient.Auth{SPF: auth.SPF, DKIM: auth.DKIM, DKIMDomain: opt(auth.DKIMDomain), DMARC: auth.DMARC,
			SPFDomain: opt(auth.SPFDomain), Aligned: auth.Aligned},
		Helo: opt(helo),
	}
	if m.Date != nil {
		d := m.Date.Format(time.RFC3339)
		p.Date = &d
	}
	if ip != nil {
		s := ip.String()
		p.RemoteIP = &s
	}
	for _, a := range m.Attachments {
		p.Attachments = append(p.Attachments, appclient.Attachment(a))
	}
	return p
}

func opt(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func domainOf(addr string) string {
	return addr[strings.LastIndexByte(addr, '@')+1:]
}

// Mask keeps the first character and the domain: "dana@client.example" -> "d***@client.example".
func Mask(addr string) string {
	at := strings.LastIndexByte(addr, '@')
	if at < 1 {
		return "***"
	}
	return addr[:1] + "***" + addr[at:]
}
