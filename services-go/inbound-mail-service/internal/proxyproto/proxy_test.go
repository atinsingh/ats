package proxyproto

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"net"
	"strings"
	"testing"
	"time"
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

// handshake runs Handshake against bytes a "proxy" writes, returning the client address and the
// first application line read after the header.
func handshake(t *testing.T, in []byte) (string, string, error) {
	t.Helper()
	client, server := net.Pipe()
	defer client.Close()
	go func() { _, _ = client.Write(in) }()
	c, err := Handshake(server, 300*time.Millisecond)
	if err != nil {
		server.Close()
		return "", "", err
	}
	defer c.Close()
	line := ""
	if bytes.Contains(in, []byte("EHLO")) {
		line, _ = bufio.NewReader(c).ReadString('\n')
	}
	return c.RemoteAddr().String(), line, nil
}

func TestHandshake(t *testing.T) {
	v6 := make([]byte, 36)
	copy(v6, net.ParseIP("2001:db8::9"))
	binary.BigEndian.PutUint16(v6[32:34], 7)
	good := map[string][]byte{
		"203.0.113.7:4000":   []byte("PROXY TCP4 203.0.113.7 192.0.2.1 4000 25\r\nEHLO x\r\n"),
		"[2001:db8::7]:4001": []byte("PROXY TCP6 2001:db8::7 2001:db8::1 4001 25\r\n"),
		"198.51.100.4:5000":  append(v2TCP4("198.51.100.4", 5000), []byte("EHLO x\r\n")...),
		"[2001:db8::9]:7":    v2(1, 0x21, v6),
	}
	for want, in := range good {
		addr, line, err := handshake(t, in)
		if err != nil || addr != want {
			t.Fatalf("%q: %v %v", want, addr, err)
		}
		if bytes.Contains(in, []byte("EHLO")) && line != "EHLO x\r\n" {
			t.Fatalf("%q: bytes after the header lost: %q", want, line)
		}
	}
	bad := [][]byte{
		[]byte("EHLO x\r\n"),        // no header
		{},                          // nothing sent: header deadline
		[]byte("PROXY UNKNOWN\r\n"), // no client address
		[]byte("PROXY TCP4 203.0.113.7 192.0.2.1 4000\r\n"),
		[]byte("PROXY TCP4 2001:db8::1 192.0.2.1 4000 25\r\n"),
		[]byte("PROXY TCP4 203.0.113.7 192.0.2.1 99999 25\r\n"),
		[]byte("PROXY TCP4 " + strings.Repeat("1", 120) + "\r\n"),
		v2(0, 0x11, make([]byte, 12)), // LOCAL
		v2(1, 0x12, make([]byte, 12)), // UDP
		v2(1, 0x11, make([]byte, 4)),  // short
		append([]byte("\r\n\r\n\x00\r\nQUIX\n"), 0x21, 0x11, 0, 0),
	}
	for i, in := range bad {
		start := time.Now()
		if addr, _, err := handshake(t, in); err == nil {
			t.Fatalf("bad[%d] accepted as %s", i, addr)
		}
		if time.Since(start) > 2*time.Second {
			t.Fatalf("bad[%d] not bounded by the header deadline", i)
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
