package config

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"math/big"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func env(m map[string]string) func(string) string { return func(k string) string { return m[k] } }

func TestDefaults(t *testing.T) {
	c, err := Load(env(map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://app:8084", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local"}))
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
	base := map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://app", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local"}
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

func TestRateLimitDefaultsAndValidation(t *testing.T) {
	base := map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://app", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local"}
	c, err := Load(env(base))
	if err != nil || c.MaxConnPerIP != 10 || c.ConnPerMinute != 60 || c.MsgPerHour != 200 {
		t.Fatalf("%+v %v", c, err)
	}
	for _, k := range []string{"INBOUND_MAX_CONN_PER_IP", "INBOUND_CONN_PER_MINUTE", "INBOUND_MSG_PER_HOUR"} {
		for _, v := range []string{"0", "x", "-3"} {
			m := map[string]string{k: v}
			for a, b := range base {
				m[a] = b
			}
			if _, err := Load(env(m)); err == nil {
				t.Fatalf("%s=%s accepted", k, v)
			}
		}
	}
}

func writePair(t *testing.T) (string, string) {
	t.Helper()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tmpl := &x509.Certificate{SerialNumber: big.NewInt(7), Subject: pkix.Name{CommonName: "mx.test"},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	kder, _ := x509.MarshalECPrivateKey(key)
	dir := t.TempDir()
	cert, keyFile := filepath.Join(dir, "cert.pem"), filepath.Join(dir, "key.pem")
	_ = os.WriteFile(cert, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o600)
	_ = os.WriteFile(keyFile, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: kder}), 0o600)
	return cert, keyFile
}

func TestLoadTLS(t *testing.T) {
	cert, key := writePair(t)
	cfg, err := LoadTLS(cert, key)
	if err != nil || cfg == nil || len(cfg.Certificates) != 1 || cfg.MinVersion != tls.VersionTLS12 {
		t.Fatalf("%+v %v", cfg, err)
	}
	if cfg, err := LoadTLS("", ""); cfg != nil || err != nil {
		t.Fatal("neither set should be no TLS")
	}
	if _, err := LoadTLS(cert, ""); err == nil {
		t.Fatal("cert without key accepted")
	}
	if _, err := LoadTLS("", key); err == nil {
		t.Fatal("key without cert accepted")
	}
	if _, err := LoadTLS(key, cert); err == nil {
		t.Fatal("swapped files accepted")
	}
	// Load refuses the half-set pair before startup too.
	if _, err := Load(env(map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://a", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local", "INBOUND_TLS_KEY_FILE": key})); err == nil {
		t.Fatal("Load accepted key without cert")
	}
}

func TestProxyAndAggregateSettings(t *testing.T) {
	base := map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://app", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local"}
	c, err := Load(env(base))
	if err != nil || c.MaxConnections != 1000 || c.IPv6Factor56 != 4 || c.IPv6Factor48 != 16 || len(c.TrustedProxies) != 0 || c.ProxyHeaderTimeout != 3*time.Second || c.ProxyMaxPending != 64 {
		t.Fatalf("%+v %v", c, err)
	}
	m := map[string]string{"INBOUND_TRUSTED_PROXY_CIDRS": "10.0.0.0/8,fd00::/8"}
	for a, b := range base {
		m[a] = b
	}
	if c, err := Load(env(m)); err != nil || len(c.TrustedProxies) != 2 {
		t.Fatalf("%v %v", c.TrustedProxies, err)
	}
	for k, v := range map[string]string{"INBOUND_TRUSTED_PROXY_CIDRS": "10.0.0.0/99", "INBOUND_PROXY_HEADER_TIMEOUT": "0s", "INBOUND_PROXY_MAX_PENDING": "0",
		"INBOUND_MAX_CONNECTIONS": "0", "INBOUND_IPV6_56_FACTOR": "x", "INBOUND_IPV6_48_FACTOR": "-1"} {
		m := map[string]string{k: v}
		for a, b := range base {
			m[a] = b
		}
		if _, err := Load(env(m)); err == nil {
			t.Fatalf("%s=%s accepted", k, v)
		}
	}
}

func TestInboundTokenTLSAndSessionLimits(t *testing.T) {
	c, err := Load(env(map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://a", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local"}))
	if err != nil || c.InboundToken != "t" || c.MaxFailedRcptPerSession != 5 || c.MaxFailedRcpt != 50 || c.FailedRcptWindow != 10*time.Minute || c.MaxConcurrentData != 32 {
		t.Fatalf("%+v %v", c, err)
	}
	// The old shared token is not read any more.
	if _, err := Load(env(map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://a", "JOBOCATE_INTERNAL_TOKEN": "t", "INBOUND_ENV": "local"})); err == nil {
		t.Fatal("started with JOBOCATE_INTERNAL_TOKEN only")
	}
	// Production (default) without a certificate refuses to start; with one it starts.
	if _, err := Load(env(map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://a", "JOBOCATE_INBOUND_TOKEN": "t"})); err == nil {
		t.Fatal("production started without STARTTLS")
	}
	cert, key := writePair(t)
	if _, err := Load(env(map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://a", "JOBOCATE_INBOUND_TOKEN": "t",
		"INBOUND_TLS_CERT_FILE": cert, "INBOUND_TLS_KEY_FILE": key})); err != nil {
		t.Fatalf("production with TLS: %v", err)
	}
	for _, k := range []string{"INBOUND_MAX_FAILED_RCPT_PER_SESSION", "INBOUND_MAX_FAILED_RCPT", "INBOUND_MAX_CONCURRENT_DATA"} {
		if _, err := Load(env(map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://a", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local", k: "0"})); err == nil {
			t.Fatalf("%s=0 accepted", k)
		}
	}
}

func TestDataSettings(t *testing.T) {
	base := map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://a", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local"}
	c, err := Load(env(base))
	if err != nil || c.MaxDataPerNetwork != 4 || c.DataDeadline != 2*time.Minute || c.DataByteBudget != 256<<20 {
		t.Fatalf("%+v %v", c, err)
	}
	for k, v := range map[string]string{"INBOUND_DATA_DEADLINE": "100ms", "INBOUND_DATA_BYTE_BUDGET": "1000",
		"INBOUND_MAX_DATA_PER_NETWORK": "64", "INBOUND_MAX_CONCURRENT_DATA": "2"} {
		m := map[string]string{k: v}
		for a, b := range base {
			m[a] = b
		}
		if _, err := Load(env(m)); err == nil {
			t.Fatalf("%s=%s accepted", k, v)
		}
	}
}

func TestModelSharesAreValidated(t *testing.T) {
	base := map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://a", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local"}
	c, err := Load(env(base))
	if err != nil || c.IPv4Factor24 != 4 {
		t.Fatalf("%+v %v", c, err)
	}
	for _, bad := range []map[string]string{
		{"INBOUND_MAX_CONNECTIONS": "20"},                                         // 10 per IP > 20/4
		{"INBOUND_MAX_CONCURRENT_DATA": "8", "INBOUND_MAX_DATA_PER_NETWORK": "3"}, // 3 > 8/4
		{"INBOUND_DATA_BYTE_BUDGET": "41943040"},                                  // 40 MB / 4 < 15 MB
	} {
		m := map[string]string{}
		for a, b := range base {
			m[a] = b
		}
		for a, b := range bad {
			m[a] = b
		}
		if _, err := Load(env(m)); err == nil {
			t.Fatalf("accepted %v", bad)
		}
	}
}

func TestFailureWindowAndRelayOverrides(t *testing.T) {
	base := map[string]string{"APPLICATION_SERVICE_INTERNAL_URL": "http://a", "JOBOCATE_INBOUND_TOKEN": "t", "INBOUND_ENV": "local"}
	with := func(extra map[string]string) (Config, error) {
		m := map[string]string{}
		for a, b := range base {
			m[a] = b
		}
		for a, b := range extra {
			m[a] = b
		}
		return Load(env(m))
	}
	c, err := with(map[string]string{"INBOUND_RELAY_CEILING_OVERRIDES": "209.85.128.0/17=500, 2001:4860::/32=1000", "INBOUND_FAILED_RCPT_WINDOW": "5m"})
	if err != nil || len(c.RelayOverrides) != 2 || c.RelayOverrides[1].Limit != 1000 || c.FailedRcptWindow != 5*time.Minute {
		t.Fatalf("%+v %v", c.RelayOverrides, err)
	}
	for _, bad := range []map[string]string{
		{"INBOUND_FAILED_RCPT_WINDOW": "31m"},
		{"INBOUND_FAILED_RCPT_WINDOW": "30s"},
		{"INBOUND_RELAY_CEILING_OVERRIDES": "209.85.128.0/17"},                // no limit
		{"INBOUND_RELAY_CEILING_OVERRIDES": "209.85.128.0/33=500"},            // bad CIDR
		{"INBOUND_RELAY_CEILING_OVERRIDES": "209.85.128.0/17=10"},             // below the default 50
		{"INBOUND_RELAY_CEILING_OVERRIDES": "209.85.128.0/17=10001"},          // above the max
		{"INBOUND_RELAY_CEILING_OVERRIDES": "10.0.0.0/8=100,10.1.0.0/16=200"}, // overlap
	} {
		if _, err := with(bad); err == nil {
			t.Fatalf("accepted %v", bad)
		}
	}
}
