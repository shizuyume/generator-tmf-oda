// Package webhook implements TMF hub subscriptions (POST/DELETE /hub, plus a
// house GET list) and their delivery. Each published event becomes one delivery
// row per matching subscription; a worker posts them with retries through an
// SSRF-safe HTTP client, because callback URLs are user input.
package webhook

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
	"example.com/tmf/jahra-talent-management-service/internal/platform/filter"
	"example.com/tmf/jahra-talent-management-service/internal/platform/httpx"
	"example.com/tmf/jahra-talent-management-service/internal/platform/jsonx"
	"example.com/tmf/jahra-talent-management-service/internal/platform/outbox"
	"example.com/tmf/jahra-talent-management-service/internal/platform/ssrf"
)

// Subscription is a registered listener (table hub_subscription).
type Subscription struct {
	ID          string    `gorm:"column:id;primaryKey"`
	Component   string    `gorm:"column:component"`
	Callback    string    `gorm:"column:callback"`
	Query       *string   `gorm:"column:query"`
	CreatedDate time.Time `gorm:"column:created_date"`
}

func (Subscription) TableName() string { return "hub_subscription" }

// Delivery is one pending POST of an event to a subscription.
type Delivery struct {
	ID             string          `gorm:"column:id;primaryKey"`
	SubscriptionID string          `gorm:"column:subscription_id"`
	EventID        string          `gorm:"column:event_id"`
	Callback       string          `gorm:"column:callback"`
	Payload        json.RawMessage `gorm:"column:payload;type:jsonb;serializer:json"`
	Status         string          `gorm:"column:status"`
	Attempts       int             `gorm:"column:attempts"`
	NextAttemptAt  time.Time       `gorm:"column:next_attempt_at"`
	LastError      *string         `gorm:"column:last_error"`
	CreatedAt      time.Time       `gorm:"column:created_at"`
}

func (Delivery) TableName() string { return "webhook_delivery" }

// ValidateQuery checks a subscription query. Two forms are accepted:
//   - a TMF630 JSONPath filter evaluated against the event envelope, for example
//     $[?(@.eventType=='ProductCreateEvent')];
//   - a query string, for example eventType=ProductCreateEvent,ProductDeleteEvent&event.product.status=active
//     (each key must match; commas are alternatives).
func ValidateQuery(q string) error {
	q = strings.TrimSpace(q)
	if q == "" {
		return nil
	}
	if isJSONPath(q) {
		_, err := filter.Parse(q, filter.DefaultLimits())
		return err
	}
	_, err := url.ParseQuery(q)
	return err
}

func isJSONPath(q string) bool { return strings.Contains(q, "[?(") }

// Matches reports whether an event envelope satisfies a subscription query.
func Matches(query *string, envelope map[string]any) bool {
	if query == nil || strings.TrimSpace(*query) == "" {
		return true
	}
	q := strings.TrimSpace(*query)
	if isJSONPath(q) {
		n, err := filter.Parse(q, filter.DefaultLimits())
		return err == nil && filter.Match(n, envelope)
	}
	vals, err := url.ParseQuery(q)
	if err != nil {
		return false
	}
	for key, wanted := range vals {
		got := lookup(envelope, strings.Split(key, "."))
		ok := false
		for _, w := range wanted {
			for _, alt := range strings.Split(w, ",") {
				if got == strings.TrimSpace(alt) {
					ok = true
				}
			}
		}
		if !ok {
			return false
		}
	}
	return true
}

func lookup(v any, path []string) string {
	for _, p := range path {
		m, ok := v.(map[string]any)
		if !ok {
			return ""
		}
		v = m[p]
	}
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	default:
		b, _ := json.Marshal(x)
		return string(b)
	}
}

// Fanout enqueues deliveries for a published event (outbox.Fanout).
type Fanout struct{}

func (Fanout) Enqueue(tx *gorm.DB, r *outbox.Record) error {
	var subs []Subscription
	// the lock keeps a subscription from being removed before its delivery is in
	if err := tx.Clauses(clause.Locking{Strength: "KEY SHARE"}).Where("component = ?", r.Component).Find(&subs).Error; err != nil {
		return err
	}
	if len(subs) == 0 {
		return nil
	}
	var env map[string]any
	_ = json.Unmarshal(r.Payload, &env)
	now := time.Now().UTC()
	var rows []Delivery
	for _, s := range subs {
		if Matches(s.Query, env) {
			rows = append(rows, Delivery{ID: uuid.NewString(), SubscriptionID: s.ID, EventID: r.ID, Callback: s.Callback,
				Payload: r.Payload, Status: outbox.StatusPending, NextAttemptAt: now, CreatedAt: now})
		}
	}
	if len(rows) == 0 {
		return nil
	}
	return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&rows).Error
}

// Worker posts pending deliveries, several at a time. Rows are leased, not locked, so
// a post holds no transaction, and what a dying process had in hand is taken up again.
type Worker struct {
	DB          *gorm.DB
	Client      *http.Client // from ssrf.NewClient
	Interval    time.Duration
	Concurrency int           // posts at the same time, of which at most perSubscriber to one subscriber
	RetryFor    time.Duration // how long a subscriber may be away before a delivery is given up
	Secret      string        // signs the body (X-Signature-256); empty = no signature
	Lease       time.Duration // default 2 minutes; longer than the client's timeout
	Logger      *slog.Logger

	mu   sync.Mutex
	busy map[string]int // posts under way, by subscription
}

const (
	perSubscriber = 2
	defaultLease  = 2 * time.Minute
)

// Run works until ctx is cancelled and the posts under way are finished.
func (w *Worker) Run(ctx context.Context) error {
	w.busy = map[string]int{}
	slots := make(chan struct{}, w.Concurrency)
	freed := make(chan struct{}, 1)
	var wg sync.WaitGroup
	defer wg.Wait()
	for {
		rows, err := w.lease(ctx, w.Concurrency-len(slots))
		if err != nil && ctx.Err() == nil {
			w.Logger.ErrorContext(ctx, "reading hub deliveries failed", "error", err)
		}
		for i := range rows {
			d := &rows[i]
			slots <- struct{}{}
			w.count(d.SubscriptionID, 1)
			wg.Add(1)
			go func() {
				defer wg.Done()
				w.deliver(ctx, d)
				w.count(d.SubscriptionID, -1)
				<-slots
				select {
				case freed <- struct{}{}:
				default:
				}
			}()
		}
		if len(rows) > 0 && len(slots) < w.Concurrency {
			continue // there may be more
		}
		select {
		case <-ctx.Done():
			return nil
		case <-freed:
		case <-time.After(w.Interval):
		}
	}
}

func (w *Worker) count(subscription string, by int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.busy[subscription] += by; w.busy[subscription] == 0 {
		delete(w.busy, subscription)
	}
}

// taken lists the subscribers that are not to get more at the moment.
func (w *Worker) taken() []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	out := []string{""}
	for id := range w.busy {
		out = append(out, id)
	}
	return out
}

// leaseSQL takes due deliveries, few per subscriber, so one that is slow or has a
// long queue leaves room for the others.
const leaseSQL = `UPDATE "webhook_delivery" SET "next_attempt_at" = ? WHERE "status" = 'pending' AND "next_attempt_at" <= ? AND "id" IN (
	SELECT "id" FROM "webhook_delivery" WHERE "id" IN (
		SELECT "id" FROM (
			SELECT "id", "created_at", row_number() OVER (PARTITION BY "subscription_id" ORDER BY "created_at", "id") AS "nth"
			FROM "webhook_delivery" WHERE "status" = 'pending' AND "next_attempt_at" <= ? AND "subscription_id" NOT IN ?
		) due WHERE "nth" <= ? ORDER BY "nth", "created_at" LIMIT ?
	) FOR UPDATE SKIP LOCKED
) RETURNING *`

func (w *Worker) lease(ctx context.Context, n int) ([]Delivery, error) {
	if n <= 0 {
		return nil, nil
	}
	lease := w.Lease
	if lease <= 0 {
		lease = defaultLease
	}
	now := time.Now().UTC()
	var rows []Delivery
	err := w.DB.WithContext(ctx).Raw(leaseSQL, now.Add(lease), now, now, w.taken(), perSubscriber, n).Scan(&rows).Error
	return rows, err
}

func (w *Worker) deliver(ctx context.Context, d *Delivery) {
	err := w.post(ctx, d)
	if err != nil && ctx.Err() != nil {
		return // shutting down: it is sent again after the lease
	}
	upd := map[string]any{"status": outbox.StatusSent, "last_error": nil}
	if err != nil {
		now := time.Now().UTC()
		upd = map[string]any{"attempts": d.Attempts + 1, "last_error": outbox.ErrorText(err), "next_attempt_at": now.Add(retryAfter(d.Attempts + 1))}
		if now.Sub(d.CreatedAt) > w.RetryFor {
			upd["status"] = outbox.StatusDead
			w.Logger.WarnContext(ctx, "hub delivery given up", "delivery_id", d.ID, "subscription_id", d.SubscriptionID, "error", err)
		}
	}
	if err := w.DB.WithContext(context.WithoutCancel(ctx)).Model(&Delivery{}).Where("id = ?", d.ID).Updates(upd).Error; err != nil {
		w.Logger.ErrorContext(ctx, "recording a hub delivery failed", "delivery_id", d.ID, "error", err)
	}
}

// retryAfter: 5s, 10s, 20s … at most 15 minutes.
func retryAfter(attempt int) time.Duration {
	return min(5*time.Second<<min(attempt-1, 8), 15*time.Minute)
}

// Sign is the value of X-Signature-256 for a body: "sha256=" and the HMAC in hex.
func Sign(secret string, body []byte) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write(body)
	return "sha256=" + hex.EncodeToString(m.Sum(nil))
}

func (w *Worker) post(ctx context.Context, d *Delivery) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, d.Callback, bytes.NewReader(d.Payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Event-ID", d.EventID)
	if w.Secret != "" {
		req.Header.Set("X-Signature-256", Sign(w.Secret, d.Payload))
	}
	resp, err := w.Client.Do(req)
	if err != nil {
		return err
	}
	_, _ = io.CopyN(io.Discard, resp.Body, 4096) // so the connection can be used again
	resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return fmt.Errorf("callback answered %d", resp.StatusCode)
	}
	return nil
}

// HubConfig configures the hub endpoints of one API.
type HubConfig struct {
	Component string
	BasePath  string // without leading slash
	SSRF      ssrf.Config
	List      httpx.ListConfig
	TMFType   bool // include "@type": "Hub" in responses
}

type hubResponse struct {
	ID          string    `json:"id"`
	Callback    string    `json:"callback"`
	Query       *string   `json:"query,omitempty"`
	CreatedDate time.Time `json:"createdDate"`
	Href        string    `json:"href"`
	Type        string    `json:"@type,omitempty"`
}

// RegisterHub adds POST /hub, DELETE /hub/:id and GET /hub to rg (the API group,
// already behind authentication).
func RegisterHub(rg *gin.RouterGroup, db *gorm.DB, cfg HubConfig, guard func(action string) gin.HandlerFunc) {
	toResp := func(s Subscription) hubResponse {
		r := hubResponse{ID: s.ID, Callback: s.Callback, Query: s.Query, CreatedDate: s.CreatedDate,
			Href: "/" + cfg.BasePath + "/hub/" + url.PathEscape(s.ID)}
		if cfg.TMFType {
			r.Type = "Hub"
		}
		return r
	}
	rg.POST("/hub", guard("create"), func(c *gin.Context) {
		body, err := httpx.ReadObject(c)
		if err != nil {
			apperr.Write(c, err)
			return
		}
		var errs jsonx.Errs
		callback, query := jsonx.Get[string](body, "callback", "", &errs), jsonx.Get[string](body, "query", "", &errs)
		callback.V = strings.TrimSpace(callback.V)
		callback.Null = callback.Null || callback.V == ""
		if errs.Empty() {
			jsonx.Required(callback, "callback", &errs)
		}
		jsonx.MaxLength(callback, "callback", 1000, &errs)
		jsonx.MaxLength(query, "query", 2000, &errs)
		if !errs.Empty() {
			apperr.Write(c, apperr.Problems(http.StatusBadRequest, &errs))
			return
		}
		in := struct {
			Callback string
			Query    *string
		}{Callback: callback.V}
		if query.Has() {
			in.Query = &query.V
		}
		if err := ssrf.ValidateURL(in.Callback, cfg.SSRF); err != nil {
			apperr.Write(c, apperr.BadRequest("callback is not an allowed URL"))
			return
		}
		if in.Query != nil {
			if err := ValidateQuery(*in.Query); err != nil {
				apperr.Write(c, apperr.BadRequest("query is invalid: "+err.Error()))
				return
			}
		}
		s := Subscription{ID: uuid.NewString(), Component: cfg.Component, Callback: in.Callback, Query: in.Query, CreatedDate: time.Now().UTC()}
		if err := db.WithContext(c.Request.Context()).Create(&s).Error; err != nil {
			apperr.Write(c, apperr.Internal(err))
			return
		}
		r := toResp(s)
		c.Header("Location", r.Href)
		c.JSON(http.StatusCreated, r)
	})
	rg.DELETE("/hub/:id", guard("delete"), func(c *gin.Context) {
		// Always 204, also for an unknown id (TMF hub semantics, parity B-46).
		if err := db.WithContext(c.Request.Context()).Where("id = ? AND component = ?", c.Param("id"), cfg.Component).
			Delete(&Subscription{}).Error; err != nil {
			apperr.Write(c, apperr.Internal(err))
			return
		}
		c.Status(http.StatusNoContent)
	})
	rg.GET("/hub", guard("list"), func(c *gin.Context) {
		offset, limit, err := httpx.Paging(c, cfg.List)
		if err != nil {
			apperr.Write(c, err)
			return
		}
		q := db.WithContext(c.Request.Context()).Model(&Subscription{}).Where("component = ?", cfg.Component)
		var total int64
		if err := q.Count(&total).Error; err != nil {
			apperr.Write(c, apperr.Internal(err))
			return
		}
		var subs []Subscription
		if err := q.Order("created_date DESC, id").Offset(offset).Limit(limit).Find(&subs).Error; err != nil {
			apperr.Write(c, apperr.Internal(err))
			return
		}
		out := make([]hubResponse, 0, len(subs))
		for _, s := range subs {
			out = append(out, toResp(s))
		}
		httpx.WriteList(c, cfg.List, out, total, len(out), offset)
	})
}

// eventID is what the log keeps of a notification: its id, if it looks like one.
func eventID(body map[string]any) string {
	id, _ := body["eventId"].(string)
	if len(id) > 100 {
		return "too long"
	}
	return id
}

// RegisterListener adds POST /listener/<event> for each event name. The default
// listener acknowledges (204) and logs; wire real handling in the component's
// listener hooks.
func RegisterListener(rg *gin.RouterGroup, events []string, log *slog.Logger, handle func(*gin.Context, string, map[string]any) error) {
	for _, ev := range events {
		name := ev
		rg.POST("/listener/"+name, func(c *gin.Context) {
			obj, err := httpx.ReadObject(c)
			if err != nil {
				apperr.Write(c, err)
				return
			}
			body := make(map[string]any, len(obj))
			for k, raw := range obj {
				var v any
				_ = json.Unmarshal(raw, &v) // valid JSON: ReadObject has read it
				body[k] = v
			}
			if handle != nil {
				if err := handle(c, name, body); err != nil {
					apperr.Write(c, err)
					return
				}
			}
			log.InfoContext(c.Request.Context(), "listener notification received", "event", name, "event_id", eventID(body))
			c.Status(http.StatusNoContent)
		})
	}
}
