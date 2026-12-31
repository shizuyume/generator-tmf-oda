//go:build integration

package app

import (
	"context"
	"fmt"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"example.com/tmf/refs/internal/platform/auth"
	"example.com/tmf/refs/internal/platform/database"
)

func openTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := database.Open(context.Background(), database.Config{URL: os.Getenv("TEST_DATABASE_URL"), MaxOpen: 2, MaxIdle: 2})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if pool, err := db.DB(); err == nil {
			_ = pool.Close()
		}
	})
	return db
}

func count(t *testing.T, db *gorm.DB, query string, args ...any) int64 {
	t.Helper()
	var n int64
	if err := db.Raw(query, args...).Scan(&n).Error; err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return n
}

// A key counts as answered only at the address it was sent to: at another one it is another request, whose references
// are checked.
func TestKeysKeptByAddress(t *testing.T) {
	stack(t, nil) // the tables
	db := openTestDB(t)
	stamp := fmt.Sprint(time.Now().UnixNano())
	for _, sql := range []string{
		`INSERT INTO "idempotency_key" ("scope", "key", "request_hash", "resource_id") VALUES ('bill:customerBill:ana', 'plain-' || ?, 'x', 'b-1')`,
		`INSERT INTO "idempotency_key" ("scope", "key", "request_hash", "resource_id") VALUES ('bill:customerBill:b-1:start:ana', 'form-' || ?, 'x', 'b-1')`,
		`INSERT INTO "action_done" ("id", "component", "action", "record_id", "caller", "key", "request_hash") VALUES (gen_random_uuid()::text, 'bill', 'bill.customerBill.issue', 'b-1', 'ana', 'issue-' || ?, 'x')`,
	} {
		if err := db.Exec(sql, stamp).Error; err != nil {
			t.Fatal(err)
		}
	}
	ctx := auth.NewContext(context.Background(), &auth.Principal{Subject: "ana"})
	for _, c := range []struct {
		scope, action, key string
		want               bool
	}{
		{"bill:customerBill:ana", "", "plain-", true},
		{"bill:customerBill:issue:ana", "issue", "plain-", false},
		{"bill:customerBill:b-1:withdraw:ana", "withdraw", "plain-", false},
		{"bill:customerBill:b-1:start:ana", "start", "form-", true},
		{"bill:customerBill:b-1:withdraw:ana", "withdraw", "form-", false},
		{"bill:customerBill:issue:ana", "issue", "issue-", true},
		{"bill:customerBill:b-1:withdraw:ana", "withdraw", "issue-", false},
	} {
		if got, err := keysKept(db)(ctx, c.scope, c.action, c.key+stamp); err != nil || got != c.want {
			t.Errorf("%s with %s: %v %v", c.scope, c.key, got, err)
		}
	}
}

// Whoever asked leaves before the answer, at any moment: a request is carried out as a whole or not at all, that is no
// fault of the service (500), and the same request again ends in one record.
func TestWhoAskedLeavesInTheMiddle(t *testing.T) {
	e, db := stack(t, map[string]string{"RATE_LIMIT_RPS": "0"}), openTestDB(t)
	ani := made(t, e, partyAt+"/individual", `{"@type":"Individual","givenName":"Ani","familyName":"Pergi"}`)
	stamp := fmt.Sprint(time.Now().UnixNano())
	for _, kind := range []struct {
		name, path, body string
		record, key      string // how many there are of a request
		told             string // and how many events
	}{
		{"an action", orderAt + "/productOrder", strings.Replace(orderOf(ani, "Individual", ""), `{"@type":"ProductOrder",`, `{"@type":"ProductOrder","description":"%s",`, 1),
			`SELECT count(*) FROM "order_product_order" WHERE "description" = ?`, `SELECT count(*) FROM "action_done" WHERE "key" = ? AND "record_id" IS NOT NULL`,
			`SELECT count(DISTINCT "resource_id") FROM "outbox" WHERE "resource_id" IN (SELECT "id" FROM "order_product_order" WHERE "description" = ?)`},
		{"a plain POST", partyAt + "/individual", `{"@type":"Individual","givenName":"Ani","familyName":"%s"}`,
			`SELECT count(*) FROM "party_individual" WHERE "family_name" = ?`, `SELECT count(*) FROM "idempotency_key" WHERE "key" = ? AND "resource_id" IS NOT NULL`,
			`SELECT count(DISTINCT "resource_id") FROM "outbox" WHERE "resource_id" IN (SELECT "id" FROM "party_individual" WHERE "family_name" = ?)`},
	} {
		begin := time.Now()
		for i := range 5 {
			if w := sendKeyed(e, kind.path, fmt.Sprintf("warm-%d-%s", i, stamp), fmt.Sprintf(kind.body, "warm")); w.Code != http.StatusCreated {
				t.Fatalf("%s: %d %s", kind.name, w.Code, w.Body)
			}
		}
		usual := time.Since(begin) / 5
		codes := map[int]int{}
		for i := range 200 {
			mark := fmt.Sprintf("leaves-%d-%s", i, stamp)
			body := fmt.Sprintf(kind.body, mark)
			w := leaving(e, http.MethodPost, kind.path, mark, body, rand.N(usual*5/4))
			codes[w.Code]++
			if w.Code != http.StatusCreated && w.Code != 499 {
				t.Errorf("%s: %d %s", kind.name, w.Code, w.Body)
			}
			// in one statement: a commit that was on its way when the caller left may end while this looks
			var there, known, told int64
			if err := db.Raw(`SELECT (`+kind.record+`), (`+kind.key+`), (`+kind.told+`)`, mark, mark, mark).Row().Scan(&there, &known, &told); err != nil {
				t.Fatal(err)
			}
			if there > 1 || known != there || told != there || w.Code == http.StatusCreated && there != 1 {
				t.Errorf("%s, answered %d: %d records, %d keys, %d with events", kind.name, w.Code, there, known, told)
			}
			if again := sendKeyed(e, kind.path, mark, body); again.Code >= 300 || count(t, db, kind.record, mark) != 1 {
				t.Errorf("%s, once more: %d %s", kind.name, again.Code, again.Body)
			}
		}
		t.Logf("%s takes %v; answers: %v", kind.name, usual, codes)
		if codes[499] < 30 {
			t.Errorf("%s: only %d of 200 were left in the middle", kind.name, codes[499])
		}
	}
	codes := map[int]int{}
	send(e, http.MethodGet, orderAt+"/productOrder?limit=20", testKey, "")
	begin := time.Now()
	for range 5 {
		send(e, http.MethodGet, orderAt+"/productOrder?limit=20", testKey, "")
	}
	usual := time.Since(begin) / 5
	for range 300 {
		codes[leaving(e, http.MethodGet, orderAt+"/productOrder?limit=20", "", "", rand.N(usual*5/4)).Code]++
	}
	t.Logf("a list takes %v; answers: %v", usual, codes)
	if codes[http.StatusOK]+codes[499] != 300 {
		t.Errorf("a list: %v", codes)
	}
}

// leaving sends a request whose caller is gone after a while.
func leaving(e *gin.Engine, method, path, key, body string, after time.Duration) *httptest.ResponseRecorder {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	r := httptest.NewRequest(method, path, strings.NewReader(body)).WithContext(ctx)
	r.Header.Set("X-API-Key", testKey)
	if body != "" {
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Idempotency-Key", key)
	}
	defer time.AfterFunc(after, cancel).Stop()
	w := httptest.NewRecorder()
	e.ServeHTTP(w, r)
	return w
}
