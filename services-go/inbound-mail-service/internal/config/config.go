// Package config reads the service's environment.
package config

import (
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/jobocate/inbound-mail-service/internal/proxyproto"
	"github.com/jobocate/inbound-mail-service/internal/ratelimit"
)

type Config struct {
	SMTPAddr     string
	SMTPHostname string
	HTTPAddr     string
	AppURL       string
	InboundToken string
	// Env is "local" only on a developer machine; anything else is treated as production.
	Env            string
	MaxBytes       int64
	MaxRecipients  int
	LookupCacheTTL time.Duration
	TLSCertFile    string
	TLSKeyFile     string
	LogLevel       string
	MaxConnPerIP   int
	ConnPerMinute  int
	MsgPerHour     int
	MaxConnections int
	IPv6Factor56   int
	IPv6Factor48   int
	// TrustedProxies may send a PROXY protocol header; empty disables PROXY.
	TrustedProxies          []*net.IPNet
	ProxyHeaderTimeout      time.Duration
	ProxyMaxPending         int
	MaxFailedRcptPerSession int
	MaxFailedRcpt           int // failed-recipient ceiling per FailedRcptWindow
	FailedRcptWindow        time.Duration
	RelayOverrides          []ratelimit.Override
	MaxConcurrentData       int
	MaxDataPerNetwork       int
	DataDeadline            time.Duration
	DataByteBudget          int64
	IPv4Factor24            int
}

// Load reads env through getenv (os.Getenv in production).
func Load(getenv func(string) string) (Config, error) {
	get := func(k, def string) string {
		if v := strings.TrimSpace(getenv(k)); v != "" {
			return v
		}
		return def
	}
	c := Config{
		SMTPAddr:     get("SMTP_ADDR", ":2525"),
		SMTPHostname: get("SMTP_HOSTNAME", "localhost"),
		HTTPAddr:     get("HTTP_ADDR", ":8097"),
		AppURL:       get("APPLICATION_SERVICE_INTERNAL_URL", ""),
		InboundToken: get("JOBOCATE_INBOUND_TOKEN", ""),
		Env:          strings.ToLower(get("INBOUND_ENV", "production")),
		TLSCertFile:  get("INBOUND_TLS_CERT_FILE", ""),
		TLSKeyFile:   get("INBOUND_TLS_KEY_FILE", ""),
		LogLevel:     get("LOG_LEVEL", "info"),
	}
	var err error
	if c.MaxBytes, err = strconv.ParseInt(get("INBOUND_MAX_BYTES", "15728640"), 10, 64); err != nil || c.MaxBytes < 1024 {
		return c, fmt.Errorf("INBOUND_MAX_BYTES: must be a number of bytes >= 1024")
	}
	if c.MaxRecipients, err = strconv.Atoi(get("INBOUND_MAX_RECIPIENTS", "20")); err != nil || c.MaxRecipients < 1 || c.MaxRecipients > 100 {
		return c, fmt.Errorf("INBOUND_MAX_RECIPIENTS: must be 1..100")
	}
	if c.MaxConnPerIP, err = strconv.Atoi(get("INBOUND_MAX_CONN_PER_IP", "10")); err != nil || c.MaxConnPerIP < 1 {
		return c, fmt.Errorf("INBOUND_MAX_CONN_PER_IP: must be a whole number >= 1")
	}
	if c.ConnPerMinute, err = strconv.Atoi(get("INBOUND_CONN_PER_MINUTE", "60")); err != nil || c.ConnPerMinute < 1 {
		return c, fmt.Errorf("INBOUND_CONN_PER_MINUTE: must be a whole number >= 1")
	}
	if c.MsgPerHour, err = strconv.Atoi(get("INBOUND_MSG_PER_HOUR", "200")); err != nil || c.MsgPerHour < 1 {
		return c, fmt.Errorf("INBOUND_MSG_PER_HOUR: must be a whole number >= 1")
	}
	for _, n := range []struct {
		key string
		def string
		dst *int
	}{
		{"INBOUND_MAX_CONNECTIONS", "1000", &c.MaxConnections},
		{"INBOUND_MAX_FAILED_RCPT_PER_SESSION", "5", &c.MaxFailedRcptPerSession},
		{"INBOUND_MAX_FAILED_RCPT", "50", &c.MaxFailedRcpt},
		{"INBOUND_MAX_CONCURRENT_DATA", "32", &c.MaxConcurrentData},
		{"INBOUND_MAX_DATA_PER_NETWORK", "4", &c.MaxDataPerNetwork},
		{"INBOUND_IPV4_24_FACTOR", "4", &c.IPv4Factor24},
		{"INBOUND_IPV6_56_FACTOR", "4", &c.IPv6Factor56},
		{"INBOUND_IPV6_48_FACTOR", "16", &c.IPv6Factor48},
	} {
		if *n.dst, err = strconv.Atoi(get(n.key, n.def)); err != nil || *n.dst < 1 {
			return c, fmt.Errorf("%s: must be a whole number >= 1", n.key)
		}
	}
	if c.TrustedProxies, err = proxyproto.ParseCIDRs(get("INBOUND_TRUSTED_PROXY_CIDRS", "")); err != nil {
		return c, fmt.Errorf("INBOUND_TRUSTED_PROXY_CIDRS: %v", err)
	}
	if c.ProxyHeaderTimeout, err = time.ParseDuration(get("INBOUND_PROXY_HEADER_TIMEOUT", "3s")); err != nil || c.ProxyHeaderTimeout <= 0 || c.ProxyHeaderTimeout > 30*time.Second {
		return c, fmt.Errorf("INBOUND_PROXY_HEADER_TIMEOUT: must be a positive duration up to 30s, such as 3s")
	}
	if c.ProxyMaxPending, err = strconv.Atoi(get("INBOUND_PROXY_MAX_PENDING", "64")); err != nil || c.ProxyMaxPending < 1 {
		return c, fmt.Errorf("INBOUND_PROXY_MAX_PENDING: must be a whole number >= 1")
	}
	if c.DataDeadline, err = time.ParseDuration(get("INBOUND_DATA_DEADLINE", "2m")); err != nil || c.DataDeadline < time.Second || c.DataDeadline > 30*time.Minute {
		return c, fmt.Errorf("INBOUND_DATA_DEADLINE: must be a duration from 1s to 30m, such as 2m")
	}
	// One network level may hold at most a quarter of each global resource (README, the model).
	const share = 4
	if c.DataByteBudget, err = strconv.ParseInt(get("INBOUND_DATA_BYTE_BUDGET", "268435456"), 10, 64); err != nil || c.DataByteBudget/share < c.MaxBytes {
		return c, fmt.Errorf("INBOUND_DATA_BYTE_BUDGET: must be a number of bytes of at least 4 x INBOUND_MAX_BYTES, so one network's quarter holds a whole message")
	}
	if c.MaxDataPerNetwork > c.MaxConcurrentData/share {
		return c, fmt.Errorf("INBOUND_MAX_DATA_PER_NETWORK must not exceed INBOUND_MAX_CONCURRENT_DATA/4")
	}
	if c.MaxConnPerIP > c.MaxConnections/share {
		return c, fmt.Errorf("INBOUND_MAX_CONN_PER_IP must not exceed INBOUND_MAX_CONNECTIONS/4")
	}
	if c.FailedRcptWindow, err = time.ParseDuration(get("INBOUND_FAILED_RCPT_WINDOW", "10m")); err != nil || c.FailedRcptWindow < time.Minute || c.FailedRcptWindow > 30*time.Minute {
		return c, fmt.Errorf("INBOUND_FAILED_RCPT_WINDOW: must be a duration from 1m to 30m, such as 10m")
	}
	if c.RelayOverrides, err = parseOverrides(get("INBOUND_RELAY_CEILING_OVERRIDES", ""), c.MaxFailedRcpt); err != nil {
		return c, fmt.Errorf("INBOUND_RELAY_CEILING_OVERRIDES: %v", err)
	}
	if c.LookupCacheTTL, err = time.ParseDuration(get("INBOUND_LOOKUP_CACHE_TTL", "5m")); err != nil || c.LookupCacheTTL <= 0 {
		return c, fmt.Errorf("INBOUND_LOOKUP_CACHE_TTL: must be a positive duration such as 5m")
	}
	// Refuse to start half-configured: without these every recipient would be refused or retried.
	if c.AppURL == "" || c.InboundToken == "" {
		return c, errors.New("APPLICATION_SERVICE_INTERNAL_URL and JOBOCATE_INBOUND_TOKEN are required")
	}
	if (c.TLSCertFile == "") != (c.TLSKeyFile == "") {
		return c, errors.New("set both INBOUND_TLS_CERT_FILE and INBOUND_TLS_KEY_FILE, or neither")
	}
	// Client replies carry candidate details: outside a developer machine STARTTLS is required.
	if c.TLSCertFile == "" && c.Env != "local" {
		return c, errors.New("INBOUND_TLS_CERT_FILE and INBOUND_TLS_KEY_FILE are required (set INBOUND_ENV=local only on a developer machine)")
	}
	return c, nil
}

// MaxRelayCeiling is the highest failed-recipient ceiling an override may set.
const MaxRelayCeiling = 10_000

// parseOverrides reads "CIDR=limit,CIDR=limit". Each limit must be at least the default ceiling
// and at most MaxRelayCeiling; CIDRs must be valid and not overlap.
func parseOverrides(list string, def int) ([]ratelimit.Override, error) {
	var out []ratelimit.Override
	for _, part := range strings.Split(list, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		cidr, lim, ok := strings.Cut(part, "=")
		if !ok {
			return nil, fmt.Errorf("%q: want CIDR=limit", part)
		}
		_, n, err := net.ParseCIDR(strings.TrimSpace(cidr))
		if err != nil {
			return nil, fmt.Errorf("%q: bad CIDR", cidr)
		}
		v, err := strconv.Atoi(strings.TrimSpace(lim))
		if err != nil || v < def || v > MaxRelayCeiling {
			return nil, fmt.Errorf("%q: limit must be a whole number from %d (INBOUND_MAX_FAILED_RCPT) to %d", part, def, MaxRelayCeiling)
		}
		for _, o := range out {
			if o.Net.Contains(n.IP) || n.Contains(o.Net.IP) {
				return nil, fmt.Errorf("%q overlaps %s", cidr, o.Net)
			}
		}
		out = append(out, ratelimit.Override{Net: n, Limit: v})
	}
	return out, nil
}

// LoadTLS reads the STARTTLS certificate and key. Both or neither: (nil, nil) when neither is
// set, an error when only one is. TLS 1.2 is the minimum offered.
func LoadTLS(certFile, keyFile string) (*tls.Config, error) {
	if certFile == "" && keyFile == "" {
		return nil, nil
	}
	if certFile == "" || keyFile == "" {
		return nil, errors.New("set both INBOUND_TLS_CERT_FILE and INBOUND_TLS_KEY_FILE, or neither")
	}
	cert, err := tls.LoadX509KeyPair(certFile, keyFile)
	if err != nil {
		return nil, fmt.Errorf("loading STARTTLS certificate: %w", err)
	}
	return &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}, nil
}
