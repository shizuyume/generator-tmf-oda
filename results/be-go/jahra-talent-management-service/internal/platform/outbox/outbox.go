// Package outbox implements the transactional outbox: an event is inserted in
// the same transaction as the business change, and a dispatcher delivers it
// afterwards, in order per record. While the broker is away events wait, however
// long that takes. Delivery is at-least-once: a crash right after publishing
// publishes again, so consumers must deduplicate on the message id (= eventId).
package outbox

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/sync/errgroup"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

// Status values of an outbox row.
const (
	StatusPending = "pending"
	StatusSent    = "sent"
	StatusDead    = "dead"
)

// Record is one row of the outbox table. Sent rows are kept as the event log.
type Record struct {
	ID            string          `gorm:"column:id;primaryKey"`
	EventType     string          `gorm:"column:event_type"`
	Component     string          `gorm:"column:component"`
	Topic         string          `gorm:"column:topic"`
	ResourceID    string          `gorm:"column:resource_id"`
	CorrelationID string          `gorm:"column:correlation_id"`
	Payload       json.RawMessage `gorm:"column:payload;type:jsonb;serializer:json"`
	Status        string          `gorm:"column:status"`
	Attempts      int             `gorm:"column:attempts"`
	NextAttemptAt time.Time       `gorm:"column:next_attempt_at"`
	LastError     *string         `gorm:"column:last_error"`
	CreatedAt     time.Time       `gorm:"column:created_at"`
	SentAt        *time.Time      `gorm:"column:sent_at"`
	// Seq is the order of insertion; the database gives it.
	Seq int64 `gorm:"column:seq;->"`
	// FannedOutAt is when the hub subscribers got their share.
	FannedOutAt *time.Time `gorm:"column:fanned_out_at"`
}

func (Record) TableName() string { return "outbox" }

// Event is what a service records.
type Event struct {
	ID            string // eventId; generated when empty
	Type          string // eventType, also the broker routing key
	Component     string // tmf<number>
	Topic         string // RabbitMQ exchange / Kafka topic
	ResourceID    string
	CorrelationID string
	Payload       any // the TMF envelope
}

// Add inserts an event inside the caller's transaction.
func Add(tx *gorm.DB, ev Event) error {
	if ev.ID == "" {
		ev.ID = uuid.NewString()
	}
	data, err := json.Marshal(ev.Payload)
	if err != nil {
		return err
	}
	now := time.Now().UTC()
	return tx.Create(&Record{ID: ev.ID, EventType: ev.Type, Component: ev.Component, Topic: ev.Topic,
		ResourceID: ev.ResourceID, CorrelationID: ev.CorrelationID, Payload: data, Status: StatusPending,
		NextAttemptAt: now, CreatedAt: now}).Error
}

// Fanout receives each event once, inside the transaction that marks it handed
// out (the webhook package enqueues hub deliveries here).
type Fanout interface {
	Enqueue(tx *gorm.DB, r *Record) error
}

// Dispatcher delivers pending events. Rows are leased, not locked: publishing holds
// no transaction, and when a process dies its events are taken up again once the
// lease is over.
type Dispatcher struct {
	DB          *gorm.DB
	Publisher   broker.Publisher // broker.Noop{} when no broker is configured
	Fanout      Fanout           // may be nil
	Interval    time.Duration
	Batch       int
	MaxAttempts int           // for events the broker refuses; an outage does not count
	Lease       time.Duration // default 2 minutes
	Logger      *slog.Logger
}

const (
	publishTimeout = 10 * time.Second
	defaultLease   = 2 * time.Minute
	longestPause   = 30 * time.Second
)

// Run works until ctx is cancelled. Several instances may run.
func (d *Dispatcher) Run(ctx context.Context) error {
	g, gctx := errgroup.WithContext(ctx)
	// Hub subscribers do not wait for the broker.
	g.Go(func() error {
		every(gctx, d.Interval, func() (bool, time.Duration) {
			n, err := d.fanOut(gctx)
			d.report(gctx, "handing out events failed", err)
			return n == d.Batch, 0
		})
		return nil
	})
	g.Go(func() error {
		down := 0
		every(gctx, d.Interval, func() (bool, time.Duration) {
			n, err := d.publish(gctx)
			switch {
			case errors.Is(err, errBrokerDown):
				if down++; down == 1 {
					d.Logger.WarnContext(gctx, "broker does not take events; they wait", "error", err)
				}
				return false, min(time.Second<<min(down-1, 5), longestPause)
			case err != nil:
				d.report(gctx, "publishing events failed", err)
				return false, 0
			case n > 0 && down > 0:
				d.Logger.InfoContext(gctx, "broker takes events again")
				down = 0
			}
			return n > 0, 0 // the next event of a record comes with the next batch
		})
		return nil
	})
	return g.Wait()
}

func (d *Dispatcher) report(ctx context.Context, what string, err error) {
	if err != nil && ctx.Err() == nil {
		d.Logger.ErrorContext(ctx, what, "error", err)
	}
}

// every runs step until ctx ends: again at once when it asks for more, else after
// interval or the longer pause it wants.
func every(ctx context.Context, interval time.Duration, step func() (more bool, pause time.Duration)) {
	for ctx.Err() == nil {
		more, pause := step()
		if more {
			continue
		}
		select {
		case <-ctx.Done():
		case <-time.After(max(interval, pause)):
		}
	}
}

// fanOut hands new events to the subscribers' queue. Only the database is involved,
// so one transaction does.
func (d *Dispatcher) fanOut(ctx context.Context) (int, error) {
	n := 0
	err := d.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var rows []Record
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE", Options: "SKIP LOCKED"}).
			Where("fanned_out_at IS NULL").Order("seq").Limit(d.Batch).Find(&rows).Error; err != nil {
			return err
		}
		n = len(rows)
		ids := make([]string, 0, n)
		for i := range rows {
			if d.Fanout != nil {
				if err := d.Fanout.Enqueue(tx, &rows[i]); err != nil {
					return err
				}
			}
			ids = append(ids, rows[i].ID)
		}
		if n == 0 {
			return nil
		}
		return tx.Model(&Record{}).Where("id IN ?", ids).Update("fanned_out_at", time.Now().UTC()).Error
	})
	return n, err
}

var errBrokerDown = errors.New("broker unavailable")

// lease takes the oldest pending event of each record, so the events of a record go
// out one after the other, across all instances.
const leaseSQL = `UPDATE "outbox" SET "next_attempt_at" = ? WHERE "id" IN (
	SELECT o."id" FROM "outbox" o
	WHERE o."status" = 'pending' AND o."next_attempt_at" <= ? AND NOT EXISTS (
		SELECT 1 FROM "outbox" p WHERE p."status" = 'pending' AND p."component" = o."component"
			AND p."resource_id" = o."resource_id" AND p."seq" < o."seq")
	ORDER BY o."seq" LIMIT ? FOR UPDATE SKIP LOCKED
) RETURNING *`

// publish sends one batch and returns how many events were dealt with.
func (d *Dispatcher) publish(ctx context.Context) (int, error) {
	lease := d.Lease
	if lease <= 0 {
		lease = defaultLease
	}
	start := time.Now().UTC()
	var rows []Record
	if err := d.DB.WithContext(ctx).Raw(leaseSQL, start.Add(lease), start, d.Batch).Scan(&rows).Error; err != nil {
		return 0, err
	}
	slices.SortFunc(rows, func(a, b Record) int { return cmp.Compare(a.Seq, b.Seq) })
	for i := range rows {
		// Not begun in time: another instance may have it by now.
		if time.Since(start) > lease-publishTimeout && i > 0 {
			return i, nil
		}
		if err := d.send(ctx, &rows[i]); err != nil {
			d.release(ctx, rows[i:])
			return i, err
		}
	}
	return len(rows), nil
}

func (d *Dispatcher) send(ctx context.Context, r *Record) error {
	pctx, cancel := context.WithTimeout(ctx, publishTimeout)
	err := d.Publisher.Publish(pctx, r.Topic, broker.Message{
		ID: r.ID, Type: r.EventType, Key: r.ResourceID, CorrelationID: r.CorrelationID,
		ContentType: "application/json", Body: r.Payload, Time: r.CreatedAt,
		Headers: map[string]string{broker.HeaderSchemaVersion: "1"},
	})
	cancel()
	if err != nil && ctx.Err() != nil {
		return ctx.Err() // shutting down; that says nothing about the broker
	}
	if err != nil && !errors.Is(err, broker.ErrRejected) {
		return fmt.Errorf("%w: %w", errBrokerDown, err)
	}
	now := time.Now().UTC()
	updates := map[string]any{"status": StatusSent, "sent_at": now, "last_error": nil}
	if err != nil {
		r.Attempts++
		updates = map[string]any{"attempts": r.Attempts, "last_error": ErrorText(err), "next_attempt_at": now.Add(Backoff(r.Attempts))}
		if r.Attempts >= d.MaxAttempts {
			updates["status"] = StatusDead
			d.Logger.ErrorContext(ctx, "event given up: the broker keeps refusing it", "event_id", r.ID, "event_type", r.EventType, "error", err)
		}
	}
	// It has been published: say so even if the service is shutting down.
	return d.DB.WithContext(context.WithoutCancel(ctx)).Model(&Record{}).Where("id = ?", r.ID).Updates(updates).Error
}

// release gives leased events back at once instead of after the lease.
func (d *Dispatcher) release(ctx context.Context, rows []Record) {
	ids := make([]string, len(rows))
	for i := range rows {
		ids[i] = rows[i].ID
	}
	err := d.DB.WithContext(context.WithoutCancel(ctx)).Model(&Record{}).
		Where("id IN ? AND status = ?", ids, StatusPending).Update("next_attempt_at", time.Now().UTC()).Error
	d.report(ctx, "giving events back failed", err)
}

// ErrorText is an error as the database can keep it.
func ErrorText(err error) string {
	s := strings.ReplaceAll(strings.ToValidUTF8(err.Error(), "?"), "\x00", "")
	if r := []rune(s); len(r) > 1000 {
		s = string(r[:1000])
	}
	return s
}

// Backoff is exponential from 1s, capped at 5 minutes.
func Backoff(attempt int) time.Duration {
	return min(time.Second<<min(max(attempt, 1)-1, 9), 5*time.Minute)
}
