// Package config reads the service's environment.
package config

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	SMTPAddr       string
	SMTPHostname   string
	HTTPAddr       string
	AppURL         string
	InternalToken  string
	MaxBytes       int64
	MaxRecipients  int
	LookupCacheTTL time.Duration
	TLSCertFile    string
	TLSKeyFile     string
	LogLevel       string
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
		SMTPAddr:      get("SMTP_ADDR", ":2525"),
		SMTPHostname:  get("SMTP_HOSTNAME", "localhost"),
		HTTPAddr:      get("HTTP_ADDR", ":8097"),
		AppURL:        get("APPLICATION_SERVICE_INTERNAL_URL", ""),
		InternalToken: get("JOBOCATE_INTERNAL_TOKEN", ""),
		TLSCertFile:   get("INBOUND_TLS_CERT_FILE", ""),
		TLSKeyFile:    get("INBOUND_TLS_KEY_FILE", ""),
		LogLevel:      get("LOG_LEVEL", "info"),
	}
	var err error
	if c.MaxBytes, err = strconv.ParseInt(get("INBOUND_MAX_BYTES", "15728640"), 10, 64); err != nil || c.MaxBytes < 1024 {
		return c, fmt.Errorf("INBOUND_MAX_BYTES: must be a number of bytes >= 1024")
	}
	if c.MaxRecipients, err = strconv.Atoi(get("INBOUND_MAX_RECIPIENTS", "20")); err != nil || c.MaxRecipients < 1 || c.MaxRecipients > 100 {
		return c, fmt.Errorf("INBOUND_MAX_RECIPIENTS: must be 1..100")
	}
	if c.LookupCacheTTL, err = time.ParseDuration(get("INBOUND_LOOKUP_CACHE_TTL", "5m")); err != nil || c.LookupCacheTTL <= 0 {
		return c, fmt.Errorf("INBOUND_LOOKUP_CACHE_TTL: must be a positive duration such as 5m")
	}
	// Refuse to start half-configured: without these every recipient would be refused or retried.
	if c.AppURL == "" || c.InternalToken == "" {
		return c, errors.New("APPLICATION_SERVICE_INTERNAL_URL and JOBOCATE_INTERNAL_TOKEN are required")
	}
	if (c.TLSCertFile == "") != (c.TLSKeyFile == "") {
		return c, errors.New("set both INBOUND_TLS_CERT_FILE and INBOUND_TLS_KEY_FILE, or neither")
	}
	return c, nil
}
