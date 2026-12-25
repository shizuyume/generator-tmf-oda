package database

import (
	"bytes"
	"context"
	"log/slog"
	"strings"
	"testing"
	"time"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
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

// What people enter stays out of the log, also when a statement is slow or fails.
func TestValuesStayOutOfTheLog(t *testing.T) {
	var log bytes.Buffer
	db, err := gorm.Open(postgres.New(postgres.Config{DSN: "postgres://nobody@127.0.0.1:1/none"}), &gorm.Config{DryRun: true, DisableAutomaticPing: true,
		Logger: slogLogger{log: slog.New(slog.NewTextHandler(&log, nil)), slow: time.Millisecond}})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Callback().Query().Before("gorm:query").Register("slow", func(*gorm.DB) { time.Sleep(5 * time.Millisecond) }); err != nil {
		t.Fatal(err)
	}
	db.Table("person").Where("name = ?", "Wawan").Find(&struct{ Name string }{})
	if text := log.String(); !strings.Contains(text, "slow query") || strings.Contains(text, "Wawan") {
		t.Errorf("%s", text)
	}
	if _, values := logger.RecorderParamsFilter(context.Background(), "", "Wawan"); len(values) > 0 { // what Scan uses
		t.Errorf("%v", values)
	}
}
