package recipients

import (
	"context"
	"errors"
	"testing"
	"time"
)

type countingLookup struct {
	calls  map[string]int
	accept map[string]bool
	fail   bool
}

func (l *countingLookup) Accepts(_ context.Context, a string) (bool, error) {
	l.calls[a]++
	if l.fail {
		return false, errors.New("down")
	}
	return l.accept[a], nil
}

func TestCachesBothAnswersAndExpires(t *testing.T) {
	l := &countingLookup{calls: map[string]int{}, accept: map[string]bool{"s-abc@reply.agency.example": true}}
	c := New(l, 5*time.Minute)
	now := time.Date(2026, 12, 23, 9, 0, 0, 0, time.UTC)
	c.now = func() time.Time { return now }
	ctx := context.Background()

	for i := 0; i < 3; i++ {
		if ok, err := c.Accepts(ctx, "S-ABC@reply.agency.example"); !ok || err != nil {
			t.Fatalf("accept: %v %v", ok, err)
		}
		if ok, _ := c.Accepts(ctx, "nobody@reply.agency.example"); ok {
			t.Fatal("unknown accepted")
		}
	}
	if l.calls["s-abc@reply.agency.example"] != 1 || l.calls["nobody@reply.agency.example"] != 1 {
		t.Fatalf("calls %v", l.calls)
	}
	now = now.Add(61 * time.Second) // past negative TTL (1m), within positive (5m)
	c.Accepts(ctx, "s-abc@reply.agency.example")
	c.Accepts(ctx, "nobody@reply.agency.example")
	if l.calls["s-abc@reply.agency.example"] != 1 || l.calls["nobody@reply.agency.example"] != 2 {
		t.Fatalf("after 61s %v", l.calls)
	}
	now = now.Add(5 * time.Minute)
	c.Accepts(ctx, "s-abc@reply.agency.example")
	if l.calls["s-abc@reply.agency.example"] != 2 {
		t.Fatalf("positive did not expire %v", l.calls)
	}
}

func TestFailuresAreNotCached(t *testing.T) {
	l := &countingLookup{calls: map[string]int{}, fail: true}
	c := New(l, time.Minute)
	for i := 0; i < 2; i++ {
		if _, err := c.Accepts(context.Background(), "x@reply.agency.example"); err == nil {
			t.Fatal("expected error")
		}
	}
	if l.calls["x@reply.agency.example"] != 2 {
		t.Fatalf("calls %v", l.calls)
	}
}
