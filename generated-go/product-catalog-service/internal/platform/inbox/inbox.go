// Package inbox makes message consumers idempotent: a handler runs inside a
// transaction that first records the message id; a redelivered message hits the
// primary key and is skipped. Use it in broker consumers you add to the service.
package inbox

import (
	"context"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Record is one processed message (table inbox).
type Record struct {
	MessageID   string    `gorm:"column:message_id;primaryKey"`
	Consumer    string    `gorm:"column:consumer;primaryKey"`
	ProcessedAt time.Time `gorm:"column:processed_at"`
}

func (Record) TableName() string { return "inbox" }

// Once runs fn at most once per (consumer, messageID). It reports whether fn ran.
func Once(ctx context.Context, db *gorm.DB, consumer, messageID string, fn func(tx *gorm.DB) error) (bool, error) {
	ran := false
	err := db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&Record{MessageID: messageID, Consumer: consumer, ProcessedAt: time.Now().UTC()})
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return nil // already processed
		}
		ran = true
		return fn(tx)
	})
	return ran, err
}
