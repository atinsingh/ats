package ratelimit

import (
	"bufio"
	"fmt"
	"net"
	"strings"
	"testing"
	"time"
)

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func newClock() *clock { return &clock{t: time.Date(2026, 12, 23, 9, 0, 0, 0, time.UTC)} }

var ip1 = net.ParseIP("192.0.2.1")

func TestConcurrentLimitAndRelease(t *testing.T) {
	c := newClock()
	l := New(Limits{MaxConcurrent: 2}, c.now)
	r1, ok1 := l.OpenConn(ip1)
	r2, ok2 := l.OpenConn(ip1)
	if ok1 != OK || ok2 != OK {
		t.Fatal("first two refused")
	}
	if _, r := l.OpenConn(ip1); r != TooConcurrent {
		t.Fatalf("third: %q", r)
	}
	if _, r := l.OpenConn(net.ParseIP("192.0.2.2")); r != OK {
		t.Fatal("other IP refused")
	}
	r1()
	r1() // idempotent
	if rel, r := l.OpenConn(ip1); r != OK {
		t.Fatalf("after release: %q", r)
	} else {
		rel()
	}
	r2()
}

func TestConnectionsPerMinuteWindow(t *testing.T) {
	c := newClock()
	l := New(Limits{ConnsPerMinute: 3}, c.now)
	for i := 0; i < 3; i++ {
		rel, r := l.OpenConn(ip1)
		if r != OK {
			t.Fatalf("conn %d: %q", i, r)
		}
		rel()
	}
	if _, r := l.OpenConn(ip1); r != TooFrequent {
		t.Fatalf("4th: %q", r)
	}
	c.t = c.t.Add(61 * time.Second)
	if _, r := l.OpenConn(ip1); r != OK {
		t.Fatalf("next minute: %q", r)
	}
}

func TestMessagesPerHourWindow(t *testing.T) {
	c := newClock()
	l := New(Limits{MessagesPerHour: 2}, c.now)
	if !l.AllowMessage(ip1) || !l.AllowMessage(ip1) || l.AllowMessage(ip1) {
		t.Fatal("hourly limit not applied")
	}
	c.t = c.t.Add(59 * time.Minute)
	if l.AllowMessage(ip1) {
		t.Fatal("window ended early")
	}
	c.t = c.t.Add(2 * time.Minute)
	if !l.AllowMessage(ip1) {
		t.Fatal("new hour refused")
	}
}

func TestIPv6GroupedBySlash64(t *testing.T) {
	c := newClock()
	l := New(Limits{MessagesPerHour: 1}, c.now)
	if !l.AllowMessage(net.ParseIP("2001:db8:1:2::1")) {
		t.Fatal("first refused")
	}
	if l.AllowMessage(net.ParseIP("2001:db8:1:2:ffff::9")) {
		t.Fatal("same /64 counted separately")
	}
	if !l.AllowMessage(net.ParseIP("2001:db8:1:3::1")) {
		t.Fatal("other /64 refused")
	}
	if Key(net.ParseIP("2001:db8:1:2::1")) != "2001:db8:1:2::/64" || Key(net.ParseIP("::ffff:192.0.2.1")) != "192.0.2.1" {
		t.Fatal(Key(net.ParseIP("2001:db8:1:2::1")))
	}
}

func TestTrackedNetworksAreBounded(t *testing.T) {
	c := newClock()
	l := New(Limits{MessagesPerHour: 100, MaxTracked: 3}, c.now)
	for i := 1; i <= 10; i++ {
		c.t = c.t.Add(time.Second)
		if !l.AllowMessage(net.IPv4(198, 51, 100, byte(i))) {
			t.Fatalf("idle networks not evicted at %d", i)
		}
		if l.Tracked() > 3 {
			t.Fatalf("tracked %d", l.Tracked())
		}
	}
	// Busy networks are never evicted; with all slots busy a new network is refused.
	l2 := New(Limits{MaxTracked: 2}, c.now)
	l2.OpenConn(net.ParseIP("192.0.2.1"))
	l2.OpenConn(net.ParseIP("192.0.2.2"))
	if _, r := l2.OpenConn(net.ParseIP("192.0.2.3")); r != TooMany {
		t.Fatalf("got %q", r)
	}
}

func TestListenerRefusesWith421(t *testing.T) {
	base, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ln := &Listener{Listener: base, Limiter: New(Limits{MaxConcurrent: 1}, nil), Hostname: "mx.test"}
	defer ln.Close()
	accepted := make(chan net.Conn, 2)
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			accepted <- c
		}
	}()
	first, err := net.Dial("tcp", base.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()
	held := <-accepted
	second, err := net.Dial("tcp", base.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	_ = second.SetReadDeadline(time.Now().Add(3 * time.Second))
	line, _ := bufio.NewReader(second).ReadString('\n')
	if !strings.HasPrefix(line, "421 4.7.0") {
		t.Fatalf("got %q", line)
	}
	_ = held.Close() // releases the slot
	third, err := net.Dial("tcp", base.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer third.Close()
	select {
	case c := <-accepted:
		c.Close()
	case <-time.After(3 * time.Second):
		t.Fatal("slot not released on close")
	}
}

func TestGlobalConcurrentCap(t *testing.T) {
	l := New(Limits{MaxConnections: 2}, newClock().now)
	r1, _ := l.OpenConn(net.ParseIP("192.0.2.1"))
	_, ok := l.OpenConn(net.ParseIP("198.51.100.1"))
	if ok != OK {
		t.Fatal("second refused")
	}
	if _, r := l.OpenConn(net.ParseIP("203.0.113.1")); r != TooManyTotal {
		t.Fatalf("third: %q", r)
	}
	r1()
	if _, r := l.OpenConn(net.ParseIP("203.0.113.1")); r != OK {
		t.Fatalf("after release: %q", r)
	}
}

func TestIPv6AggregatesLimitSpreadAcrossSlash64s(t *testing.T) {
	c := newClock()
	// 1 per /64, 4 per /56, 16 per /48.
	l := New(Limits{MessagesPerHour: 1}, c.now)
	allowed := 0
	for i := 0; i < 8; i++ {
		// Eight /64s inside one /56.
		if l.AllowMessage(net.ParseIP(fmt.Sprintf("2001:db8:7:%x::1", i))) {
			allowed++
		}
	}
	if allowed != 4 {
		t.Fatalf("/56 allowed %d, want 4", allowed)
	}
}

func TestFloodInsideOneSlash48CannotEvictItsThrottle(t *testing.T) {
	c := newClock()
	l := New(Limits{MessagesPerHour: 1, MaxTracked: 40}, c.now)
	allowed := 0
	// 300 different /64s spread over many /56s of one /48: each /64 and /56 is fresh, the /48 is not.
	for i := 0; i < 300; i++ {
		c.t = c.t.Add(time.Second)
		ip := net.ParseIP(fmt.Sprintf("2001:db8:9:%02x%02x::1", i%256, i/256))
		if ip == nil {
			t.Fatal("bad test address")
		}
		if l.AllowMessage(ip) {
			allowed++
		}
		if l.Tracked() > 40 {
			t.Fatalf("tracked %d over cap", l.Tracked())
		}
	}
	if allowed != 16 {
		t.Fatalf("/48 allowed %d, want 16", allowed)
	}
	if !l.Has("2001:db8:9::/48") {
		t.Fatal("the throttled /48 was evicted")
	}
	// Its hour ends: it can be evicted and counting starts again.
	c.t = c.t.Add(time.Hour)
	if !l.AllowMessage(net.ParseIP("2001:db8:9:ffff::1")) {
		t.Fatal("new hour refused")
	}
}

func TestThrottledEntriesAreNotEvictedWhenTableIsFull(t *testing.T) {
	c := newClock()
	l := New(Limits{MessagesPerHour: 1, MaxTracked: 2}, c.now)
	l.AllowMessage(net.ParseIP("192.0.2.1")) // at its limit for the hour
	l.AllowMessage(net.ParseIP("192.0.2.2")) // at its limit too
	// The table is full of throttled entries: a newcomer is refused rather than evicting them.
	if l.AllowMessage(net.ParseIP("192.0.2.3")) {
		t.Fatal("newcomer evicted a throttled entry")
	}
	if l.AllowMessage(net.ParseIP("192.0.2.1")) {
		t.Fatal("throttle forgotten")
	}
}

func TestCyclingConnectionThrottleCannotResetMessageCount(t *testing.T) {
	c := newClock()
	l := New(Limits{ConnsPerMinute: 2, MessagesPerHour: 10, MaxTracked: 5}, c.now)
	attacker := net.ParseIP("192.0.2.66")
	sent := 0
	// For 50 minutes the attacker hits its per-minute connection throttle every minute, sends what
	// it can, and other networks churn the table to try to evict its entry.
	for minute := 0; minute < 50; minute++ {
		for i := 0; i < 3; i++ {
			if rel, r := l.OpenConn(attacker); r == OK {
				rel()
			}
		}
		for i := 0; i < 5; i++ {
			if l.AllowMessage(attacker) {
				sent++
			}
		}
		for n := 0; n < 10; n++ {
			l.AllowMessage(net.IPv4(198, 51, byte(minute), byte(n)))
		}
		c.t = c.t.Add(time.Minute)
	}
	if sent != 10 {
		t.Fatalf("attacker sent %d messages in under an hour, limit 10", sent)
	}
}

// Each IPv4 address below sits in its own /24, so it has two entries (/32 and /24).
func TestEntryBelowHalfLimitMayBeEvictedButHeavyOneIsKept(t *testing.T) {
	c := newClock()
	l := New(Limits{MessagesPerHour: 10, MaxTracked: 4}, c.now)
	light, heavy := net.ParseIP("10.1.0.1"), net.ParseIP("10.2.0.1")
	l.AllowMessage(light)
	for i := 0; i < 5; i++ {
		l.AllowMessage(heavy)
	}
	c.t = c.t.Add(time.Minute)
	if !l.AllowMessage(net.ParseIP("10.3.0.1")) {
		t.Fatal("light entries not evictable")
	}
	if l.Has("10.1.0.1") || !l.Has("10.2.0.1") {
		t.Fatal("wrong entry evicted")
	}
	for i := 4; i < 20; i++ {
		l.AllowMessage(net.IPv4(10, byte(i), 0, 1))
	}
	if !l.Has("10.2.0.1") {
		t.Fatal("a held heavy entry was evicted to make room")
	}
	for i := 0; i < 5; i++ {
		l.AllowMessage(heavy)
	}
	if l.AllowMessage(heavy) {
		t.Fatal("heavy entry's count was reset")
	}
}

func TestExpiredHeldEntryRejoinsAtFrontOthersAtBack(t *testing.T) {
	c := newClock()
	l := New(Limits{ConnsPerMinute: 1, MessagesPerHour: 100, MaxTracked: 6, IPv4Factor24: 1}, c.now)
	a, b := net.ParseIP("10.1.0.1"), net.ParseIP("10.2.0.1")
	rel, _ := l.OpenConn(a) // a (and its /24): at the per-minute limit, held one minute
	rel()
	c.t = c.t.Add(30 * time.Second)
	l.AllowMessage(b) // b: idle, last used now
	c.t = c.t.Add(31 * time.Second)
	// a's hold ended but its hour window is live: it rejoins behind b, so b goes first.
	l.AllowMessage(net.ParseIP("10.3.0.1"))
	l.AllowMessage(net.ParseIP("10.4.0.1"))
	if l.Has("10.2.0.1") || !l.Has("10.1.0.1") {
		t.Fatalf("eviction order: a=%v b=%v", l.Has("10.1.0.1"), l.Has("10.2.0.1"))
	}
}

func rcpts(n int, prefix string) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("%s%d@reply.agency.example", prefix, i)
	}
	return out
}

func TestVerdictsAndGoodStanding(t *testing.T) {
	c := newClock()
	l := New(Limits{FailedRcptsPerHour: 3, GoodMaxFailedRcptsPerHour: 100, GoodMinValidRatio: 0.1}, c.now)
	bad, relay := net.ParseIP("192.0.2.1"), net.ParseIP("198.51.100.1")
	for i := 0; i < 3; i++ {
		if v := l.RcptVerdict(bad); v != Normal {
			t.Fatalf("verdict %v after %d", v, i)
		}
		l.FailedRcpt(bad, 1)
	}
	if l.RcptVerdict(bad) != Blocked {
		t.Fatal("unknown network over the ceiling not blocked")
	}
	l.Delivered(relay, rcpts(1, "ok"))
	l.FailedRcpt(relay, 3)
	if l.RcptVerdict(relay) != Deferred || !l.Good(relay) {
		t.Fatal("good relay not deferred")
	}
	l.FailedRcpt(relay, 6) // 1 valid of 10: exactly 10%
	if !l.Good(relay) {
		t.Fatal("lost standing at 10%")
	}
	l.FailedRcpt(relay, 1)
	if l.Good(relay) || l.RcptVerdict(relay) != Blocked {
		t.Fatal("ratio below 10% kept good standing")
	}
	c.t = c.t.Add(GoodFor)
	l.Delivered(relay, rcpts(1, "late"))
	c.t = c.t.Add(GoodFor)
	if l.Good(relay) {
		t.Fatal("standing outlived 7 days without a delivery")
	}
}

func TestOldDeliveriesCannotCoverALaterBurst(t *testing.T) {
	c := newClock()
	l := New(Limits{FailedRcptsPerHour: 5, GoodMinValidRatio: 0.1}, c.now)
	relay := net.ParseIP("198.51.100.7")
	l.Delivered(relay, rcpts(200, "banked")) // a big bank of valid recipients
	c.t = c.t.Add(25 * time.Hour)            // outside the 24h window, inside 7 days
	l.Delivered(relay, rcpts(1, "today"))
	l.FailedRcpt(relay, 10) // 1 valid of 11 in the window: under 10%
	if l.Good(relay) {
		t.Fatal("deliveries older than the window covered a burst")
	}
}

func TestRepeatDeliveriesToOneAddressBuildNoCredit(t *testing.T) {
	c := newClock()
	l := New(Limits{FailedRcptsPerHour: 5, GoodMinValidRatio: 0.1}, c.now)
	relay := net.ParseIP("198.51.100.8")
	for i := 0; i < 100; i++ {
		l.Delivered(relay, []string{"same@reply.agency.example"})
		c.t = c.t.Add(time.Minute)
	}
	l.FailedRcpt(relay, 10) // 1 distinct valid of 11
	if l.Good(relay) {
		t.Fatal("repeat deliveries to one address built credit")
	}
}

func TestGoodNetworkOverTheAbsoluteCeilingIsBlocked(t *testing.T) {
	l := New(Limits{FailedRcptsPerHour: 2, GoodMaxFailedRcptsPerHour: 6, GoodMinValidRatio: 0.01}, newClock().now)
	relay := net.ParseIP("198.51.100.9")
	l.Delivered(relay, rcpts(500, "v"))
	l.FailedRcpt(relay, 5)
	if l.RcptVerdict(relay) != Deferred {
		t.Fatal("good relay below the absolute ceiling not deferred")
	}
	l.FailedRcpt(relay, 1)
	if !l.Good(relay) || l.RcptVerdict(relay) != Blocked {
		t.Fatal("good relay over the absolute ceiling not blocked")
	}
}

func TestScopedCountersOnlyForGoodNetworks(t *testing.T) {
	l := New(Limits{MessagesPerDomainPerHour: 1}, newClock().now)
	plain, good := net.ParseIP("192.0.2.1"), net.ParseIP("198.51.100.1")
	l.Delivered(good, rcpts(1, "g"))
	for i := 0; i < 3; i++ {
		if !l.AllowDomainMessage(plain, "reply.agency.example") {
			t.Fatal("scoped limit applied to a network without good standing")
		}
	}
	if !l.AllowDomainMessage(good, "reply.agency.example") || l.AllowDomainMessage(good, "reply.agency.example") {
		t.Fatal("scoped limit not applied to the good network")
	}
	if l.ScopedTracked() != 2 {
		t.Fatalf("scoped entries %d, want the good network's two levels", l.ScopedTracked())
	}
}

func TestSlash24AndSlash48TakeAtMostTheirShare(t *testing.T) {
	// Generous per-network values and factors: the global quarter must still win.
	l := New(Limits{MaxConcurrent: 100, MaxDataPerNetwork: 100, MaxConnections: 40, MaxConcurrentData: 8,
		DataByteBudget: 4000, IPv4Factor24: 50, IPv6Factor48: 50}, nil)
	conns, data, bytes := 0, 0, int64(0)
	for i := 0; i < 50; i++ {
		ip := net.IPv4(203, 0, 113, byte(i+1))
		if _, r := l.OpenConn(ip); r == OK {
			conns++
		}
		if _, ok := l.AcquireData(ip); ok {
			data++
			if l.TakeBytes(ip, 300) {
				bytes += 300
			}
		}
	}
	if conns != 10 || data != 2 || bytes != 600 {
		t.Fatalf("/24 got conns=%d data=%d bytes=%d, want 10, 2, 600 (a quarter of 40, 8, 4000 rounded to messages)", conns, data, bytes)
	}
	v6conns := 0
	for i := 0; i < 50; i++ {
		if _, r := l.OpenConn(net.ParseIP(fmt.Sprintf("2001:db8:5:%x::1", i))); r == OK {
			v6conns++
		}
	}
	if v6conns != 10 {
		t.Fatalf("/48 got %d connections, want 10", v6conns)
	}
}

func TestRandomRecipientDomainsShareOneBucketAndCannotEvictNetworkCounters(t *testing.T) {
	c := newClock()
	l := New(Limits{MessagesPerDomainPerHour: 3, MessagesPerHour: 1, MaxTracked: 4, MaxScoped: 6}, c.now)
	attacker := net.ParseIP("192.0.2.9")
	l.Delivered(attacker, rcpts(1, "a")) // scoped counters apply to good-standing networks
	victim := net.ParseIP("198.51.100.9")
	l.AllowMessage(victim) // victim at its hourly message limit (1)
	l.ConfirmDomain("reply.agency.example")
	allowed := 0
	for i := 0; i < 200; i++ {
		if l.AllowDomainMessage(attacker, fmt.Sprintf("x%d.random.example", i)) {
			allowed++
		}
	}
	if allowed != 3 {
		t.Fatalf("random domains got %d messages, want the shared bucket's 3", allowed)
	}
	if l.ScopedTracked() > 6 || l.Tracked() > 4 {
		t.Fatalf("tables grew: scoped=%d nets=%d", l.ScopedTracked(), l.Tracked())
	}
	if !l.Has("198.51.100.9") || l.AllowMessage(victim) {
		t.Fatal("scoped keys evicted or reset a network counter")
	}
	// A confirmed domain has its own counter.
	for i := 0; i < 3; i++ {
		if !l.AllowDomainMessage(attacker, "reply.agency.example") {
			t.Fatalf("confirmed domain refused at %d", i)
		}
	}
	if l.AllowDomainMessage(attacker, "reply.agency.example") {
		t.Fatal("confirmed domain over its limit")
	}
}

func TestDataSlotsAndBytesPerNetwork(t *testing.T) {
	l := New(Limits{MaxDataPerNetwork: 2, DataByteBudget: 400, MaxTracked: 6}, newClock().now)
	r1, ok1 := l.AcquireData(ip1)
	_, ok2 := l.AcquireData(ip1)
	if !ok1 || !ok2 {
		t.Fatal("first two refused")
	}
	if _, ok := l.AcquireData(ip1); ok {
		t.Fatal("third data slot granted")
	}
	if !l.TakeBytes(ip1, 100) || l.TakeBytes(ip1, 1) {
		t.Fatal("byte share is a quarter of 400")
	}
	for i := 0; i < 10; i++ {
		l.AllowMessage(net.IPv4(10, byte(i), 0, 1))
	}
	if !l.Has("192.0.2.1") {
		t.Fatal("entry with a body in flight evicted")
	}
	l.ReleaseBytes(ip1, 100)
	r1()
	r1()
	if _, ok := l.AcquireData(ip1); !ok || !l.TakeBytes(ip1, 100) {
		t.Fatal("released slot or bytes not reusable")
	}
}
