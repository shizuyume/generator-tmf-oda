package database

import (
	"strings"
	"testing"
	"time"
)

func TestWithStatementTimeout(t *testing.T) {
	got, err := withStatementTimeout("postgres://u:p@h:5432/db?sslmode=disable", 10*time.Second)
	if err != nil || !strings.Contains(got, "statement_timeout=10000") || !strings.Contains(got, "sslmode=disable") {
		t.Fatalf("got %q err %v", got, err)
	}
	if _, err := withStatementTimeout("mysql://x", time.Second); err == nil {
		t.Fatal("non-postgres URL accepted")
	}
	if got, _ := withStatementTimeout("anything", 0); got != "anything" {
		t.Fatal("zero timeout must leave the DSN alone")
	}
}
