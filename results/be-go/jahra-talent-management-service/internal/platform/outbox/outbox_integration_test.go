//go:build integration

package outbox

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"slices"
	"sync"
	"testing"
	"time"

	"gorm.io/gorm"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
	"example.com/tmf/jahra-talent-management-service/internal/platform/database"
	"example.com/tmf/jahra-talent-management-service/internal/platform/migrate"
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
	if err := db.Exec(`TRUNCATE "outbox", "webhook_delivery", "hub_subscription", "inbox", "idempotency_key"`).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if c, err := db.DB(); err == nil {
			_ = c.Close()
		}
	})
	return db
}

// fake is a broker that can be down, refuse messages, or take its time.
type fake struct {
	mu     sync.Mutex
	down   bool
	refuse func(broker.Message) bool
	delay  time.Duration
	got    []broker.Message
}

func (f *fake) Publish(_ context.Context, _ string, m broker.Message) error {
	time.Sleep(f.delay)
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.down {
		return errors.New("connection refused")
	}
	if f.refuse != nil && f.refuse(m) {
		return fmt.Errorf("too large: %w", broker.ErrRejected)
	}
	f.got = append(f.got, m)
	return nil
}
func (f *fake) Close() error { return nil }

func add(t *testing.T, db *gorm.DB, resource string, n int) {
	t.Helper()
	for i := range n {
		if err := Add(db, Event{ID: fmt.Sprintf("%s-%03d", resource, i), Type: "E", Component: "c", Topic: "t", ResourceID: resource, Payload: map[string]int{"n": i}}); err != nil {
			t.Fatal(err)
		}
	}
}

func stats(t *testing.T, db *gorm.DB) Stats {
	t.Helper()
	s, err := ReadStats(context.Background(), db)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func inOrder(t *testing.T, got []broker.Message, resource string, want int) {
	t.Helper()
	var ids []string
	for _, m := range got {
		if m.Key == resource && !slices.Contains(ids, m.ID) {
			ids = append(ids, m.ID)
		}
	}
	if len(ids) != want || !slices.IsSorted(ids) {
		t.Errorf("%s: %d of %d events, in order %v", resource, len(ids), want, slices.IsSorted(ids))
	}
}

// A broker that is away for as long as it likes loses nothing.
func TestBrokerAway(t *testing.T) {
	db := testDB(t)
	f := &fake{down: true}
	d := &Dispatcher{DB: db, Publisher: f, Batch: 10, MaxAttempts: 3, Logger: quiet}
	add(t, db, "a", 25)
	add(t, db, "b", 5)
	for range 200 {
		if n, err := d.publish(t.Context()); n != 0 || !errors.Is(err, errBrokerDown) {
			t.Fatalf("while away: %d %v", n, err)
		}
	}
	if s := stats(t, db); s.EventsPending != 30 || s.EventsDead != 0 {
		t.Fatalf("while away: %+v", s)
	}
	f.down = false
	for {
		n, err := d.publish(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		if n == 0 {
			break
		}
	}
	inOrder(t, f.got, "a", 25)
	inOrder(t, f.got, "b", 5)
	if s := stats(t, db); s.EventsPending != 0 {
		t.Fatalf("afterwards: %+v", s)
	}
}

// Several instances share the work and still keep the order of each record.
func TestSeveralInstances(t *testing.T) {
	db := testDB(t)
	f := &fake{delay: time.Millisecond}
	for i := range 5 {
		add(t, db, fmt.Sprint("r", i), 30)
	}
	ctx, stop := context.WithTimeout(t.Context(), 30*time.Second)
	var wg sync.WaitGroup
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = (&Dispatcher{DB: db, Publisher: f, Batch: 3, MaxAttempts: 3, Interval: 5 * time.Millisecond, Logger: quiet}).Run(ctx)
		}()
	}
	for ctx.Err() == nil && stats(t, db).EventsPending > 0 {
		time.Sleep(10 * time.Millisecond)
	}
	stop()
	wg.Wait()
	if len(f.got) != 150 {
		t.Errorf("%d messages for 150 events", len(f.got))
	}
	for i := range 5 {
		inOrder(t, f.got, fmt.Sprint("r", i), 30)
	}
}

// What a process had in hand when it died is taken up again.
func TestProcessDies(t *testing.T) {
	db := testDB(t)
	add(t, db, "a", 3)
	now := time.Now().UTC()
	var held []Record
	if err := db.Raw(leaseSQL, now.Add(200*time.Millisecond), now, 10).Scan(&held).Error; err != nil || len(held) != 1 {
		t.Fatalf("held %d %v", len(held), err)
	}
	f := &fake{}
	d := &Dispatcher{DB: db, Publisher: f, Batch: 10, MaxAttempts: 3, Logger: quiet}
	if n, err := d.publish(t.Context()); n != 0 || err != nil {
		t.Fatalf("somebody else has it, and the others wait for it: %d %v", n, err)
	}
	time.Sleep(250 * time.Millisecond)
	for range 3 {
		if _, err := d.publish(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	inOrder(t, f.got, "a", 3)
}

// An event the broker refuses is given up after a while, holds up nobody but its own
// record, and can be sent again.
func TestRefusedEvent(t *testing.T) {
	db := testDB(t)
	f := &fake{refuse: func(m broker.Message) bool { return m.ID == "a-000" }}
	d := &Dispatcher{DB: db, Publisher: f, Batch: 10, MaxAttempts: 2, Logger: quiet}
	add(t, db, "a", 2)
	add(t, db, "b", 1)
	for range 4 {
		if _, err := d.publish(t.Context()); err != nil {
			t.Fatal(err)
		}
		// well in the past: the clock of Go may be a little behind the database's
		db.Exec(`UPDATE "outbox" SET "next_attempt_at" = now() - interval '1 minute'`)
	}
	inOrder(t, f.got, "b", 1)
	if s := stats(t, db); s.EventsDead != 1 || s.EventsPending != 0 {
		t.Fatalf("%+v", s)
	}
	f.refuse = nil
	if n, _, err := Requeue(t.Context(), db); n != 1 || err != nil {
		t.Fatalf("requeued %d %v", n, err)
	}
	if n, err := d.publish(t.Context()); n != 1 || err != nil {
		t.Fatalf("again: %d %v", n, err)
	}
}

func TestClean(t *testing.T) {
	db := testDB(t)
	add(t, db, "a", 3)
	db.Exec(`UPDATE "outbox" SET "status" = 'sent', "sent_at" = now() - interval '40 days', "fanned_out_at" = now() WHERE "id" <> 'a-002'`)
	db.Exec(`UPDATE "outbox" SET "sent_at" = now() WHERE "id" = 'a-001'`)
	db.Exec(`INSERT INTO "idempotency_key" VALUES ('s', 'old', repeat('0', 64), 'x', now() - interval '2 days'), ('s', 'new', repeat('0', 64), 'x', now())`)
	left := func() (n int64) { db.Model(&Record{}).Count(&n); return n }
	if err := (&Maintainer{DB: db}).Clean(t.Context()); err != nil || left() != 3 {
		t.Fatalf("no retention keeps everything: %v %d", err, left())
	}
	if err := (&Maintainer{DB: db, Retention: 30 * 24 * time.Hour}).Clean(t.Context()); err != nil || left() != 2 {
		t.Fatalf("old and delivered: %v %d", err, left())
	}
	var keys int64
	db.Table("idempotency_key").Count(&keys)
	if keys != 1 {
		t.Fatalf("%d idempotency keys", keys)
	}
}
