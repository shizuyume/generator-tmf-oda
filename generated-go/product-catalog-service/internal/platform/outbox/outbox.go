// Package outbox implements the transactional outbox: an event is inserted in
// the same transaction as the business change, and a dispatcher delivers it
// afterwards. Delivery is at-least-once: a crash between publish and commit
// re-publishes, so consumers must deduplicate on the message id (= eventId).
package outbox

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"example.com/tmf/product-catalog-service/internal/platform/broker"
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

// Fanout receives each event once it is published, inside the same transaction
// that marks it sent (the webhook package enqueues hub deliveries here).
type Fanout interface {
	Enqueue(tx *gorm.DB, r *Record) error
}

// Dispatcher delivers pending events.
type Dispatcher struct {
	DB          *gorm.DB
	Publisher   broker.Publisher // broker.Noop{} when no broker is configured
	Fanout      Fanout           // may be nil
	Interval    time.Duration
	Batch       int
	MaxAttempts int
	Logger      *slog.Logger
	OnPending   func(n int64) // metrics hook, may be nil
}

// Run polls until ctx is cancelled. Several instances may run: rows are claimed
// with FOR UPDATE SKIP LOCKED.
func (d *Dispatcher) Run(ctx context.Context) error {
	t := time.NewTicker(d.Interval)
	defer t.Stop()
	for {
		for {
			n, err := d.dispatchBatch(ctx)
			if err != nil && ctx.Err() == nil {
				d.Logger.ErrorContext(ctx, "outbox dispatch failed", "error", err)
			}
			if n < d.Batch || err != nil {
				break
			}
		}
		if d.OnPending != nil {
			var pending int64
			if err := d.DB.WithContext(ctx).Model(&Record{}).Where("status = ?", StatusPending).Count(&pending).Error; err == nil {
				d.OnPending(pending)
			}
		}
		select {
		case <-ctx.Done():
			return nil
		case <-t.C:
		}
	}
}

func (d *Dispatcher) dispatchBatch(ctx context.Context) (int, error) {
	var claimed int
	err := d.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var rows []Record
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE", Options: "SKIP LOCKED"}).
			Where("status = ? AND next_attempt_at <= ?", StatusPending, time.Now().UTC()).
			Order("created_at, id").Limit(d.Batch).Find(&rows).Error; err != nil {
			return err
		}
		claimed = len(rows)
		for i := range rows {
			if err := d.deliver(ctx, tx, &rows[i]); err != nil {
				return err
			}
		}
		return nil
	})
	return claimed, err
}

func (d *Dispatcher) deliver(ctx context.Context, tx *gorm.DB, r *Record) error {
	pctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	err := d.Publisher.Publish(pctx, r.Topic, broker.Message{
		ID: r.ID, Type: r.EventType, Key: r.ResourceID, CorrelationID: r.CorrelationID,
		ContentType: "application/json", Body: r.Payload, Time: r.CreatedAt,
		Headers: map[string]string{broker.HeaderSchemaVersion: "1"},
	})
	cancel()
	if err != nil {
		r.Attempts++
		msg := err.Error()
		updates := map[string]any{"attempts": r.Attempts, "last_error": msg, "next_attempt_at": time.Now().UTC().Add(Backoff(r.Attempts))}
		if r.Attempts >= d.MaxAttempts {
			updates["status"] = StatusDead
			d.Logger.ErrorContext(ctx, "outbox event dead-lettered", "event_id", r.ID, "event_type", r.EventType, "error", msg)
		}
		return tx.Model(r).Updates(updates).Error
	}
	if d.Fanout != nil {
		if err := d.Fanout.Enqueue(tx, r); err != nil {
			return err
		}
	}
	now := time.Now().UTC()
	return tx.Model(r).Updates(map[string]any{"status": StatusSent, "sent_at": now, "last_error": nil}).Error
}

// Backoff is exponential from 1s, capped at 5 minutes.
func Backoff(attempt int) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	if attempt > 9 {
		return 5 * time.Minute
	}
	d := time.Second << (attempt - 1)
	if d > 5*time.Minute {
		return 5 * time.Minute
	}
	return d
}
