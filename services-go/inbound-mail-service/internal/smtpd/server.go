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
	// MaxConcurrentData messages are read at once; more get 452 4.3.1 at DATA (default 32).
	MaxConcurrentData int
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
	s := smtp.NewServer(&backend{cfg: cfg, deps: deps, data: make(chan struct{}, cfg.MaxConcurrentData)})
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
	cfg  Config
	deps Deps
	data chan struct{} // DATA semaphore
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
	s.rcpts = nil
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

// refused counts a refused recipient for the session and the network, and hangs up at a limit.
func (s *session) refused(err error) error {
	s.failed++
	overNet := s.b.deps.Limiter != nil && s.b.deps.Limiter.FailedRcpt(s.ip)
	if s.failed >= s.b.cfg.MaxFailedRcpt || overNet {
		s.b.deps.Log.Info("rcpt_harvest_disconnect", "network", ratelimit.Key(s.ip), "failed", s.failed, "network_limit", overNet)
		return s.hangUp()
	}
	return err
}

func (s *session) Rcpt(to string, _ *smtp.RcptOptions) error {
	if s.b.deps.Limiter != nil && s.b.deps.Limiter.FailedRcptsBlocked(s.ip) {
		return s.hangUp()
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
	for _, r := range s.rcpts {
		if r == addr {
			return nil
		}
	}
	s.rcpts = append(s.rcpts, addr)
	return nil
}

func (s *session) Data(r io.Reader) error {
	if len(s.rcpts) == 0 {
		return errNoRcpt
	}
	select {
	case s.b.data <- struct{}{}:
		defer func() { <-s.b.data }()
	default:
		// go-smtp discards the unread message; the sender retries later.
		return errDataBusy
	}
	raw, err := io.ReadAll(io.LimitReader(r, s.b.cfg.MaxBytes+1))
	if err != nil {
		if errors.Is(err, smtp.ErrDataTooLarge) {
			return errTooBig
		}
		return errTempStore
	}
	if int64(len(raw)) > s.b.cfg.MaxBytes {
		_, _ = io.Copy(io.Discard, r)
		return errTooBig
	}
	msg, err := mailparse.Parse(raw, mailparse.DefaultLimits)
	if err != nil {
		return errMalformed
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
		s.b.deps.Log.Info("mail_stored", "id", stored.ID, "route", stored.Route, "duplicate", stored.Duplicate,
			"rcpts", len(s.rcpts), "bytes", len(raw), "spf", auth.SPF, "dkim", auth.DKIM, "dmarc", auth.DMARC,
			"auto", payload.AutoSubmitted, "bounce", payload.Bounce)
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

func (s *session) Reset() {
	s.from = ""
	s.rcpts = nil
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
