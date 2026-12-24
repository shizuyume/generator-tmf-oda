package outbox

import (
	"context"
	"log/slog"
	"time"

	"gorm.io/gorm"
)

// Stats is what waits and what was given up, for monitoring.
type Stats struct{ EventsPending, EventsDead, DeliveriesPending, DeliveriesDead int64 }

// ReadStats counts the events and hub deliveries that are not done.
func ReadStats(ctx context.Context, db *gorm.DB) (Stats, error) {
	var s Stats
	err := db.WithContext(ctx).Raw(`SELECT
		(SELECT count(*) FROM "outbox" WHERE "status" = 'pending') AS events_pending,
		(SELECT count(*) FROM "outbox" WHERE "status" = 'dead') AS events_dead,
		(SELECT count(*) FROM "webhook_delivery" WHERE "status" = 'pending') AS deliveries_pending,
		(SELECT count(*) FROM "webhook_delivery" WHERE "status" = 'dead') AS deliveries_dead`).Scan(&s).Error
	return s, err
}

// Requeue gives events and deliveries that were given up another chance.
func Requeue(ctx context.Context, db *gorm.DB) (events, deliveries int64, err error) {
	now := time.Now().UTC() // the clock the dispatcher goes by
	err = db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		res := tx.Exec(`UPDATE "outbox" SET "status" = 'pending', "attempts" = 0, "next_attempt_at" = ? WHERE "status" = 'dead'`, now)
		if events = res.RowsAffected; res.Error != nil {
			return res.Error
		}
		// the time to give up is counted from created_at
		res = tx.Exec(`UPDATE "webhook_delivery" SET "status" = 'pending', "attempts" = 0, "next_attempt_at" = ?, "created_at" = ? WHERE "status" = 'dead'`, now, now)
		deliveries = res.RowsAffected
		return res.Error
	})
	return events, deliveries, err
}

// idempotencyKept is how long a repeated POST is recognised.
const idempotencyKept = 24 * time.Hour

// Maintainer removes what is done and old, and reports what is not done.
type Maintainer struct {
	DB        *gorm.DB
	Retention time.Duration // of delivered events; 0 = keep them all
	Logger    *slog.Logger
	OnStats   func(Stats)
}

// Run works until ctx is cancelled.
func (m *Maintainer) Run(ctx context.Context) error {
	cleaned := time.Time{}
	every(ctx, 15*time.Second, func() (bool, time.Duration) {
		s, err := ReadStats(ctx, m.DB)
		if err == nil && m.OnStats != nil {
			m.OnStats(s)
		}
		if err == nil && time.Since(cleaned) > 10*time.Minute {
			cleaned = time.Now()
			err = m.Clean(ctx)
		}
		if err != nil && ctx.Err() == nil {
			m.Logger.ErrorContext(ctx, "event maintenance failed", "error", err)
		}
		return false, 0
	})
	return nil
}

// Clean deletes in small steps, so nobody has to wait for it.
func (m *Maintainer) Clean(ctx context.Context) error {
	type rule struct {
		table, key, where string
		kept              time.Duration
	}
	rules := []rule{{"idempotency_key", `("scope", "key")`, `"created_at" < ?`, idempotencyKept}}
	if m.Retention > 0 {
		rules = append(rules,
			rule{"outbox", `"id"`, `"status" = 'sent' AND "fanned_out_at" IS NOT NULL AND "sent_at" < ?`, m.Retention},
			rule{"webhook_delivery", `"id"`, `"status" = 'sent' AND "created_at" < ?`, m.Retention},
			rule{"inbox", `("consumer", "message_id")`, `"processed_at" < ?`, m.Retention})
	}
	for _, r := range rules {
		for {
			cols := r.key
			if cols[0] == '(' {
				cols = cols[1 : len(cols)-1]
			}
			res := m.DB.WithContext(ctx).Exec(`DELETE FROM "`+r.table+`" WHERE `+r.key+` IN (SELECT `+cols+` FROM "`+r.table+`" WHERE `+r.where+` LIMIT 1000)`,
				time.Now().UTC().Add(-r.kept))
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected < 1000 {
				break
			}
		}
	}
	return nil
}
