//go:build integration

package app

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"example.com/golden/parts/internal/parts/model"
	"example.com/golden/parts/internal/platform/database"
	"example.com/golden/parts/internal/platform/filter"
)

// What 02-daftar-kemampuan.md, 5 says of locks, searches and numbers, on a real database, with the parts of the
// tests (internal/ir/testdata/parts.oas.yaml and parts.behavior.yaml). Every test makes records of its own, so
// that none depends on another or on what an earlier run left.

const partsAPI = "/tmf-api/parts/v5"

var stamp = time.Now().UnixNano()

// mine is a value nobody else has: of this test, in this run.
func mine(t *testing.T, what string) string {
	return fmt.Sprintf("%s-%s-%d", what, t.Name()[4:], stamp)
}

// asks sends a request, and stops the test unless the answer is want.
func asks(t *testing.T, e *gin.Engine, method, path, body string, want int) map[string]any {
	t.Helper()
	w := send(e, method, partsAPI+path, testKey, body)
	if w.Code != want {
		t.Fatalf("%s %s: %d %.500s", method, path, w.Code, w.Body)
	}
	var out map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	return out
}

func idIn(record map[string]any) string { id, _ := record["id"].(string); return id }

// idsOf are the ids of a list, in order.
func idsOf(t *testing.T, e *gin.Engine, path string) []string {
	t.Helper()
	w := send(e, http.MethodGet, partsAPI+path, testKey, "")
	var items []struct{ ID string }
	if err := json.Unmarshal(w.Body.Bytes(), &items); err != nil || w.Code != http.StatusOK {
		t.Fatalf("GET %s: %d %.300s", path, w.Code, w.Body)
	}
	out := make([]string, len(items))
	for i, item := range items {
		out[i] = item.ID
	}
	slices.Sort(out)
	return out
}

func sameIDs(t *testing.T, what string, got []string, want ...string) {
	t.Helper()
	if slices.Sort(want); !slices.Equal(got, want) {
		t.Errorf("%s: %v, not %v", what, got, want)
	}
}

func shelfWith(goods string, level int) string {
	return fmt.Sprintf(`{"name":"Rak","shelfState":"open","level":{"amount":%d,"units":"pcs"},"goods":{"product":{"id":%q,"name":"Barang"}}}`, level, goods)
}

// bookingOf asks for one of each of goods, in this order.
func bookingOf(goods ...string) string {
	items := make([]string, len(goods))
	for i, g := range goods {
		items[i] = fmt.Sprintf(`{"id":"%d","goods":{"product":{"id":%q}},"wanted":{"amount":1,"units":"pcs"}}`, i+1, g)
	}
	return `{"bookingItem":[` + strings.Join(items, ",") + `]}`
}

// orderOf is a part order of people: role, id, role, id, …; with id, the one its client chose.
func orderOf(id string, people ...string) string {
	related := []string{}
	for i := 0; i+1 < len(people); i += 2 {
		related = append(related, fmt.Sprintf(`{"role":%q,"who":{"id":%q,"name":"Orang","@type":"PersonRef","@referredType":"Person"}}`, people[i], people[i+1]))
	}
	chosen := ""
	if id != "" {
		chosen = fmt.Sprintf(`"id":%q,`, id)
	}
	return `{` + chosen + `"relatedPerson":[` + strings.Join(related, ",") + `],"partOrderItem":[{"id":"1","quantity":1,"product":{"id":"g-1","name":"Lamp"}}]}`
}

// byHand is a connection of the test itself, for what the service does not say.
func byHand(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := database.Open(context.Background(), database.Config{URL: os.Getenv("TEST_DATABASE_URL"), MaxOpen: 2, MaxIdle: 1, Logger: slog.New(slog.DiscardHandler)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if c, err := db.DB(); err == nil {
			_ = c.Close()
		}
	})
	return db
}

func deadlocks(t *testing.T, db *gorm.DB) int64 {
	t.Helper()
	var n int64
	if err := db.Raw(`SELECT "deadlocks" FROM "pg_stat_database" WHERE "datname" = current_database()`).Scan(&n).Error; err != nil {
		t.Fatal(err)
	}
	return n
}

// Booking and releasing at once, half of the bookings naming the goods the other way round: everybody takes the
// locks in one order (by table, then by id), so nobody waits for ever, and the shelves end as they have to.
func TestLocksInOneOrder(t *testing.T) {
	e := stack(t, map[string]string{"RATE_LIMIT_RPS": "0"})
	db := byHand(t)
	lamp, chair := mine(t, "lamp"), mine(t, "chair")
	shelves := []string{idIn(asks(t, e, "POST", "/shelf", shelfWith(lamp, 1000), 201)), idIn(asks(t, e, "POST", "/shelf", shelfWith(chair, 1000), 201))}
	before := deadlocks(t, db)

	var mu sync.Mutex
	var booked []string
	wrong := []string{}
	book := func(i int) {
		goods := []string{lamp, chair}
		if i%2 == 1 {
			goods = []string{chair, lamp}
		}
		w := send(e, http.MethodPost, partsAPI+"/booking", testKey, bookingOf(goods...))
		var made struct{ ID, BookingState string }
		_ = json.Unmarshal(w.Body.Bytes(), &made)
		mu.Lock()
		defer mu.Unlock()
		if w.Code != http.StatusCreated || made.ID == "" || made.BookingState != "held" { // there is enough of everything
			wrong = append(wrong, fmt.Sprintf("book: %d %.1500s", w.Code, w.Body))
			return
		}
		booked = append(booked, made.ID)
	}
	var wg sync.WaitGroup
	for i := range 20 {
		wg.Go(func() { book(i) })
	}
	wg.Wait()
	if len(booked) != 20 {
		t.Fatalf("%d of 20 booked: %v", len(booked), wrong)
	}
	first := slices.Clone(booked)
	for i := range 20 {
		wg.Go(func() { book(i) })
		wg.Go(func() {
			if w := send(e, http.MethodPost, partsAPI+"/booking/"+first[i]+"/release", testKey, ""); w.Code != http.StatusOK {
				mu.Lock()
				wrong = append(wrong, fmt.Sprintf("release: %d %.200s", w.Code, w.Body))
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	for _, w := range wrong {
		t.Error(w)
	}
	for _, id := range shelves {
		level, _ := asks(t, e, "GET", "/shelf/"+id, "", 200)["level"].(map[string]any)
		if fmt.Sprint(level["amount"]) != "980" { // 1000, 40 booked, 20 of them released
			t.Errorf("shelf %s: %v", id, level)
		}
	}
	time.Sleep(2 * time.Second) // what a backend counts reaches pg_stat_database within a second of its going idle
	if after := deadlocks(t, db); after != before {
		t.Errorf("%d deadlocks", after-before)
	}
}

// Lists are searched through references: the customer of an order is a row of its own, and the goods of a shelf
// are two references away. Only filter= (3.11); what it does not know is a 400, never every record.
func TestSearchesThroughReferences(t *testing.T) {
	e := stack(t, map[string]string{"RATE_LIMIT_RPS": "0"})
	ani, budi := mine(t, "ani"), mine(t, "budi")
	one := idIn(asks(t, e, "POST", "/partOrder", orderOf("", "Customer", ani, "Seller", budi), 201))
	two := idIn(asks(t, e, "POST", "/partOrder", orderOf("", "Customer", budi, "Seller", ani), 201))
	three := idIn(asks(t, e, "POST", "/partOrder", orderOf("", "Customer", ani), 201))
	customer := func(who string) string {
		return "/partOrder?limit=100&filter=" + url.QueryEscape("relatedPerson[?(@.role=='Customer' && @.who.id=='"+who+"')]")
	}
	sameIDs(t, "orders of ani", idsOf(t, e, customer(ani)), one, three) // not two, where ani sells
	sameIDs(t, "orders of budi", idsOf(t, e, customer(budi)), two)
	asks(t, e, "PATCH", "/partOrder/"+three, `{"relatedPerson":[{"role":"Customer","who":{"id":"`+budi+`","name":"Orang","@type":"PersonRef","@referredType":"Person"}}]}`, 200)
	sameIDs(t, "orders of ani after the change", idsOf(t, e, customer(ani)), one)
	sameIDs(t, "orders of budi after the change", idsOf(t, e, customer(budi)), two, three)
	for _, unknown := range []string{"relatedPerson[?(@.rank=='Customer')]", "$[?(@.customer=='" + ani + "')]", "relatedPerson[?(@.who.id=="} {
		if w := send(e, http.MethodGet, partsAPI+"/partOrder?filter="+url.QueryEscape(unknown), testKey, ""); w.Code != http.StatusBadRequest {
			t.Errorf("filter=%s: %d %.200s", unknown, w.Code, w.Body)
		}
	}

	lamp, chair := mine(t, "lamp"), mine(t, "chair")
	near := idIn(asks(t, e, "POST", "/shelf", shelfWith(lamp, 3), 201))
	asks(t, e, "POST", "/shelf", shelfWith(chair, 3), 201)
	far := idIn(asks(t, e, "POST", "/shelf", shelfWith(lamp, 9), 201))
	sameIDs(t, "shelves of the lamp", idsOf(t, e, "/shelf?limit=100&filter="+url.QueryEscape("$[?(@.goods.product.id=='"+lamp+"')]")), near, far)

	// however many records there are, the database finds them by the indexes of the references
	db := byHand(t)
	searchUses(t, db, model.PartOrderTree(), "relatedPerson[?(@.role=='Customer' && @.who.id=='"+ani+"')]", "ix_parts_person_ref_or_person_role_ref_ref_id")
	searchUses(t, db, model.ShelfTree(), "$[?(@.goods.product.id=='"+lamp+"')]", "ix_parts_goods_ref_ref_id")
}

// searchUses: the search of a list starts from an index. The tables of the tests are small, so the planner is
// told not to read whole tables, as it would not with many rows.
func searchUses(t *testing.T, db *gorm.DB, tree *filter.Tree, expression, index string) {
	t.Helper()
	q, err := filter.BuildTree(tree, url.Values{"filter": {expression}}, filter.Limits{})
	if err != nil {
		t.Fatal(err)
	}
	var where []string
	var args []any
	for _, c := range q.Where {
		where, args = append(where, "("+c.SQL+")"), append(args, c.Args...)
	}
	var plan []string
	err = db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SET LOCAL enable_seqscan = off").Error; err != nil {
			return err
		}
		return tx.Raw(`EXPLAIN SELECT "id" FROM "`+tree.Table+`" WHERE `+strings.Join(where, " AND "), args...).Scan(&plan).Error
	})
	if err != nil {
		t.Fatal(err)
	}
	if text := strings.Join(plan, "\n"); !strings.Contains(text, index) {
		t.Errorf("%s does not use %s:\n%s", expression, index, text)
	}
}

// Numbers given at the same moment are never the same, and an id its client chose is taken as it is.
func TestNumbersAtOnce(t *testing.T) {
	e := stack(t, map[string]string{"RATE_LIMIT_RPS": "0"})
	chosen := mine(t, "PO")
	ids, codes := make([]string, 20), make([]int, 20)
	var wg sync.WaitGroup
	for i := range 20 {
		wg.Go(func() {
			id := ""
			if i%4 == 3 {
				id = fmt.Sprintf("%s-%d", chosen, i)
			}
			w := send(e, http.MethodPost, partsAPI+"/partOrder", testKey, orderOf(id, "Customer", mine(t, "c")))
			var made struct{ ID string }
			_ = json.Unmarshal(w.Body.Bytes(), &made)
			ids[i], codes[i] = made.ID, w.Code
		})
	}
	wg.Wait()
	numbered := regexp.MustCompile(`^PO-\d{4}-\d{4,}$`)
	seen := map[string]bool{}
	for i, id := range ids {
		switch {
		case codes[i] != http.StatusCreated:
			t.Errorf("order %d: %d", i, codes[i])
		case seen[id]:
			t.Errorf("%s twice", id)
		case i%4 == 3 && id != fmt.Sprintf("%s-%d", chosen, i):
			t.Errorf("the id its client chose became %q", id)
		case i%4 != 3 && !numbered.MatchString(id):
			t.Errorf("number %q", id)
		}
		seen[id] = true
	}
}
