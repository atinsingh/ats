package mailauth

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"net"
	"strings"
	"testing"

	"github.com/emersion/go-msgauth/dkim"
)

// FakeDNS answers from maps; anything else is NXDOMAIN.
type FakeDNS struct {
	TXT map[string][]string
	MX  map[string][]*net.MX
	IP  map[string][]net.IPAddr
}

func notFound(name string) error {
	return &net.DNSError{Err: "no such host", Name: name, IsNotFound: true}
}

func (f FakeDNS) LookupTXT(_ context.Context, name string) ([]string, error) {
	if v, ok := f.TXT[strings.TrimSuffix(strings.ToLower(name), ".")]; ok {
		return v, nil
	}
	return nil, notFound(name)
}
func (f FakeDNS) LookupMX(_ context.Context, name string) ([]*net.MX, error) {
	if v, ok := f.MX[name]; ok {
		return v, nil
	}
	return nil, notFound(name)
}
func (f FakeDNS) LookupIPAddr(_ context.Context, host string) ([]net.IPAddr, error) {
	if v, ok := f.IP[host]; ok {
		return v, nil
	}
	return nil, notFound(host)
}
func (FakeDNS) LookupAddr(_ context.Context, addr string) ([]string, error) {
	return nil, notFound(addr)
}

type brokenDNS struct{ FakeDNS }

func (brokenDNS) LookupTXT(context.Context, string) ([]string, error) {
	return nil, &net.DNSError{Err: "timeout", IsTemporary: true, IsTimeout: true}
}

const sample = "From: Dana <dana@client.example>\r\nTo: s-abc@reply.agency.example\r\nSubject: Re: candidate\r\nMessage-ID: <r1@client.example>\r\n\r\nYes, interview please.\r\n"

func signed(t *testing.T, domain string) ([]byte, string) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := dkim.Sign(&out, strings.NewReader(sample), &dkim.SignOptions{Domain: domain, Selector: "s1", Signer: key}); err != nil {
		t.Fatal(err)
	}
	pub, _ := x509.MarshalPKIXPublicKey(&key.PublicKey)
	return out.Bytes(), "v=DKIM1; k=rsa; p=" + base64.StdEncoding.EncodeToString(pub)
}

func TestSignedAlignedMessagePassesAll(t *testing.T) {
	raw, rec := signed(t, "client.example")
	dns := FakeDNS{TXT: map[string][]string{
		"s1._domainkey.client.example": {rec},
		"_dmarc.client.example":        {"v=DMARC1; p=reject"},
		"client.example":               {"v=spf1 ip4:192.0.2.10 -all"},
	}}
	got := Check(context.Background(), dns, Input{Raw: raw, RemoteIP: net.ParseIP("192.0.2.10"), Helo: "mx.client.example", EnvelopeFrom: "dana@client.example", FromDomain: "client.example"})
	if got != (Results{SPF: "pass", DKIM: "pass", DKIMDomain: "client.example", DMARC: "pass", SPFDomain: "client.example", Aligned: true}) {
		t.Fatalf("%+v", got)
	}
}

func TestTamperedBodyFailsDKIMButIsStillReported(t *testing.T) {
	raw, rec := signed(t, "client.example")
	raw = bytes.Replace(raw, []byte("interview"), []byte("pass on"), 1)
	dns := FakeDNS{TXT: map[string][]string{
		"s1._domainkey.client.example": {rec},
		"_dmarc.client.example":        {"v=DMARC1; p=reject"},
		"client.example":               {"v=spf1 -all"},
	}}
	got := Check(context.Background(), dns, Input{Raw: raw, RemoteIP: net.ParseIP("203.0.113.5"), Helo: "x", EnvelopeFrom: "dana@client.example", FromDomain: "client.example"})
	if got.DKIM != "fail" || got.SPF != "fail" || got.DMARC != "fail" {
		t.Fatalf("%+v", got)
	}
}

func TestSubdomainUsesOrganizationalDMARCAndRelaxedAlignment(t *testing.T) {
	raw, rec := signed(t, "client.example")
	dns := FakeDNS{TXT: map[string][]string{
		"s1._domainkey.client.example": {rec},
		"_dmarc.client.example":        {"v=DMARC1; p=none"},
	}}
	got := Check(context.Background(), dns, Input{Raw: raw, FromDomain: "eu.client.example"})
	if got.DMARC != "pass" || got.SPF != "none" {
		t.Fatalf("%+v", got)
	}
}

func TestUnsignedNoPolicy(t *testing.T) {
	got := Check(context.Background(), FakeDNS{}, Input{Raw: []byte(sample), FromDomain: "client.example"})
	if got != (Results{SPF: "none", DKIM: "none", DMARC: "none"}) || got.Aligned {
		t.Fatalf("%+v", got)
	}
}

func TestDNSOutageIsTemperrorNotPanic(t *testing.T) {
	raw, _ := signed(t, "client.example")
	got := Check(context.Background(), brokenDNS{}, Input{Raw: raw, RemoteIP: net.ParseIP("192.0.2.1"), EnvelopeFrom: "a@client.example", FromDomain: "client.example"})
	if got.DKIM != "temperror" || got.DMARC != "temperror" || got.SPF != "temperror" {
		t.Fatalf("%+v", got)
	}
}

func TestInvalidOrMissingFromIsPermerrorNotNone(t *testing.T) {
	if got := Check(context.Background(), FakeDNS{}, Input{Raw: []byte(sample), FromInvalid: true}); got.DMARC != "permerror" {
		t.Fatalf("%+v", got)
	}
	if got := Check(context.Background(), FakeDNS{}, Input{Raw: []byte(sample)}); got.DMARC != "permerror" {
		t.Fatalf("%+v", got)
	}
}

func TestAlignment(t *testing.T) {
	spfOK := map[string][]string{
		"client.example":      {"v=spf1 ip4:192.0.2.10 -all"},
		"mail.client.example": {"v=spf1 ip4:192.0.2.10 -all"},
		"bulk.example":        {"v=spf1 ip4:192.0.2.10 -all"},
	}
	ip := net.ParseIP("192.0.2.10")

	got := Check(context.Background(), FakeDNS{TXT: spfOK}, Input{Raw: []byte(sample), RemoteIP: ip, Helo: "mx", EnvelopeFrom: "bounce@mail.client.example", FromDomain: "client.example"})
	if got.SPF != "pass" || !got.Aligned || got.SPFDomain != "mail.client.example" {
		t.Fatalf("SPF pass aligned: %+v", got)
	}
	got = Check(context.Background(), FakeDNS{TXT: spfOK}, Input{Raw: []byte(sample), RemoteIP: ip, Helo: "mx", EnvelopeFrom: "bounce@bulk.example", FromDomain: "client.example"})
	if got.SPF != "pass" || got.Aligned || got.SPFDomain != "bulk.example" {
		t.Fatalf("SPF pass unaligned: %+v", got)
	}
	got = Check(context.Background(), FakeDNS{TXT: spfOK}, Input{Raw: []byte(sample), RemoteIP: ip, Helo: "mail.client.example", EnvelopeFrom: "", FromDomain: "client.example"})
	if got.SPF != "pass" || !got.Aligned || got.SPFDomain != "mail.client.example" {
		t.Fatalf("null sender uses HELO: %+v", got)
	}

	raw, rec := signed(t, "eu.client.example")
	got = Check(context.Background(), FakeDNS{TXT: map[string][]string{"s1._domainkey.eu.client.example": {rec}}}, Input{Raw: raw, FromDomain: "client.example"})
	if got.DKIM != "pass" || !got.Aligned {
		t.Fatalf("DKIM subdomain of From org: %+v", got)
	}
	raw, rec = signed(t, "esp.example")
	got = Check(context.Background(), FakeDNS{TXT: map[string][]string{"s1._domainkey.esp.example": {rec}}}, Input{Raw: raw, FromDomain: "client.example"})
	if got.DKIM != "pass" || got.Aligned {
		t.Fatalf("DKIM unrelated d=: %+v", got)
	}

	raw, rec = signed(t, "client.example")
	got = Check(context.Background(), FakeDNS{TXT: map[string][]string{"s1._domainkey.client.example": {rec}, "client.example": spfOK["client.example"]}},
		Input{Raw: raw, RemoteIP: ip, Helo: "mx", EnvelopeFrom: "dana@client.example", FromDomain: "", FromInvalid: true})
	if got.Aligned {
		t.Fatalf("quoted local part / invalid From aligned: %+v", got)
	}
}

func TestAlignmentFollowsPolicyModes(t *testing.T) {
	ip := net.ParseIP("192.0.2.10")
	raw, rec := signed(t, "eu.client.example")
	got := Check(context.Background(), FakeDNS{TXT: map[string][]string{
		"s1._domainkey.eu.client.example": {rec},
		"_dmarc.client.example":           {"v=DMARC1; p=reject; adkim=s"},
	}}, Input{Raw: raw, FromDomain: "client.example"})
	if got.DKIM != "pass" || got.Aligned || got.DMARC != "fail" {
		t.Fatalf("adkim=s with subdomain d=: %+v", got)
	}

	got = Check(context.Background(), FakeDNS{TXT: map[string][]string{
		"mail.client.example":   {"v=spf1 ip4:192.0.2.10 -all"},
		"_dmarc.client.example": {"v=DMARC1; p=reject; aspf=s"},
	}}, Input{Raw: []byte(sample), RemoteIP: ip, Helo: "mx", EnvelopeFrom: "b@mail.client.example", FromDomain: "client.example"})
	if got.SPF != "pass" || got.Aligned || got.DMARC != "fail" {
		t.Fatalf("aspf=s with subdomain envelope: %+v", got)
	}

	raw, rec = signed(t, "client.example")
	got = Check(context.Background(), FakeDNS{TXT: map[string][]string{
		"s1._domainkey.client.example": {rec},
		"_dmarc.client.example":        {"v=DMARC1; p=reject; adkim=s; aspf=s"},
	}}, Input{Raw: raw, FromDomain: "client.example"})
	if !got.Aligned || got.DMARC != "pass" {
		t.Fatalf("adkim=s exact match: %+v", got)
	}

	got = Check(context.Background(), brokenDNS{}, Input{Raw: raw, FromDomain: "client.example"})
	if got.Aligned || got.DMARC != "temperror" {
		t.Fatalf("temperror lookup: %+v", got)
	}
}

func TestIDNDomainsAlignOnlyWithTheirOwnALabel(t *testing.T) {
	raw, rec := signed(t, "xn--strae-oqa.de")
	dns := FakeDNS{TXT: map[string][]string{"s1._domainkey.xn--strae-oqa.de": {rec}}}
	if got := Check(context.Background(), dns, Input{Raw: raw, FromDomain: "straße.de"}); !got.Aligned {
		t.Fatalf("straße.de vs its A-label: %+v", got)
	}
	if got := Check(context.Background(), dns, Input{Raw: raw, FromDomain: "strasse.de"}); got.Aligned {
		t.Fatalf("strasse.de aligned with straße.de: %+v", got)
	}
}
