//go:build integration

package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

// References between components on a real database (01-yaml-aplikasi.md, 3.7), in both shapes of the
// application: every component in one process, and orders and bills in a process of their own that asks the other
// one over HTTP. The application is the one scripts/references.sh generates.

const (
	partyAt   = "/tmf-api/partyManagement/v5"
	catalogAt = "/tmf-api/productCatalogManagement/v5"
	orderAt   = "/tmf-api/productOrdering/v5"
	billAt    = "/tmf-api/customerBill/v5"
)

// shape is the application one way or the other: where people and offerings are made, and where orders and bills go.
type shape struct {
	name           string
	owners, orders *gin.Engine
	away           func() // stops the process of the owners; nil when there is none of its own
}

func shapes(t *testing.T) []shape {
	t.Helper()
	one := stack(t, map[string]string{"RATE_LIMIT_RPS": "0"})
	// the owners never ask for orders here, but every process has to know where every component is
	owners := stack(t, map[string]string{"RATE_LIMIT_RPS": "0", "COMPONENTS": "party,catalog", "PEERS": "order=http://127.0.0.1:9,bill=http://127.0.0.1:9"})
	server := httptest.NewServer(owners)
	t.Cleanup(server.Close)
	orders := stack(t, map[string]string{"RATE_LIMIT_RPS": "0", "COMPONENTS": "order,bill", "PEERS": "party=" + server.URL + ",catalog=" + server.URL})
	return []shape{{name: "in one process", owners: one, orders: one}, {name: "in two processes", owners: owners, orders: orders, away: server.Close}}
}

// made creates a record and gives its id.
func made(t *testing.T, e *gin.Engine, path, body string) string {
	t.Helper()
	w := send(e, http.MethodPost, path, testKey, body)
	var out struct{ ID string }
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || w.Code != http.StatusCreated || out.ID == "" {
		t.Fatalf("POST %s: %d %.300s", path, w.Code, w.Body)
	}
	return out.ID
}

// orderOf names a customer, and with an offering a line that has it.
func orderOf(customer, kind, offering string) string {
	party := fmt.Sprintf(`{"@type":"PartyRef","id":%q,"@referredType":%q}`, customer, kind)
	if kind == "" {
		party = fmt.Sprintf(`{"@type":"PartyRef","id":%q}`, customer)
	}
	line := `{"@type":"ProductOrderItem","id":"1"}`
	if offering != "" {
		line = fmt.Sprintf(`{"@type":"ProductOrderItem","id":"1","productOffering":{"@type":"ProductOfferingRef","id":%q}}`, offering)
	}
	return `{"@type":"ProductOrder","relatedParty":[{"@type":"RelatedPartyRefOrPartyRoleRef","role":"Seller","partyOrPartyRole":{"@type":"PartyRef","id":"nobody"}},` +
		`{"@type":"RelatedPartyRefOrPartyRoleRef","role":"Customer","partyOrPartyRole":` + party + `}],"productOrderItem":[` + line + `]}`
}

// billOf is what the address of the action "issue" is sent.
func billOf(customer, kind string) string {
	return fmt.Sprintf(`{"@type":"CustomerBill","relatedParty":[{"@type":"RelatedPartyRefOrPartyRoleRef","role":"Customer","partyOrPartyRole":{"@type":"PartyRef","id":%q,"name":"Ani","@referredType":%q}}],`+
		`"taxIncludedAmount":{"unit":"IDR","value":1700000},"subject":"Pesanan"}`, customer, kind)
}

type answer struct {
	ID, Problem, Component string
	Errors                 []struct{ Path, Code string }
}

func read(w *httptest.ResponseRecorder) answer {
	var out answer
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	return out
}

var stamp = time.Now().UnixNano()

func TestReferencesInBothShapes(t *testing.T) {
	for _, s := range shapes(t) {
		t.Run(s.name, func(t *testing.T) {
			ani := made(t, s.owners, partyAt+"/individual", `{"@type":"Individual","givenName":"Ani","familyName":"Wulandari"}`)
			toko := made(t, s.owners, partyAt+"/organization", `{"@type":"Organization","name":"Toko Maju"}`)
			kursi := made(t, s.owners, catalogAt+"/productOffering",
				fmt.Sprintf(`{"@type":"ProductOffering","name":"Kursi %s %d","lifecycleStatus":"Active","lastUpdate":"2024-01-01T00:00:00Z"}`, strings.Fields(s.name)[1], stamp))
			for _, c := range []struct {
				what, body string
				status     int
				path       string
			}{
				{"there, and may be seen", orderOf(ani, "Individual", kursi), http.StatusCreated, ""},
				{"an organization", orderOf(toko, "Organization", kursi), http.StatusCreated, ""},
				{"without saying which", orderOf(toko, "", kursi), http.StatusCreated, ""},
				{"not there", orderOf("par-none", "Individual", kursi), http.StatusUnprocessableEntity, "relatedParty[1].partyOrPartyRole"},
				{"a person said to be an organization", orderOf(ani, "Organization", kursi), http.StatusUnprocessableEntity, "relatedParty[1].partyOrPartyRole"},
				{"an offering that is not there", orderOf(ani, "Individual", "off-none"), http.StatusUnprocessableEntity, "productOrderItem[0].productOffering"},
			} {
				w := send(s.orders, http.MethodPost, orderAt+"/productOrder", testKey, c.body)
				got := read(w)
				if w.Code != c.status || c.path != "" && (len(got.Errors) != 1 || got.Errors[0].Path != c.path || got.Errors[0].Code != "reference") {
					t.Errorf("%s: %d %.400s", c.what, w.Code, w.Body)
				}
			}

			// the address of an action says the same of a customer as the POST of a collection
			for _, c := range []struct {
				what, body string
				status     int
			}{
				{"there", billOf(ani, "Individual"), http.StatusCreated},
				{"not there", billOf("par-none", "Individual"), http.StatusUnprocessableEntity},
				{"a person said to be an organization", billOf(ani, "Organization"), http.StatusUnprocessableEntity},
			} {
				w := send(s.orders, http.MethodPost, billAt+"/customerBill/issue", testKey, c.body)
				got := read(w)
				if w.Code != c.status || w.Code >= 300 && (len(got.Errors) != 1 || got.Errors[0].Path != "relatedParty[0].partyOrPartyRole" || got.Errors[0].Code != "reference") {
					t.Errorf("a bill for a customer %s: %d %.400s", c.what, w.Code, w.Body)
				}
			}

			// the same POST once more gets the first answer, even after the record it names has gone
			key := fmt.Sprintf("refs-%s-%d", strings.Fields(s.name)[1], stamp)
			first := sendKeyed(s.orders, orderAt+"/productOrder", key, orderOf(ani, "Individual", ""))
			if first.Code != http.StatusCreated {
				t.Fatalf("with a key: %d %s", first.Code, first.Body)
			}
			billed := sendKeyed(s.orders, billAt+"/customerBill/issue", key, billOf(ani, "Individual"))
			if billed.Code != http.StatusCreated {
				t.Fatalf("a bill with a key: %d %s", billed.Code, billed.Body)
			}
			if w := send(s.owners, http.MethodDelete, partyAt+"/individual/"+ani, testKey, ""); w.Code != http.StatusNoContent {
				t.Fatalf("delete: %d %s", w.Code, w.Body)
			}
			if again := sendKeyed(s.orders, orderAt+"/productOrder", key, orderOf(ani, "Individual", "")); again.Code >= 300 || read(again).ID != read(first).ID {
				t.Errorf("again: %d %s", again.Code, again.Body)
			}
			if w := send(s.orders, http.MethodPost, orderAt+"/productOrder", testKey, orderOf(ani, "Individual", "")); w.Code != http.StatusUnprocessableEntity {
				t.Errorf("a new order for whom is gone: %d %s", w.Code, w.Body)
			}
			if again := sendKeyed(s.orders, billAt+"/customerBill/issue", key, billOf(ani, "Individual")); again.Code >= 300 || read(again).ID != read(billed).ID {
				t.Errorf("the bill again: %d %s", again.Code, again.Body)
			}
			bill := read(billed).ID
			for _, k := range []string{"", key + "-new"} {
				if w := sendKeyed(s.orders, billAt+"/customerBill/issue", k, billOf(ani, "Individual")); w.Code != http.StatusUnprocessableEntity || len(read(w).Errors) != 1 {
					t.Errorf("a new bill for whom is gone, key %q: %d %s", k, w.Code, w.Body)
				}
			}
			// what names nobody anew goes on: the credit note gets the customer of the bill, who is gone
			if w := send(s.orders, http.MethodPost, billAt+"/customerBill/"+bill+"/withdraw", testKey, ""); w.Code != http.StatusOK {
				t.Errorf("the bill of whom is gone is withdrawn: %d %s", w.Code, w.Body)
			}

			if s.away == nil {
				return
			}
			kept := made(t, s.orders, orderAt+"/productOrder", orderOf(toko, "Organization", ""))
			s.away()
			if w := send(s.orders, http.MethodPost, orderAt+"/productOrder", testKey, orderOf(toko, "Organization", "")); w.Code != http.StatusServiceUnavailable ||
				read(w).Problem != "component-down" || read(w).Component != "party" || w.Header().Get("Retry-After") == "" {
				t.Errorf("the owner away: %d %s", w.Code, w.Body)
			}
			if w := send(s.orders, http.MethodPost, billAt+"/customerBill/issue", testKey, billOf(toko, "Organization")); w.Code != http.StatusServiceUnavailable ||
				read(w).Problem != "component-down" || read(w).Component != "party" || w.Header().Get("Retry-After") == "" {
				t.Errorf("a bill, the owner away: %d %s", w.Code, w.Body)
			}
			if w := send(s.orders, http.MethodPatch, orderAt+"/productOrder/"+kept, testKey, `{"description":"tetap bisa diubah"}`); w.Code != http.StatusOK {
				t.Errorf("a change that names nothing new: %d %s", w.Code, w.Body)
			}
		})
	}
}

// Twenty orders at once with two connections: nothing waits for ever, because nothing is held while owners are
// asked.
func TestReferencesWithFewConnections(t *testing.T) {
	e := stack(t, map[string]string{"RATE_LIMIT_RPS": "0", "DB_MAX_OPEN": "2", "DB_MAX_IDLE": "2"})
	ani := made(t, e, partyAt+"/individual", `{"@type":"Individual","givenName":"Ani","familyName":"Sekarang"}`)
	codes := make([]int, 20)
	var wg sync.WaitGroup
	done := make(chan struct{})
	for i := range codes {
		wg.Go(func() {
			customer := ani
			if i%2 == 1 {
				customer = "par-none"
			}
			codes[i] = send(e, http.MethodPost, orderAt+"/productOrder", testKey, orderOf(customer, "Individual", "")).Code
		})
	}
	go func() { wg.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(60 * time.Second):
		t.Fatal("twenty orders did not end within a minute")
	}
	for i, code := range codes {
		if want := map[bool]int{true: http.StatusCreated, false: http.StatusUnprocessableEntity}[i%2 == 0]; code != want {
			t.Errorf("order %d: %d", i, code)
		}
	}
}

func sendKeyed(e *gin.Engine, path, key, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	r.Header.Set("X-API-Key", testKey)
	r.Header.Set("Content-Type", "application/json")
	if key != "" {
		r.Header.Set("Idempotency-Key", key)
	}
	w := httptest.NewRecorder()
	e.ServeHTTP(w, r)
	return w
}
