// Package recipients caches application-service's answer to "do we accept mail for this address?".
// Accepted and unknown answers are both cached; a failed lookup is never cached, so the next
// attempt asks again (and the sender is told to retry meanwhile).
package recipients

import (
	"context"
	"strings"
	"sync"
	"time"
)

// Lookup is the uncached question.
type Lookup interface {
	Accepts(ctx context.Context, address string) (bool, error)
}

type entry struct {
	accept bool
	until  time.Time
}

// Cache wraps a Lookup.
type Cache struct {
	lookup      Lookup
	positiveTTL time.Duration
	negativeTTL time.Duration
	maxEntries  int
	now         func() time.Time

	mu      sync.Mutex
	entries map[string]entry
}

// New caches accepted answers for ttl and unknown ones for a fifth of it (at least 10s), so a
// newly verified domain or new thread starts receiving quickly.
func New(l Lookup, ttl time.Duration) *Cache {
	neg := ttl / 5
	if neg < 10*time.Second {
		neg = 10 * time.Second
	}
	return &Cache{lookup: l, positiveTTL: ttl, negativeTTL: neg, maxEntries: 50_000, now: time.Now, entries: map[string]entry{}}
}

// Accepts answers from the cache when fresh.
func (c *Cache) Accepts(ctx context.Context, address string) (bool, error) {
	key := strings.ToLower(address)
	now := c.now()
	c.mu.Lock()
	if e, ok := c.entries[key]; ok && now.Before(e.until) {
		c.mu.Unlock()
		return e.accept, nil
	}
	c.mu.Unlock()

	ok, err := c.lookup.Accepts(ctx, key)
	if err != nil {
		return false, err
	}
	ttl := c.negativeTTL
	if ok {
		ttl = c.positiveTTL
	}
	c.mu.Lock()
	if len(c.entries) >= c.maxEntries {
		for k, e := range c.entries {
			if !now.Before(e.until) {
				delete(c.entries, k)
			}
		}
		if len(c.entries) >= c.maxEntries {
			c.entries = map[string]entry{}
		}
	}
	c.entries[key] = entry{accept: ok, until: now.Add(ttl)}
	c.mu.Unlock()
	return ok, nil
}
