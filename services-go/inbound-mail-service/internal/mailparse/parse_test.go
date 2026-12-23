package mailparse

import (
	"errors"
	"strings"
	"testing"
	"unicode"
)

func crlf(s string) []byte { return []byte(strings.ReplaceAll(s, "\n", "\r\n")) }

func TestPlainReply(t *testing.T) {
	m, err := Parse(crlf(`From: Dana Client <Dana@Client.example>
To: s-abc@reply.agency.example
Cc: boss@client.example
Subject: Re: Candidate for Senior Accountant
Message-ID: <reply-1@client.example>
In-Reply-To: <out-1@reply.agency.example>
References: <root@reply.agency.example> <out-1@reply.agency.example>
Date: Tue, 22 Dec 2026 10:00:00 +0000
Content-Type: text/plain; charset=utf-8

Yes please, we'd like to interview them on Thursday.
`), DefaultLimits)
	if err != nil {
		t.Fatal(err)
	}
	if m.FromAddress != "dana@client.example" || m.FromName != "Dana Client" {
		t.Fatalf("from: %q %q", m.FromAddress, m.FromName)
	}
	if m.MessageID != "<reply-1@client.example>" || m.InReplyTo != "<out-1@reply.agency.example>" {
		t.Fatalf("ids: %q %q", m.MessageID, m.InReplyTo)
	}
	if len(m.References) != 2 || m.References[1] != "<out-1@reply.agency.example>" {
		t.Fatalf("refs: %v", m.References)
	}
	if len(m.Cc) != 1 || m.Cc[0] != "boss@client.example" {
		t.Fatalf("cc: %v", m.Cc)
	}
	if !strings.Contains(m.TextBody, "interview them on Thursday") || m.AutoSubmitted || m.Report {
		t.Fatalf("body %q auto=%v report=%v", m.TextBody, m.AutoSubmitted, m.Report)
	}
	if m.Date == nil || m.Date.Year() != 2026 || len(m.RawSHA256) != 64 {
		t.Fatalf("date/hash: %v %q", m.Date, m.RawSHA256)
	}
}

func TestHTMLOnlyBodyBecomesText(t *testing.T) {
	m, err := Parse(crlf(`From: a@client.example
Subject: Re: x
Content-Type: text/html; charset=utf-8

<html><head><title>t</title><style>p{color:red}</style></head><body><p>We will <b>pass</b> &amp; thanks.</p>
<script>alert(1)</script><a href="http://169.254.169.254/latest">click</a><br>Regards</body></html>
`), DefaultLimits)
	if err != nil {
		t.Fatal(err)
	}
	want := "We will pass & thanks.\n\nclick\nRegards"
	if m.TextBody != want {
		t.Fatalf("got %q want %q", m.TextBody, want)
	}
}

func TestNestedMultipartPrefersPlainAndListsAttachments(t *testing.T) {
	m, err := Parse(crlf(`From: a@client.example
Subject: Re: shortlist
Content-Type: multipart/mixed; boundary="outer"

--outer
Content-Type: multipart/alternative; boundary="inner"

--inner
Content-Type: text/plain

Plain words here.
--inner
Content-Type: text/html

<p>HTML words here.</p>
--inner--
--outer
Content-Type: application/zip; name="cv.zip"
Content-Disposition: attachment; filename="cv.zip"
Content-Transfer-Encoding: base64

UEsDBAoAAAAAAA==
--outer--
`), DefaultLimits)
	if err != nil {
		t.Fatal(err)
	}
	if m.TextBody != "Plain words here." {
		t.Fatalf("body %q", m.TextBody)
	}
	if len(m.Attachments) != 1 || m.Attachments[0].Filename != "cv.zip" || m.Attachments[0].ContentType != "application/zip" || m.Attachments[0].Size != 10 {
		t.Fatalf("attachments %+v", m.Attachments)
	}
}

func TestDeepNestingAndManyPartsAreCut(t *testing.T) {
	var b strings.Builder
	b.WriteString("From: a@client.example\nSubject: deep\nContent-Type: multipart/mixed; boundary=\"b0\"\n\n")
	depth := 15
	for i := 0; i < depth; i++ {
		b.WriteString("--b" + itoa(i) + "\nContent-Type: multipart/mixed; boundary=\"b" + itoa(i+1) + "\"\n\n")
	}
	b.WriteString("--b" + itoa(depth) + "\nContent-Type: text/plain\n\ntoo deep\n--b" + itoa(depth) + "--\n")
	for i := depth - 1; i >= 0; i-- {
		b.WriteString("--b" + itoa(i) + "--\n")
	}
	m, err := Parse(crlf(b.String()), DefaultLimits)
	if err != nil {
		t.Fatal(err)
	}
	if !m.Truncated || strings.Contains(m.TextBody, "too deep") {
		t.Fatalf("expected cut at depth, body=%q truncated=%v", m.TextBody, m.Truncated)
	}

	var many strings.Builder
	many.WriteString("From: a@client.example\nSubject: many\nContent-Type: multipart/mixed; boundary=\"x\"\n\n")
	for i := 0; i < 150; i++ {
		many.WriteString("--x\nContent-Type: application/octet-stream\nContent-Disposition: attachment; filename=\"f.bin\"\n\nAAAA\n")
	}
	many.WriteString("--x--\n")
	m, err = Parse(crlf(many.String()), DefaultLimits)
	if err != nil {
		t.Fatal(err)
	}
	if !m.Truncated || len(m.Attachments) >= 100 {
		t.Fatalf("parts not capped: %d truncated=%v", len(m.Attachments), m.Truncated)
	}
}

func TestOversizedTextIsCapped(t *testing.T) {
	lim := DefaultLimits
	lim.MaxTextChars = 50
	m, err := Parse(crlf("From: a@client.example\nSubject: big\nContent-Type: text/plain\n\n"+strings.Repeat("word ", 1000)+"\n"), lim)
	if err != nil {
		t.Fatal(err)
	}
	if len([]rune(m.TextBody)) != 50 || !m.Truncated {
		t.Fatalf("len=%d truncated=%v", len([]rune(m.TextBody)), m.Truncated)
	}
}

func TestAutomaticMailRules(t *testing.T) {
	auto := map[string]string{
		"auto-submitted": "Auto-Submitted: auto-replied\n",
		"bulk":           "Precedence: bulk\n",
		"junk":           "Precedence: junk\n",
		"auto_reply":     "Precedence: auto_reply\n",
	}
	for name, hdr := range auto {
		m, err := Parse(crlf("From: a@client.example\nSubject: Re: x\n"+hdr+"Content-Type: text/plain\n\nI am away.\n"), DefaultLimits)
		if err != nil || !m.AutoSubmitted {
			t.Fatalf("%s: not automatic (%v)", name, err)
		}
	}
	// Only the rules above count: a group reply, vendor headers and subjects do not.
	human := map[string]string{
		"google groups":   "Precedence: list\nList-Id: <hiring.client.example>\n",
		"auto-submit no":  "Auto-Submitted: no\n",
		"x-autoreply":     "X-Autoreply: yes\n",
		"x-autorespond":   "X-Autorespond: yes\n",
		"exchange header": "X-Auto-Response-Suppress: All\n",
		"ooo subject":     "",
	}
	for name, hdr := range human {
		subject := "Re: x"
		if name == "ooo subject" {
			subject = "Automatic reply: Candidate"
		}
		m, err := Parse(crlf("From: a@client.example\nSubject: "+subject+"\n"+hdr+"Content-Type: text/plain\n\nInterview please.\n"), DefaultLimits)
		if err != nil || m.AutoSubmitted {
			t.Fatalf("%s: flagged as automatic (%v)", name, err)
		}
	}
}

func dsn(reportType, status string) string {
	return "From: MAILER-DAEMON@mx.client.example\nSubject: Delivery Status Notification\n" +
		"Content-Type: multipart/report; report-type=" + reportType + "; boundary=\"r\"\n\n" +
		"--r\nContent-Type: text/plain\n\nAbout your message.\n" +
		"--r\nContent-Type: message/delivery-status\n\n" + status +
		"--r\nContent-Type: text/rfc822-headers\n\nMessage-ID: <out-42@reply.agency.example>\n\n--r--\n"
}

func TestDSNActions(t *testing.T) {
	perMessage := "Reporting-MTA: dns; mx.client.example\n\n"
	cases := map[string]struct{ status, want string }{
		"failed among others": {perMessage + "Final-Recipient: rfc822; a@client.example\nAction: delayed\n\nFinal-Recipient: rfc822; b@client.example\nAction: Failed\nStatus: 5.1.1\n", "failed"},
		"delayed":             {perMessage + "Final-Recipient: rfc822; a@client.example\nAction: delayed (will retry)\nStatus: 4.4.1\n", "delayed"},
		"delivered":           {perMessage + "Final-Recipient: rfc822; a@client.example\nAction: delivered\n", "delivered"},
		"unknown action":      {perMessage + "Final-Recipient: rfc822; a@client.example\nAction: exploded\n", ""},
	}
	for name, c := range cases {
		m, err := Parse(crlf(dsn("delivery-status", c.status)), DefaultLimits)
		if err != nil || m.DSNAction != c.want || !m.Report || !m.AutoSubmitted {
			t.Fatalf("%s: action=%q report=%v err=%v", name, m.DSNAction, m.Report, err)
		}
	}
	// An MDN is a report but carries no delivery action.
	mdn := strings.Replace(dsn("disposition-notification", "Action: failed\n"), "message/delivery-status", "message/disposition-notification", 1)
	if m, err := Parse(crlf(mdn), DefaultLimits); err != nil || m.DSNAction != "" || !m.Report {
		t.Fatalf("mdn: %q %v", m.DSNAction, err)
	}
	// A delivery-status part outside a delivery-status report is ignored.
	if m, _ := Parse(crlf(dsn("disposition-notification", "Action: failed\n")), DefaultLimits); m.DSNAction != "" {
		t.Fatalf("wrong report-type gave %q", m.DSNAction)
	}
	// A plain message claiming to be a bounce gives none.
	fake := "From: MAILER-DAEMON@mx.client.example\nSubject: Undelivered Mail\nContent-Type: text/plain\n\nAction: failed\nStatus: 5.1.1\n"
	if m, _ := Parse(crlf(fake), DefaultLimits); m.DSNAction != "" || m.Report {
		t.Fatalf("plain text claimed a DSN: %q", m.DSNAction)
	}
}

func TestBounceIsDetected(t *testing.T) {
	m, err := Parse(crlf(`From: Mail Delivery System <MAILER-DAEMON@mx.client.example>
Subject: Undelivered Mail Returned to Sender
Content-Type: multipart/report; report-type=delivery-status; boundary="r"

--r
Content-Type: text/plain

The mail could not be delivered.
--r
Content-Type: message/delivery-status

Reporting-MTA: dns; mx.client.example
Action: failed
--r--
`), DefaultLimits)
	if err != nil {
		t.Fatal(err)
	}
	if !m.Report || !IsBounceSender("bounces@x.example", m.FromAddress) {
		t.Fatalf("report=%v", m.Report)
	}
	if !IsBounceSender("", "dana@client.example") || IsBounceSender("dana@client.example", "dana@client.example") {
		t.Fatal("null sender rule")
	}
}

func TestMalformedHeader(t *testing.T) {
	if _, err := Parse([]byte("this is not a header line without colon\r\n\r\nbody"), DefaultLimits); err == nil {
		t.Fatal("expected error")
	}
}

func itoa(i int) string {
	return strings.TrimSpace(strings.Repeat(" ", 0) + string(rune('a'+i)))
}

func TestRepeatedSingleFieldsAreMalformed(t *testing.T) {
	for _, k := range []string{"From: b@client.example", "Subject: other", "Date: Wed, 23 Dec 2026 10:00:00 +0000",
		"Message-ID: <x@y>", "In-Reply-To: <a@b>", "References: <a@b>", "To: z@client.example", "Cc: z@client.example"} {
		head := "From: a@client.example\nTo: s-abc@reply.agency.example\nCc: c@client.example\nSubject: Re: x\n" +
			"Date: Tue, 22 Dec 2026 10:00:00 +0000\nMessage-ID: <m@client.example>\nIn-Reply-To: <o@r>\nReferences: <o@r>\n"
		if _, err := Parse(crlf(head+k+"\n\nbody\n"), DefaultLimits); !errors.Is(err, ErrMalformed) {
			t.Fatalf("%q twice accepted: %v", k, err)
		}
	}
	if _, err := Parse(crlf("From: a@client.example, b@evil.example\nSubject: x\n\nbody\n"), DefaultLimits); !errors.Is(err, ErrMalformed) {
		t.Fatalf("two From addresses accepted: %v", err)
	}
	if _, err := Parse(crlf("Subject: x\n\nbody\n"), DefaultLimits); !errors.Is(err, ErrMalformed) {
		t.Fatalf("missing From accepted: %v", err)
	}
}

func TestFromDomain(t *testing.T) {
	cases := map[string]struct {
		domain  string
		invalid bool
	}{
		"dana@client.example":              {"client.example", false},
		"dana@Bücher.example":              {"xn--bcher-kva.example", false},
		"boss@client.example@evil.example": {"", true},
		"\"boss\"@evil.example":            {"", true},
		"dana@localhost":                   {"", true},
		"dana@bad_host!.example":           {"", true},
		"nodomain":                         {"", true},
	}
	for in, want := range cases {
		d, bad := FromDomain(in)
		if d != want.domain || bad != want.invalid {
			t.Fatalf("%q: got %q %v", in, d, bad)
		}
	}
	m, err := Parse(crlf("From: \"boss@client.example\"@evil.example\nSubject: x\n\nbody\n"), DefaultLimits)
	if err != nil || !m.FromInvalid || m.FromDomain != "" {
		t.Fatalf("quoted local part: %+v %v", m, err)
	}
}

func TestFromAddressIsPostedWithTheDMARCDomain(t *testing.T) {
	m, err := Parse(crlf("From: Dana <Dana@Straße.de>\nSubject: x\n\nbody\n"), DefaultLimits)
	if err != nil || m.FromAddress != "dana@xn--strae-oqa.de" || m.FromDomain != "xn--strae-oqa.de" || m.FromInvalid {
		t.Fatalf("%q %q %v %v", m.FromAddress, m.FromDomain, m.FromInvalid, err)
	}
}

func TestControlCharactersAreStripped(t *testing.T) {
	raw := "From: =?utf-8?q?Dana=00_Client?= <dana@client.example>\r\nSubject: =?utf-8?q?Re:=00_x=07y?=\r\n" +
		"Message-ID: <id@client.example>\r\n\r\nline1\x00 with\tNUL\x01\x7f\r\nline2\u0085 end\r\n"
	m, err := Parse([]byte(raw), DefaultLimits)
	if err != nil {
		t.Fatal(err)
	}
	for name, v := range map[string]string{"body": m.TextBody, "subject": m.Subject, "name": m.FromName, "id": m.MessageID} {
		for _, r := range v {
			if r != '\t' && r != '\n' && r != '\r' && unicode.IsControl(r) {
				t.Fatalf("%s keeps control %U: %q", name, r, v)
			}
		}
	}
	if m.Subject != "Re: xy" || m.FromName != "Dana Client" || !strings.Contains(m.TextBody, "line1 with\tNUL") || !strings.Contains(m.TextBody, "\r\nline2 end") {
		t.Fatalf("subject=%q name=%q body=%q", m.Subject, m.FromName, m.TextBody)
	}
	if strings.ContainsAny(CleanLine("a\r\nb\tc"), "\r\n\t") {
		t.Fatal("CleanLine kept line breaks")
	}
}
