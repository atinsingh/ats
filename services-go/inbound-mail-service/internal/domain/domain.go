// Package domain is the one place domain names are normalised: UTS #46 nontransitional
// processing (so "straße.de" stays distinct from "strasse.de"), lowercase, strict hostname
// rules, no trailing dot. Every comparison (DMARC alignment, SPF, DKIM d=, the From address
// posted to application-service) uses this, so the same name is never read two ways.
package domain

import (
	"errors"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/idna"
)

var profile = idna.New(
	idna.MapForLookup(),
	idna.Transitional(false),
	idna.StrictDomainName(true),
	idna.BidiRule(),
	idna.ValidateLabels(true),
	idna.VerifyDNSLength(true),
)

// ErrInvalid is returned for anything that is not a usable hostname.
var ErrInvalid = errors.New("domain: invalid name")

// ASCII returns the lowercase A-label form of d, or ErrInvalid.
//
// Checks done before and after x/net/idna, because the newest x/net and x/text that build with
// go 1.23 still carry three advisories (see README):
//   - GO-2026-5970 (x/text norm loops on invalid UTF-8): invalid UTF-8 is refused first.
//   - GO-2026-7051 (CPU on long labels): at most 253 characters and 63 per label go in.
//   - GO-2026-5026 (ASCII-only Punycode accepted): an "xn--" label that decodes to plain ASCII
//     is refused, so "xn--example-.com" can never be read as "example.com".
func ASCII(d string) (string, error) {
	d = strings.TrimSuffix(strings.TrimSpace(d), ".")
	if d == "" || !utf8.ValidString(d) || utf8.RuneCountInString(d) > 253 {
		return "", ErrInvalid
	}
	for _, label := range strings.Split(d, ".") {
		if utf8.RuneCountInString(label) > 63 || asciiPunycode(label) {
			return "", ErrInvalid
		}
	}
	a, err := profile.ToASCII(d)
	if err != nil || a == "" {
		return "", ErrInvalid
	}
	a = strings.ToLower(a)
	for _, label := range strings.Split(a, ".") {
		if asciiPunycode(label) {
			return "", ErrInvalid
		}
	}
	return a, nil
}

// asciiPunycode is true for an "xn--" label that does not decode to a label with at least one
// non-ASCII character (RFC 5891 4.4), or does not decode at all.
func asciiPunycode(label string) bool {
	if len(label) < 4 || !strings.EqualFold(label[:4], "xn--") {
		return false
	}
	u, err := profile.ToUnicode(label)
	return err != nil || isASCII(u)
}

func isASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] >= utf8.RuneSelf {
			return false
		}
	}
	return true
}
