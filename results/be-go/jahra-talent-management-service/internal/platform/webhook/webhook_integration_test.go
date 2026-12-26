//go:build integration

package webhook

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"gorm.io/gorm"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
	"example.com/tmf/jahra-talent-management-service/internal/platform/database"
	"example.com/tmf/jahra-talent-management-service/internal/platform/migrate"
	"example.com/tmf/jahra-talent-management-service/internal/platform/outbox"
	"example.com/tmf/jahra-talent-management-service/migrations"
)

var quiet = slog.New(slog.NewTextHandler(io.Discard, nil))

func testDB(t *testing.T) *gorm.DB {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	if err := migrate.Up(url, migrations.FS, []string{"platform"}); err != nil {
		t.Fatal(err)
	}
	db, err := database.Open(context.Background(), database.Config{URL: url, MaxOpen: 10, MaxIdle: 5, Logger: quiet})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`TRUNCATE "outbox", "webhook_delivery", "hub_subscription"`).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if c, err := db.DB(); err == nil {
			_ = c.Close()
		}
	})
	return db
}

type away struct{ broker.Noop }

func (away) Publish(context.Context, string, broker.Message) error { return io.ErrUnexpectedEOF }

func until(t *testing.T, what string, d time.Duration, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(d); !ok(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("%s: not within %s", what, d)
		}
	}
}

// Subscribers get their events although the broker is away, and one that hangs or
// answers with errors does not hold up the others.
func TestSubscribersAreIndependent(t *testing.T) {
	db := testDB(t)
	var fast, broken atomic.Int64
	var signed atomic.Bool
	signed.Store(true)
	release := make(chan struct{})
	mux := http.NewServeMux()
	mux.HandleFunc("/fast", func(_ http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.Header.Get("X-Signature-256") != Sign("a secret of some length", body) {
			signed.Store(false)
		}
		fast.Add(1)
	})
	mux.HandleFunc("/slow", func(_ http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	})
	mux.HandleFunc("/broken", func(w http.ResponseWriter, _ *http.Request) { broken.Add(1); w.WriteHeader(500) })
	srv := httptest.NewServer(mux)
	defer srv.Close()
	answer := sync.OnceFunc(func() { close(release) })
	defer answer() // a failing test must not wait for the slow one
	for _, name := range []string{"slow", "broken", "fast"} {
		if err := db.Create(&Subscription{ID: name, Component: "c", Callback: srv.URL + "/" + name, CreatedDate: time.Now()}).Error; err != nil {
			t.Fatal(err)
		}
	}
	for i := range 40 {
		if err := outbox.Add(db, outbox.Event{Type: "E", Component: "c", Topic: "t", ResourceID: fmt.Sprint(i), Payload: map[string]any{"eventType": "E"}}); err != nil {
			t.Fatal(err)
		}
	}
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	done := make(chan struct{}, 2)
	go func() {
		_ = (&outbox.Dispatcher{DB: db, Publisher: away{}, Fanout: Fanout{}, Interval: 10 * time.Millisecond, Batch: 50, MaxAttempts: 3, Logger: quiet}).Run(ctx)
		done <- struct{}{}
	}()
	w := &Worker{DB: db, Client: &http.Client{Timeout: 20 * time.Second}, Interval: 10 * time.Millisecond, Concurrency: 10, RetryFor: time.Hour, Secret: "a secret of some length", Logger: quiet}
	go func() { _ = w.Run(ctx); done <- struct{}{} }()

	until(t, "40 events for the fast subscriber", 5*time.Second, func() bool { return fast.Load() == 40 })
	until(t, "a try for each of the broken one", 5*time.Second, func() bool { return broken.Load() >= 40 })
	if !signed.Load() {
		t.Error("wrong signature")
	}
	answer()
	var waiting int64
	until(t, "the slow one, once it answers", 10*time.Second, func() bool {
		db.Model(&Delivery{}).Where("subscription_id = 'slow' AND status = 'pending'").Count(&waiting)
		return waiting == 0
	})
	stop()
	<-done
	<-done
	var dead, pending int64
	db.Model(&Delivery{}).Where("status = 'dead'").Count(&dead)
	db.Model(&Delivery{}).Where("subscription_id = 'broken' AND status = 'pending'").Count(&pending)
	if dead != 0 || pending != 40 || fast.Load() != 40 {
		t.Fatalf("dead %d, broken still waiting %d, fast %d", dead, pending, fast.Load())
	}
}

// A subscriber may be away for RetryFor; then its delivery is given up.
func TestGivenUp(t *testing.T) {
	db := testDB(t)
	db.Create(&Subscription{ID: "s", Component: "c", Callback: "http://127.0.0.1:1/", CreatedDate: time.Now()})
	for id, age := range map[string]time.Duration{"young": 23 * time.Hour, "old": 25 * time.Hour} {
		db.Create(&Delivery{ID: id, SubscriptionID: "s", EventID: id, Callback: "http://127.0.0.1:1/", Payload: []byte(`{}`), Status: outbox.StatusPending,
			NextAttemptAt: time.Now(), CreatedAt: time.Now().Add(-age)})
	}
	w := &Worker{DB: db, Client: http.DefaultClient, RetryFor: 24 * time.Hour, Logger: quiet}
	rows, err := w.lease(t.Context(), 10)
	if err != nil || len(rows) != 2 {
		t.Fatalf("%d %v", len(rows), err)
	}
	for i := range rows {
		w.deliver(t.Context(), &rows[i])
	}
	var dead []string
	db.Model(&Delivery{}).Where("status = 'dead'").Pluck("id", &dead)
	if len(dead) != 1 || dead[0] != "old" {
		t.Fatalf("given up: %v", dead)
	}
}
