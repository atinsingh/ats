// Package mailparse turns one received message into the fields application-service needs.
//
// It reads text only. Attachments are measured and named, never stored, never decompressed and
// never opened. Links in the body are left as text: nothing here fetches anything.
package mailparse

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/emersion/go-message"
	_ "github.com/emersion/go-message/charset" // non-UTF-8 text parts
	"github.com/emersion/go-message/mail"

	"github.com/jobocate/inbound-mail-service/internal/domain"
)

// Limits bound the work one message can cause.
type Limits struct {
	MaxParts     int   // MIME parts walked, across all levels
	MaxDepth     int   // multipart nesting
	MaxTextChars int   // characters kept of the body text
	MaxPartBytes int64 // decoded bytes read from any one text part
	MaxHeaderLen int   // header bytes per entity
}

// DefaultLimits are used by the server.
var DefaultLimits = Limits{MaxParts: 100, MaxDepth: 10, MaxTextChars: 200_000, MaxPartBytes: 2 << 20, MaxHeaderLen: 64 << 10}

// Attachment is metadata only.
type Attachment struct {
	Filename    string `json:"filename"`
	ContentType string `json:"contentType"`
	Size        int64  `json:"size"`
}

// Message is what was read from one message.
type Message struct {
	RawSHA256     string
	MessageID     string // with angle brackets, or ""
	FromAddress   string
	FromName      string
	FromDomain    string // IDNA-normalised domain after the last '@', "" when invalid
	FromInvalid   bool   // quoted or multi-'@' local part, or a domain that is not a hostname
	To            []string
	Cc            []string
	Subject       string
	InReplyTo     string
	References    []string
	Date          *time.Time
	TextBody      string
	Attachments   []Attachment
	AutoSubmitted bool
	Report        bool // multipart/report (delivery or disposition notification)
	Truncated     bool // parts or text were cut at a limit
}

// ErrMalformed means the top-level header could not be read at all.
var ErrMalformed = errors.New("mailparse: malformed message")

// Parse reads raw RFC 5322 bytes.
func Parse(raw []byte, lim Limits) (*Message, error) {
	sum := sha256.Sum256(raw)
	out := &Message{RawSHA256: hex.EncodeToString(sum[:])}
	ent, err := message.ReadWithOptions(bytes.NewReader(raw), &message.ReadOptions{MaxHeaderBytes: int64(lim.MaxHeaderLen)})
	if err != nil && !message.IsUnknownCharset(err) && !message.IsUnknownEncoding(err) {
		return nil, fmt.Errorf("%w: %v", ErrMalformed, err)
	}
	// RFC 5322 3.6 allows each of these once. Two From fields (or two addresses in one) let a
	// sender show one identity and authenticate another (RFC 7489 6.6.1), so such mail is refused.
	for _, k := range singleFields {
		if n := countFields(ent.Header, k); n > 1 {
			return nil, fmt.Errorf("%w: %d %s fields", ErrMalformed, n, k)
		}
	}
	if countFields(ent.Header, "From") != 1 {
		return nil, fmt.Errorf("%w: need exactly one From field", ErrMalformed)
	}
	h := mail.Header{Header: ent.Header}
	if id, err := h.MessageID(); err == nil && id != "" {
		out.MessageID = "<" + id + ">"
	}
	from, err := h.AddressList("From")
	if err != nil || len(from) != 1 {
		return nil, fmt.Errorf("%w: From must hold exactly one address", ErrMalformed)
	}
	out.FromAddress = strings.ToLower(from[0].Address)
	out.FromName = from[0].Name
	out.FromDomain, out.FromInvalid = FromDomain(out.FromAddress)
	if !out.FromInvalid {
		// Posted exactly as DMARC read it: the local part and the A-label domain.
		out.FromAddress = out.FromAddress[:strings.LastIndexByte(out.FromAddress, '@')+1] + out.FromDomain
	}
	out.To = addresses(h, "To")
	out.Cc = addresses(h, "Cc")
	if s, err := h.Subject(); err == nil {
		out.Subject = s
	}
	if ids, err := h.MsgIDList("In-Reply-To"); err == nil && len(ids) > 0 {
		out.InReplyTo = "<" + ids[0] + ">"
	}
	if ids, err := h.MsgIDList("References"); err == nil {
		for _, id := range ids {
			out.References = append(out.References, "<"+id+">")
		}
	}
	if d, err := h.Date(); err == nil && !d.IsZero() {
		u := d.UTC()
		out.Date = &u
	}
	out.AutoSubmitted = isAutomatic(ent.Header, out.Subject)

	w := &walker{lim: lim, out: out}
	w.walk(ent, 0)
	text := w.plain.String()
	if text == "" {
		text = w.html.String()
	}
	out.TextBody = capChars(strings.TrimSpace(text), lim.MaxTextChars, &out.Truncated)
	return out, nil
}

// singleFields may appear at most once (From is checked separately: exactly once).
var singleFields = []string{"Subject", "Date", "Message-Id", "In-Reply-To", "References", "To", "Cc"}

func countFields(h message.Header, key string) int {
	n := 0
	for f := h.FieldsByKey(key); f.Next(); {
		n++
	}
	return n
}

// FromDomain returns the header From domain used for DMARC. ok is false (invalid) for a local
// part that still holds '@' or quotes after parsing, or a domain that is not a valid hostname;
// DMARC must then fail rather than read as "no policy".
func FromDomain(addr string) (name string, invalid bool) {
	at := strings.LastIndexByte(addr, '@')
	if at < 1 || at == len(addr)-1 {
		return "", true
	}
	local := addr[:at]
	if strings.ContainsAny(local, "@\"") {
		return "", true
	}
	ascii, err := domain.ASCII(addr[at+1:])
	if err != nil || !strings.Contains(ascii, ".") {
		return "", true
	}
	return ascii, false
}

func addresses(h mail.Header, key string) []string {
	list, err := h.AddressList(key)
	if err != nil {
		return nil
	}
	out := make([]string, 0, len(list))
	for _, a := range list {
		out = append(out, strings.ToLower(a.Address))
	}
	return out
}

type walker struct {
	lim   Limits
	out   *Message
	parts int
	plain strings.Builder
	html  strings.Builder
}

func (w *walker) walk(e *message.Entity, depth int) {
	w.parts++
	if w.parts > w.lim.MaxParts || depth > w.lim.MaxDepth {
		w.out.Truncated = true
		return
	}
	ct, params, _ := e.Header.ContentType()
	ct = strings.ToLower(ct)
	if mr := e.MultipartReader(); mr != nil {
		if ct == "multipart/report" {
			w.out.Report = true
		}
		for {
			p, err := mr.NextPart()
			if err != nil {
				if !errors.Is(err, io.EOF) {
					w.out.Truncated = true
				}
				return
			}
			w.walk(p, depth+1)
			if w.parts > w.lim.MaxParts {
				w.out.Truncated = true
				return
			}
		}
	}
	disp, dparams, _ := e.Header.ContentDisposition()
	filename := dparams["filename"]
	if filename == "" {
		filename = params["name"]
	}
	attachment := strings.EqualFold(disp, "attachment") || (filename != "" && !strings.HasPrefix(ct, "text/"))
	switch {
	case !attachment && (ct == "text/plain" || ct == ""):
		w.appendText(&w.plain, e.Body, false)
	case !attachment && ct == "text/html":
		w.appendText(&w.html, e.Body, true)
	case ct == "message/delivery-status" || ct == "message/disposition-notification":
		w.out.Report = true
		_, _ = io.Copy(io.Discard, io.LimitReader(e.Body, w.lim.MaxPartBytes))
	default:
		// Counted, never kept. A compressed file stays compressed: this reads its encoded form.
		n, _ := io.Copy(io.Discard, e.Body)
		w.out.Attachments = append(w.out.Attachments, Attachment{Filename: cleanName(filename), ContentType: ct, Size: n})
	}
}

func (w *walker) appendText(b *strings.Builder, body io.Reader, isHTML bool) {
	if b.Len() >= w.lim.MaxTextChars {
		w.out.Truncated = true
		_, _ = io.Copy(io.Discard, body)
		return
	}
	data, _ := io.ReadAll(io.LimitReader(body, w.lim.MaxPartBytes+1))
	if int64(len(data)) > w.lim.MaxPartBytes {
		data = data[:w.lim.MaxPartBytes]
		w.out.Truncated = true
		_, _ = io.Copy(io.Discard, body)
	}
	s := strings.ToValidUTF8(string(data), "\uFFFD")
	if isHTML {
		s = HTMLToText(s)
	}
	if b.Len() > 0 {
		b.WriteString("\n\n")
	}
	b.WriteString(s)
}

func cleanName(name string) string {
	if dec, err := new(mime.WordDecoder).DecodeHeader(name); err == nil {
		name = dec
	}
	name = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f || r == '/' || r == '\\' {
			return -1
		}
		return r
	}, name)
	var t bool
	return capChars(name, 255, &t)
}

func capChars(s string, max int, truncated *bool) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	*truncated = true
	r := []rune(s)
	return string(r[:max])
}

// isAutomatic is true for out-of-office replies, auto-responders and bulk mail. Such mail is kept
// for the recruiter but never classified as a client's decision.
func isAutomatic(h message.Header, subject string) bool {
	if v := strings.ToLower(strings.TrimSpace(h.Get("Auto-Submitted"))); v != "" && v != "no" {
		return true
	}
	switch strings.ToLower(strings.TrimSpace(h.Get("Precedence"))) {
	case "bulk", "junk", "list", "auto_reply":
		return true
	}
	for _, k := range []string{"X-Autoreply", "X-Autorespond", "X-Auto-Response-Suppress", "X-Autogenerated"} {
		if h.Has(k) {
			return true
		}
	}
	s := strings.ToLower(strings.TrimSpace(subject))
	for _, p := range []string{"automatic reply:", "auto reply:", "autoreply:", "out of office", "out of the office"} {
		if strings.HasPrefix(s, p) {
			return true
		}
	}
	return false
}

// IsBounceSender is true for a null reverse path or a mailer-daemon/postmaster From.
func IsBounceSender(envelopeFrom, fromAddress string) bool {
	if strings.TrimSpace(envelopeFrom) == "" {
		return true
	}
	for _, a := range []string{envelopeFrom, fromAddress} {
		local, _, _ := strings.Cut(strings.ToLower(a), "@")
		if local == "mailer-daemon" || local == "postmaster" {
			return true
		}
	}
	return false
}
