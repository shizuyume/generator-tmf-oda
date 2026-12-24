package database

import (
	"strings"
	"testing"
	"time"
)

func TestWithTimeouts(t *testing.T) {
	limits := map[string]time.Duration{"statement_timeout": 10 * time.Second, "lock_timeout": 0}
	got, err := withTimeouts("postgres://u:p@h:5432/db?sslmode=disable", limits)
	if err != nil || !strings.Contains(got, "statement_timeout=10000") || strings.Contains(got, "lock_timeout") || !strings.Contains(got, "sslmode=disable") {
		t.Fatalf("got %q err %v", got, err)
	}
	if _, err := withTimeouts("mysql://x", limits); err == nil {
		t.Fatal("non-postgres URL accepted")
	}
}
