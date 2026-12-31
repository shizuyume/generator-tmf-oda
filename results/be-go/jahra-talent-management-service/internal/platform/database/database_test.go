package database

import (
	"bytes"
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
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

// tally is a database that only counts how its transactions end.
type tally struct{ committed, rolledBack chan struct{} }

func (c tally) Connect(context.Context) (driver.Conn, error)                 { return c, nil }
func (c tally) Driver() driver.Driver                                        { return nil }
func (c tally) Prepare(string) (driver.Stmt, error)                          { return nil, errors.New("no statements") }
func (c tally) Close() error                                                 { return nil }
func (c tally) Begin() (driver.Tx, error)                                    { return c, nil }
func (c tally) BeginTx(context.Context, driver.TxOptions) (driver.Tx, error) { return c, nil }
func (c tally) Commit() error                                                { c.committed <- struct{}{}; return nil }
func (c tally) Rollback() error                                              { c.rolledBack <- struct{}{}; return nil }

// Whoever asked leaves before the commit: nothing is kept, and the error says that they left, not that the
// transaction is done, which would look like a fault of the service.
func TestWhoAskedLeaves(t *testing.T) {
	c := tally{make(chan struct{}, 9), make(chan struct{}, 9)}
	db, err := gorm.Open(postgres.New(postgres.Config{Conn: sql.OpenDB(c)}), &gorm.Config{DisableAutomaticPing: true, SkipDefaultTransaction: true})
	if err != nil {
		t.Fatal(err)
	}
	for name, run := range map[string]func(context.Context, *gorm.DB, func(*gorm.DB) error) error{"WithTx": WithTx, "ReadTx": ReadTx} {
		for want, end := range map[error]func() (context.Context, context.CancelFunc){
			context.Canceled: func() (context.Context, context.CancelFunc) { return context.WithCancel(context.Background()) },
			context.DeadlineExceeded: func() (context.Context, context.CancelFunc) {
				return context.WithTimeout(context.Background(), 20*time.Millisecond)
			},
		} {
			ctx, cancel := end()
			err := run(ctx, db, func(*gorm.DB) error {
				if want == context.Canceled {
					cancel()
				}
				<-c.rolledBack // by database/sql, on its own
				return nil
			})
			cancel()
			if !errors.Is(err, want) || errors.Is(err, sql.ErrTxDone) || len(c.committed) > 0 {
				t.Errorf("%s, %v: %v, %d commits", name, want, err, len(c.committed))
			}
		}
		if err := run(context.Background(), db, func(*gorm.DB) error { return nil }); err != nil || len(c.committed) != 1 {
			t.Errorf("%s: %v, %d commits", name, err, len(c.committed))
		}
		<-c.committed
	}
}
