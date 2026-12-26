// Package idempotency makes a repeated POST harmless: a client that got no answer
// sends the same request with the same Idempotency-Key again, and gets the record
// the first one created instead of a second record.
package idempotency

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
	"example.com/tmf/jahra-talent-management-service/internal/platform/auth"
	"example.com/tmf/jahra-talent-management-service/internal/platform/jsonx"
)

// Request is a POST with its key; without a key nothing is remembered.
type Request struct {
	Key   string
	Scope string // <component>:<resource>
	Body  jsonx.Obj
}

// Record is one remembered request (table idempotency_key).
type Record struct {
	Scope      string    `gorm:"column:scope;primaryKey"` // resource and caller
	Key        string    `gorm:"column:key;primaryKey"`
	Hash       string    `gorm:"column:request_hash"`
	ResourceID *string   `gorm:"column:resource_id"`
	CreatedAt  time.Time `gorm:"column:created_at"`
}

func (Record) TableName() string { return "idempotency_key" }

// Begin claims the key inside the transaction that creates the record. again
// reports that an earlier request with it created resource id. A second request
// that arrives while the first is under way waits for it.
func Begin(ctx context.Context, tx *gorm.DB, r Request) (id string, again bool, err error) {
	if r.Key == "" {
		return "", false, nil
	}
	rec := Record{Scope: r.scope(ctx), Key: r.Key, Hash: r.hash(), CreatedAt: time.Now().UTC()}
	res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&rec)
	if res.Error != nil {
		return "", false, apperr.Internal(res.Error)
	}
	if res.RowsAffected == 1 {
		return "", false, nil
	}
	var first Record
	if err := tx.Where("scope = ? AND key = ?", rec.Scope, rec.Key).Take(&first).Error; err != nil {
		return "", false, apperr.Internal(err)
	}
	if first.Hash != rec.Hash || first.ResourceID == nil {
		return "", false, apperr.New(http.StatusUnprocessableEntity, "Idempotency-Key was already used for a different request")
	}
	return *first.ResourceID, true, nil
}

// Done remembers what the request created.
func Done(ctx context.Context, tx *gorm.DB, r Request, id string) error {
	if r.Key == "" {
		return nil
	}
	return tx.Model(&Record{}).Where("scope = ? AND key = ?", r.scope(ctx), r.Key).Update("resource_id", id).Error
}

func (r Request) scope(ctx context.Context) string {
	if p, ok := auth.FromContext(ctx); ok {
		return r.Scope + ":" + p.Subject
	}
	return r.Scope
}

func (r Request) hash() string {
	data, _ := json.Marshal(r.Body) // keys in order
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}
