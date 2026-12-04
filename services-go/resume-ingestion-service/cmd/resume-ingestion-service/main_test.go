package main

import (
	"net/http"
	"testing"
)

func TestAuthorizeFailsClosed(t *testing.T) {
	if authorize("", "anything") != http.StatusServiceUnavailable {
		t.Fatal("no token configured must refuse")
	}
	if authorize("secret", "") != http.StatusUnauthorized || authorize("secret", "wrong") != http.StatusUnauthorized {
		t.Fatal("missing or wrong token must be refused")
	}
	if authorize("secret", "secret") != 0 {
		t.Fatal("right token must pass")
	}
}

func TestKeyMustBelongToTheTenantAndCandidate(t *testing.T) {
	ok := "tenants/t1/candidates/c1/resumes/r1/1-resume.pdf"
	if !keyBelongsTo(ok, "t1", "c1") {
		t.Fatal("own key refused")
	}
	for _, bad := range []string{
		"tenants/t2/candidates/c1/resumes/r1/1-resume.pdf",
		"tenants/t1/candidates/c2/resumes/r1/1-resume.pdf",
		"tenants/t1/candidates/c1/../../t2/x.pdf",
	} {
		if keyBelongsTo(bad, "t1", "c1") {
			t.Fatalf("accepted %s", bad)
		}
	}
}
