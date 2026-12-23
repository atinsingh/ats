package domain

import (
	"strings"
	"testing"
)

func TestNontransitional(t *testing.T) {
	cases := map[string]string{
		"straße.de":        "xn--strae-oqa.de",
		"STRASSE.de":       "strasse.de",
		"Bücher.example.":  "xn--bcher-kva.example",
		"xn--strae-oqa.de": "xn--strae-oqa.de",
		"faß.de":           "xn--fa-hia.de",
		"Client.Example":   "client.example",
	}
	for in, want := range cases {
		if got, err := ASCII(in); err != nil || got != want {
			t.Fatalf("%q: got %q %v want %q", in, got, err, want)
		}
	}
	if a, _ := ASCII("straße.de"); a == "strasse.de" {
		t.Fatal("transitional mapping used")
	}
	for _, bad := range []string{"", ".", "bad_host.example", "a..b", "-x.example", "exa mple.com", "x\u200d.example"} {
		if got, err := ASCII(bad); err == nil {
			t.Fatalf("%q accepted as %q", bad, got)
		}
	}
}

func TestAdvisoryMitigations(t *testing.T) {
	for name, in := range map[string]string{
		"GO-2026-5026 ascii punycode":     "xn--example-.com",
		"GO-2026-5026 ascii punycode sub": "mail.xn--client-.example",
		"GO-2026-5970 invalid utf-8":      "bad\xff\xfe.example",
		"GO-2026-7051 long label":         strings.Repeat("ü", 64) + ".example",
		"GO-2026-7051 long name":          strings.Repeat("a.", 130) + "example",
	} {
		if got, err := ASCII(in); err == nil {
			t.Fatalf("%s: %q accepted as %q", name, in, got)
		}
	}
	// A real IDN in A-label form still passes.
	if got, err := ASCII("xn--bcher-kva.example"); err != nil || got != "xn--bcher-kva.example" {
		t.Fatalf("%q %v", got, err)
	}
}
