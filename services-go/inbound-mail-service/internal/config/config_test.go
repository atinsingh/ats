package config

import (
	"testing"
	"time"
)

func env(m map[string]string) func(string) string { return func(k string) string { return m[k] } }

func TestDefaults(t *testing.T) {
	c, err := Load(env(map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://app:8084", "JOBOCATE_INTERNAL_TOKEN": "t"}))
	if err != nil {
		t.Fatal(err)
	}
	if c.SMTPAddr != ":2525" || c.HTTPAddr != ":8097" || c.MaxBytes != 15<<20 || c.MaxRecipients != 20 || c.LookupCacheTTL != 5*time.Minute {
		t.Fatalf("%+v", c)
	}
}

func TestRequiredAndInvalid(t *testing.T) {
	if _, err := Load(env(map[string]string{})); err == nil {
		t.Fatal("missing app url accepted")
	}
	base := map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://app", "JOBOCATE_INTERNAL_TOKEN": "t"}
	for k, v := range map[string]string{"INBOUND_MAX_BYTES": "abc", "INBOUND_MAX_RECIPIENTS": "0", "INBOUND_LOOKUP_CACHE_TTL": "-1s", "INBOUND_TLS_CERT_FILE": "/c.pem"} {
		m := map[string]string{}
		for a, b := range base {
			m[a] = b
		}
		m[k] = v
		if _, err := Load(env(m)); err == nil {
			t.Fatalf("%s=%s accepted", k, v)
		}
	}
}
