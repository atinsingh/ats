package appclient

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAcceptsPostsAddressInBodyNotURL(t *testing.T) {
	var gotMethod, gotQuery, gotAddr, gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod, gotQuery, gotAuth = r.Method, r.URL.RawQuery, r.Header.Get("Authorization")
		var b struct{ Address string }
		_ = json.NewDecoder(r.Body).Decode(&b)
		gotAddr = b.Address
		if b.Address == "s-abc@reply.agency.example" {
			_, _ = w.Write([]byte(`{"accept":true}`))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()
	c := New(srv.URL, "tok")
	ok, err := c.Accepts(context.Background(), "s-abc@reply.agency.example")
	if !ok || err != nil || gotMethod != http.MethodPost || gotQuery != "" || gotAddr != "s-abc@reply.agency.example" || gotAuth != "Bearer tok" {
		t.Fatalf("ok=%v err=%v method=%s query=%q addr=%q", ok, err, gotMethod, gotQuery, gotAddr)
	}
	if ok, err := c.Accepts(context.Background(), "nobody@reply.agency.example"); ok || err != nil {
		t.Fatalf("404: %v %v", ok, err)
	}
}

func TestTransportErrorsCarryNoURLOrAddress(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	base := srv.URL
	srv.Close() // connection refused from here on
	c := New(base, "tok")
	_, err := c.Accepts(context.Background(), "secret.person@reply.agency.example")
	if !errors.Is(err, ErrTransport) || strings.Contains(err.Error(), "secret") || strings.Contains(err.Error(), base) {
		t.Fatalf("leaky error: %v", err)
	}
	_, err = c.Deliver(context.Background(), InboundMail{Recipients: []string{"secret.person@reply.agency.example"}})
	if !errors.Is(err, ErrTransport) || strings.Contains(err.Error(), base) {
		t.Fatalf("leaky deliver error: %v", err)
	}
}
