// Package appclient talks to application-service's internal inbound-mail API with the internal
// token. application-service decides the tenant from the recipient domain and token rows.
package appclient

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// ErrUnknownRecipient is application-service's 404: not a live address of a verified domain.
var ErrUnknownRecipient = errors.New("unknown recipient")

// ErrRejected is a 4xx other than 404: the message itself was refused.
var ErrRejected = errors.New("message rejected")

// Client is safe for concurrent use.
type Client struct {
	BaseURL string
	Token   string
	HTTP    *http.Client
}

func New(baseURL, token string) *Client {
	return &Client{BaseURL: strings.TrimRight(baseURL, "/"), Token: token, HTTP: &http.Client{Timeout: 20 * time.Second,
		// Internal service only: never follow a redirect somewhere else.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

// ErrTransport replaces net/http's error, whose text carries the request URL.
var ErrTransport = errors.New("internal API unreachable")

// Accepts asks whether mail to address is accepted. A non-nil error means the answer is unknown.
// The address travels in the POST body, so it never appears in a URL, a proxy log or an error.
func (c *Client) Accepts(ctx context.Context, address string) (bool, error) {
	body, err := json.Marshal(map[string]string{"address": address})
	if err != nil {
		return false, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/internal/v1/inbound-mail/recipients", bytes.NewReader(body))
	if err != nil {
		return false, ErrTransport
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := c.do(req)
	if err != nil {
		return false, err
	}
	defer drain(res)
	switch {
	case res.StatusCode == http.StatusOK:
		var answer struct {
			Accept bool `json:"accept"`
		}
		if err := json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&answer); err != nil {
			return false, errors.New("recipient lookup: bad body")
		}
		return answer.Accept, nil
	case res.StatusCode == http.StatusNotFound:
		return false, nil
	default:
		return false, fmt.Errorf("recipient lookup: status %d", res.StatusCode)
	}
}

// Attachment is metadata only.
type Attachment struct {
	Filename    string `json:"filename"`
	ContentType string `json:"contentType"`
	Size        int64  `json:"size"`
}

// Auth carries the SPF/DKIM/DMARC signals.
type Auth struct {
	SPF        string  `json:"spf"`
	DKIM       string  `json:"dkim"`
	DKIMDomain *string `json:"dkimDomain"`
	DMARC      string  `json:"dmarc"`
	SPFDomain  *string `json:"spfDomain"`
	// Aligned: SPF pass or verified DKIM on the From domain's organizational domain (relaxed).
	Aligned bool `json:"aligned"`
}

// InboundMail is the POST /internal/v1/inbound-mail body.
type InboundMail struct {
	RawSHA256     string       `json:"rawSha256"`
	MessageID     *string      `json:"messageId"`
	EnvelopeFrom  *string      `json:"envelopeFrom"`
	Recipients    []string     `json:"recipients"`
	FromAddress   *string      `json:"fromAddress"`
	FromName      *string      `json:"fromName"`
	To            []string     `json:"to"`
	Cc            []string     `json:"cc"`
	Subject       *string      `json:"subject"`
	InReplyTo     *string      `json:"inReplyTo"`
	References    []string     `json:"references"`
	Date          *string      `json:"date"`
	ReceivedAt    string       `json:"receivedAt"`
	TextBody      *string      `json:"textBody"`
	Attachments   []Attachment `json:"attachments"`
	AutoSubmitted bool         `json:"autoSubmitted"`
	Bounce        bool         `json:"bounce"`
	// OriginalMessageID: for a bounce, the Message-ID of the message it reports on.
	OriginalMessageID *string `json:"originalMessageId"`
	Auth              Auth    `json:"auth"`
	RemoteIP          *string `json:"remoteIp"`
	Helo              *string `json:"helo"`
}

// Stored is application-service's answer.
type Stored struct {
	ID        string `json:"id"`
	Route     string `json:"route"`
	Duplicate bool   `json:"duplicate"`
}

// Deliver posts one message. ErrUnknownRecipient and ErrRejected are permanent; any other error
// is temporary and the sender should retry.
func (c *Client) Deliver(ctx context.Context, m InboundMail) (Stored, error) {
	body, err := json.Marshal(m)
	if err != nil {
		return Stored{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/internal/v1/inbound-mail", bytes.NewReader(body))
	if err != nil {
		return Stored{}, ErrTransport
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := c.do(req)
	if err != nil {
		return Stored{}, err
	}
	defer drain(res)
	switch {
	case res.StatusCode >= 200 && res.StatusCode < 300:
		var s Stored
		_ = json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&s)
		return s, nil
	case res.StatusCode == http.StatusNotFound:
		return Stored{}, ErrUnknownRecipient
	case res.StatusCode >= 400 && res.StatusCode < 500 && res.StatusCode != http.StatusTooManyRequests &&
		res.StatusCode != http.StatusUnauthorized && res.StatusCode != http.StatusForbidden && res.StatusCode != http.StatusRequestTimeout:
		return Stored{}, ErrRejected
	default:
		// 401/403 is our own misconfiguration: keep the mail queued at the sender, never refuse it.
		return Stored{}, fmt.Errorf("deliver: status %d", res.StatusCode)
	}
}

func (c *Client) do(req *http.Request) (*http.Response, error) {
	req.Header.Set("Authorization", "Bearer "+c.Token)
	req.Header.Set("Accept", "application/json")
	res, err := c.HTTP.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			if ue.Timeout() {
				return nil, fmt.Errorf("%w: timeout", ErrTransport)
			}
			return nil, ErrTransport
		}
		return nil, ErrTransport
	}
	return res, nil
}

func drain(res *http.Response) {
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10))
	_ = res.Body.Close()
}
