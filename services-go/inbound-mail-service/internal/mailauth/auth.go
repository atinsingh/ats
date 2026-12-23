// Package mailauth records SPF, DKIM and DMARC results for a received message. The results are
// signals for the recruiter and for application-service: mail is never dropped because of them.
package mailauth

import (
	"bytes"
	"context"
	"net"
	"strings"
	"time"

	"blitiri.com.ar/go/spf"
	"github.com/emersion/go-msgauth/dkim"
	"github.com/emersion/go-msgauth/dmarc"
	"golang.org/x/net/idna"
	"golang.org/x/net/publicsuffix"
)

// Resolver is the DNS the checks use. net.DefaultResolver satisfies it; tests pass a fake.
type Resolver interface {
	LookupTXT(ctx context.Context, name string) ([]string, error)
	LookupMX(ctx context.Context, name string) ([]*net.MX, error)
	LookupIPAddr(ctx context.Context, host string) ([]net.IPAddr, error)
	LookupAddr(ctx context.Context, addr string) ([]string, error)
}

// Results uses the RFC 8601 words: pass, fail, softfail, neutral, none, temperror, permerror.
type Results struct {
	SPF        string `json:"spf"`
	DKIM       string `json:"dkim"`
	DKIMDomain string `json:"dkimDomain,omitempty"`
	DMARC      string `json:"dmarc"`
	// SPFDomain is the domain SPF checked: the MAIL FROM domain, or the HELO name for a null sender.
	SPFDomain string `json:"spfDomain,omitempty"`
	// Aligned is true only when an authenticated identity (SPF pass or a verified DKIM signature)
	// shares the From domain's organizational domain (relaxed alignment), whatever the DMARC record.
	Aligned bool `json:"aligned"`
}

// Input is what the SMTP session knows about one message.
type Input struct {
	Raw          []byte
	RemoteIP     net.IP
	Helo         string
	EnvelopeFrom string
	FromDomain   string // header From domain, IDNA-normalised
	FromInvalid  bool   // the From address could not be trusted for DMARC (see mailparse.FromDomain)
}

// MaxSignatures bounds DKIM work per message.
const MaxSignatures = 5

// Check runs all three. It never returns an error: a lookup problem becomes temperror.
func Check(ctx context.Context, r Resolver, in Input) Results {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	res := Results{SPF: "none", DKIM: "none", DMARC: "none"}
	lookupTXT := func(name string) ([]string, error) { return r.LookupTXT(ctx, name) }

	spfDomain := ""
	if in.RemoteIP != nil {
		sender := in.EnvelopeFrom
		if sender == "" {
			sender = "postmaster@" + in.Helo
		}
		_, d, _ := strings.Cut(sender, "@")
		spfDomain = normDomain(d)
		res.SPFDomain = spfDomain
		got, _ := spf.CheckHostWithSender(in.RemoteIP, in.Helo, sender, spf.WithResolver(r), spf.WithContext(ctx))
		res.SPF = string(got)
	}

	var dkimPassDomains []string
	verifs, err := dkim.VerifyWithOptions(bytes.NewReader(in.Raw), &dkim.VerifyOptions{LookupTXT: lookupTXT, MaxVerifications: MaxSignatures})
	if err != nil && len(verifs) == 0 {
		res.DKIM = "permerror"
	}
	for _, v := range verifs {
		switch {
		case v.Err == nil:
			dkimPassDomains = append(dkimPassDomains, normDomain(v.Domain))
		case dkim.IsTempFail(v.Err) && res.DKIM != "fail":
			res.DKIM = "temperror"
		default:
			res.DKIM = "fail"
		}
	}
	if len(dkimPassDomains) > 0 {
		res.DKIM = "pass"
		res.DKIMDomain = dkimPassDomains[0]
	}

	from := normDomain(in.FromDomain)
	// alignedWith says whether an authenticated identity matches the From domain under the given
	// modes. Aligned is only ever set from it below, once the policy's modes are known.
	alignedWith := func(dkimMode, spfMode dmarc.AlignmentMode) bool {
		if res.SPF == "pass" && alignedDomains(from, spfDomain, spfMode) {
			return true
		}
		for _, d := range dkimPassDomains {
			if alignedDomains(from, d, dkimMode) {
				return true
			}
		}
		return false
	}

	if in.FromInvalid {
		// A quoted or multi-'@' local part could point DMARC at a domain the sender controls.
		res.DMARC = "permerror"
		return res
	}
	if from == "" {
		res.DMARC = "permerror"
		return res
	}
	rec, policyDomain, derr := lookupDMARC(from, lookupTXT)
	switch {
	case derr == dmarc.ErrNoPolicy:
		// No policy to follow: relaxed alignment, RFC 7489's default.
		res.DMARC = "none"
		res.Aligned = alignedWith(dmarc.AlignmentRelaxed, dmarc.AlignmentRelaxed)
		return res
	case derr != nil && dmarc.IsTempFail(derr):
		// The policy is unknown, so its alignment modes are too: never aligned.
		res.DMARC = "temperror"
		return res
	case derr != nil:
		res.DMARC = "permerror"
		return res
	}
	_ = policyDomain
	// The domain owner's adkim/aspf (strict = exact domain); an absent tag means relaxed.
	aligned := alignedWith(rec.DKIMAlignment, rec.SPFAlignment)
	res.Aligned = aligned
	if aligned {
		res.DMARC = "pass"
	} else {
		res.DMARC = "fail"
	}
	return res
}

// lookupDMARC tries the From domain, then its organizational domain (RFC 7489 §6.6.3).
func lookupDMARC(from string, lookupTXT func(string) ([]string, error)) (*dmarc.Record, string, error) {
	opts := &dmarc.LookupOptions{LookupTXT: lookupTXT}
	rec, err := dmarc.LookupWithOptions(from, opts)
	if err != dmarc.ErrNoPolicy {
		return rec, from, err
	}
	org := orgDomain(from)
	if org == from {
		return nil, "", err
	}
	rec, err = dmarc.LookupWithOptions(org, opts)
	return rec, org, err
}

// normDomain lowercases, drops a trailing dot and converts to the IDNA ASCII form ("" if invalid).
func normDomain(d string) string {
	d = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(d), "."))
	if d == "" {
		return ""
	}
	ascii, err := idna.Lookup.ToASCII(d)
	if err != nil {
		return ""
	}
	return strings.ToLower(ascii)
}

func orgDomain(d string) string {
	if org, err := publicsuffix.EffectiveTLDPlusOne(d); err == nil {
		return org
	}
	return d
}

func alignedDomains(from, other string, mode dmarc.AlignmentMode) bool {
	if other == "" || from == "" {
		return false
	}
	if mode == dmarc.AlignmentStrict {
		return from == other
	}
	return orgDomain(from) == orgDomain(other)
}
