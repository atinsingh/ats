package proxyproto

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"net"
	"strings"
	"testing"
)

func v2(cmd, fam byte, body []byte) []byte {
	out := append([]byte(nil), v2Sig...)
	out = append(out, 0x20|cmd, fam, 0, 0)
	binary.BigEndian.PutUint16(out[14:16], uint16(len(body)))
	return append(out, body...)
}

func v2TCP4(src string, port uint16) []byte {
	body := make([]byte, 12)
	copy(body[0:4], net.ParseIP(src).To4())
	copy(body[4:8], net.ParseIP("192.0.2.99").To4())
	binary.BigEndian.PutUint16(body[8:10], port)
	binary.BigEndian.PutUint16(body[10:12], 25)
	return v2(1, 0x11, body)
}

func TestReadHeader(t *testing.T) {
	good := map[string][]byte{
		"203.0.113.7:4000":   []byte("PROXY TCP4 203.0.113.7 192.0.2.1 4000 25\r\nEHLO x\r\n"),
		"[2001:db8::7]:4001": []byte("PROXY TCP6 2001:db8::7 2001:db8::1 4001 25\r\n"),
		"198.51.100.4:5000":  append(v2TCP4("198.51.100.4", 5000), []byte("EHLO x\r\n")...),
	}
	for want, in := range good {
		br := bufio.NewReader(bytes.NewReader(in))
		a, err := ReadHeader(br)
		if err != nil || a.String() != want {
			t.Fatalf("%q: %v %v", want, a, err)
		}
	}
	v6 := make([]byte, 36)
	copy(v6, net.ParseIP("2001:db8::9"))
	binary.BigEndian.PutUint16(v6[32:34], 7)
	if a, err := ReadHeader(bufio.NewReader(bytes.NewReader(v2(1, 0x21, v6)))); err != nil || a.String() != "[2001:db8::9]:7" {
		t.Fatalf("v2 tcp6: %v %v", a, err)
	}
	// The bytes after the header are left for SMTP.
	br := bufio.NewReader(bytes.NewReader(good["203.0.113.7:4000"]))
	_, _ = ReadHeader(br)
	if rest, _ := br.ReadString('\n'); rest != "EHLO x\r\n" {
		t.Fatalf("rest %q", rest)
	}

	bad := [][]byte{
		[]byte("EHLO x\r\n"),
		[]byte("PROXY UNKNOWN\r\n"),
		[]byte("PROXY TCP4 203.0.113.7 192.0.2.1 4000\r\n"),
		[]byte("PROXY TCP4 2001:db8::1 192.0.2.1 4000 25\r\n"),
		[]byte("PROXY TCP4 203.0.113.7 192.0.2.1 99999 25\r\n"),
		[]byte("PROXY TCP4 203.0.113.7 192.0.2.1 4000 25\n"),
		[]byte("PROXY TCP4 " + strings.Repeat("1", 120) + "\r\n"),
		v2(0, 0x11, make([]byte, 12)), // LOCAL
		v2(1, 0x31, make([]byte, 216)),
		v2(1, 0x11, make([]byte, 4)),
		append([]byte("\r\n\r\n\x00\r\nQUIX\n"), 0x21, 0x11, 0, 0),
		{},
	}
	for i, in := range bad {
		if _, err := ReadHeader(bufio.NewReader(bytes.NewReader(in))); err == nil {
			t.Fatalf("bad[%d] accepted", i)
		}
	}
}

func TestParseCIDRs(t *testing.T) {
	n, err := ParseCIDRs(" 10.0.0.0/8, 192.0.2.5 ,2001:db8::/32,")
	if err != nil || len(n) != 3 || !n[1].Contains(net.ParseIP("192.0.2.5")) || n[1].Contains(net.ParseIP("192.0.2.6")) {
		t.Fatalf("%v %v", n, err)
	}
	if n, err := ParseCIDRs(""); err != nil || len(n) != 0 {
		t.Fatal("empty")
	}
	if _, err := ParseCIDRs("10.0.0.0/33"); err == nil {
		t.Fatal("bad accepted")
	}
}

func TestLooksLikeProxy(t *testing.T) {
	for in, want := range map[string]verdict{"": maybe, "P": maybe, "PROXY ": yes, "PROXY TCP4": yes, "EHLO": no, "PRX": no, "\r\n\r\n": maybe, "\r\nQ": no} {
		if got := looksLikeProxy([]byte(in)); got != want {
			t.Fatalf("%q: %v", in, got)
		}
	}
	if looksLikeProxy(v2Sig) != yes {
		t.Fatal("v2 sig")
	}
}
