//go:build integration

package app

import (
	"fmt"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
)

// Actions of a domain with effects on other records (02-daftar-kemampuan.md, T5): all of it happens in one transaction
// or nothing does, the managed attributes, the history and the audit log are written as a step writes them, and taking
// an action back puts every record back.

const depot = "/api/depot/v1/"

func TestGoodsComeInAndGoOut(t *testing.T) {
	inBothShapes(t, map[string]string{"DB_MAX_OPEN": "6", "DB_MAX_IDLE": "1"}, func(t *testing.T, h *house) {
		db := people(t)
		v := h.visitor().signIn("ana")
		stock := func(id string) string {
			t.Helper()
			return fmt.Sprint(v.want(200, "GET", depot+"item/"+id, "")["stock"])
		}
		moves := func() string {
			t.Helper()
			return strings.Join(rows(t, db, `SELECT concat_ws(' ', item_id, quantity::float8, delivery_id) FROM depot_movement WHERE deleted_at IS NULL ORDER BY at, id`), "; ")
		}

		// goods come in: more in stock, a line of what happened, and the delivery says what was counted
		out, received := v.step(200, depot+"delivery/dlv-1/receive", `{"found":24.5}`, "in")
		if out["status"] != "received" || fmt.Sprint(out["counted"]) != "24.5" || out["receivedAt"] == nil || received == "" {
			t.Fatalf("received: %v, line %q", out, received)
		}
		if got := stock("item-bolt"); got != "124.5" {
			t.Errorf("in stock after 24.5 came in: %s", got)
		}
		if got := moves(); got != "item-bolt 24.5 dlv-1" {
			t.Errorf("movements: %s", got)
		}
		if _, line := v.step(200, depot+"delivery/dlv-1/receive", `{"found":24.5}`, "in"); line != received || stock("item-bolt") != "124.5" {
			t.Errorf("the same request again: line %q, stock %s", line, stock("item-bolt"))
		}
		v.want(422, "POST", depot+"delivery/dlv-1/receive", `{"found":1}`, "Idempotency-Key", "in")
		v.want(400, "POST", depot+"delivery/dlv-1/receive", `{}`)
		v.want(400, "POST", depot+"delivery/dlv-1/receive", `{"found":-1}`)
		if got := v.want(409, "POST", depot+"delivery/dlv-1/receive", `{"found":1}`); got["problem"] != "status" {
			t.Errorf("received twice: %v", got)
		}

		// goods go out, by what is written in the rows: all of them or none
		pick := func(lines string) string {
			t.Helper()
			return fmt.Sprint(v.want(201, "POST", depot+"pick", `{"purpose":"Uji","line":[`+lines+`]}`)["id"])
		}
		id := pick(`{"code":"BOLT","quantity":4.5},{"code":"NUT","quantity":0.1},{"code":"NUT","quantity":0.2}`)
		out, picked := v.step(200, depot+"pick/"+id+"/pick", "", "out")
		line, _ := out["line"].([]any)
		if out["status"] != "picked" || len(line) != 3 || line[0].(map[string]any)["from"] != "Baut 10 mm" || line[2].(map[string]any)["from"] != "Mur 10 mm" {
			t.Errorf("picked: %v", out)
		}
		if a, b := stock("item-bolt"), stock("item-nut"); a != "120" || b != "40.2" {
			t.Errorf("in stock after picking: %s and %s", a, b)
		}
		// once it is picked nobody changes or deletes it by hand (editable)
		if got := v.want(409, "PATCH", depot+"pick/"+id, `{"purpose":"Lain"}`); got["problem"] != "status" {
			t.Errorf("changed after it was picked: %v", got)
		}
		v.want(409, "DELETE", depot+"pick/"+id, "")
		if got := fmt.Sprint(v.want(200, "GET", depot+"pick/"+id+"/actions", "")["list"]); got != "[]" {
			t.Errorf("what can be done after it was picked: %s", got)
		}
		short := pick(`{"code":"BOLT","quantity":1},{"code":"NUT","quantity":40.3}`)
		if got := v.want(409, "POST", depot+"pick/"+short+"/pick", "", "Idempotency-Key", "short"); got["problem"] != "too-few" || got["message"] != "Barangnya tidak cukup" && got["detail"] != "Barangnya tidak cukup" {
			t.Errorf("too few of the second: %v", got)
		}
		if a, b := stock("item-bolt"), stock("item-nut"); a != "120" || b != "40.2" {
			t.Errorf("in stock after a refusal: %s and %s", a, b)
		}
		none := pick(`{"code":"SCREW","quantity":1}`)
		if got := v.want(409, "POST", depot+"pick/"+none+"/pick", ""); got["problem"] != "no-item" {
			t.Errorf("of a thing nobody knows: %v", got)
		}

		// taken back: what came in cannot be taken away while less is left, and what went out comes back
		if out, _ := v.step(200, depot+"pick/"+id+"/pick/undo", `{"done":"`+picked+`"}`, "out-back"); out["status"] != "open" {
			t.Errorf("picking taken back: %v", out)
		}
		if a, b := stock("item-bolt"), stock("item-nut"); a != "124.5" || b != "40.5" {
			t.Errorf("in stock after picking was taken back: %s and %s", a, b)
		}
		out, _ = v.step(200, depot+"delivery/dlv-1/receive/undo", `{"done":"`+received+`"}`, "in-back")
		if out["status"] != "planned" || out["counted"] != nil || out["receivedAt"] != nil || stock("item-bolt") != "100" || moves() != "" {
			t.Errorf("the delivery taken back: %v, stock %s, movements %q", out, stock("item-bolt"), moves())
		}
		v.step(200, depot+"delivery/dlv-1/receive/undo", `{"done":"`+received+`"}`, "in-back-again")
		if got := stock("item-bolt"); got != "100" {
			t.Errorf("taken back twice: %s", got)
		}

		// a plain step and an action with effects on the same record are taken back from the last too
		_, first := v.step(200, depot+"delivery/dlv-1/reject", `{"reason":"Rusak"}`, "reject")
		if got := v.want(409, "POST", depot+"delivery/dlv-1/receive", `{"found":1}`); got["problem"] != "status" {
			t.Errorf("received after it was rejected: %v", got)
		}
		v.step(200, depot+"delivery/dlv-1/reject/undo", `{"done":"`+first+`"}`, "reject-back")

		// a retired thing is not added to, and the delivery stays as it is
		v.step(200, depot+"item/item-bolt/retire", "", "retire")
		if got := v.want(409, "POST", depot+"delivery/dlv-1/receive", `{"found":1}`); got["problem"] != "retired" {
			t.Errorf("more of a retired thing: %v", got)
		}
		if got := v.want(200, "GET", depot+"delivery/dlv-1", ""); got["status"] != "planned" {
			t.Errorf("after a refusal: %v", got)
		}

		// two at once for the last of it
		id, other := pick(`{"code":"NUT","quantity":40}`), pick(`{"code":"NUT","quantity":40}`)
		var wait sync.WaitGroup
		got := make([]int, 2)
		for i, x := range []string{id, other} {
			wait.Go(func() { got[i], _, _ = v.ask("POST", depot+"pick/"+x+"/pick", "") })
		}
		wait.Wait()
		if slices.Sort(got); !slices.Equal(got, []int{200, 409}) || stock("item-nut") != "0.5" {
			t.Errorf("two at once: %v, stock %s", got, stock("item-nut"))
		}
	})
}

func TestMakingARecordIsAnAction(t *testing.T) {
	inBothShapes(t, map[string]string{"DB_MAX_OPEN": "4", "DB_MAX_IDLE": "1"}, func(t *testing.T, h *house) {
		db := people(t)
		v := h.visitor().signIn("ana")
		body := `{"item":{"id":"item-nut"},"quantity":3,"status":"received","counted":99}`
		out, made := v.step(201, depot+"delivery", body, "make")
		id := fmt.Sprint(out["id"])
		if out["status"] != "planned" || out["counted"] != nil || out["plannedAt"] == nil || !strings.HasPrefix(fmt.Sprint(out["number"]), "KRM-") || made == "" {
			t.Fatalf("made: %v, line %q", out, made)
		}
		if again, line := v.step(201, depot+"delivery", body, "make"); line != made || again["id"] != id {
			t.Errorf("the same request again: %v %q", again, line)
		}
		// a month later the key still counts: it is in the journal
		run(t, db, `UPDATE action_done SET created_at = created_at - interval '31 days'`)
		if again, _ := v.step(201, depot+"delivery", body, "make"); again["id"] != id {
			t.Errorf("a month later: %v", again)
		}
		if got := v.want(400, "POST", depot+"delivery", `{"quantity":3}`); len(got["errors"].([]any)) != 1 {
			t.Errorf("without a thing: %v", got)
		}
		v.want(422, "POST", depot+"delivery", `{"item":{"id":"item-none"},"quantity":3}`)

		gone, line := v.step(200, depot+"delivery/"+id+"/create/undo", `{"done":"`+made+`"}`, "unmake")
		if gone["id"] != id || line == "" {
			t.Errorf("taken back: %v, line %q", gone, line)
		}
		v.want(404, "GET", depot+"delivery/"+id, "")
		if again, same := v.step(200, depot+"delivery/"+id+"/create/undo", `{"done":"`+made+`"}`, "unmake"); again["id"] != id || same != line {
			t.Errorf("taken back again: %v %q", again, same)
		}
		v.step(200, depot+"delivery/"+id+"/create/undo", `{"done":"`+made+`"}`, "unmake-again")

		// the supplier is a record of another component: it has to be there, and is kept with its name
		seller := rows(t, db, `SELECT id FROM buy_supplier LIMIT 1`)[0]
		v.want(422, "POST", depot+"delivery", `{"item":{"id":"item-nut"},"quantity":3,"supplier":{"id":"nobody","@referredType":"Supplier"}}`)
		sent, _ := v.step(201, depot+"delivery", `{"item":{"id":"item-nut"},"quantity":3,"supplier":{"id":"`+seller+`","name":"Acme Industrial","@referredType":"Supplier"}}`, "of-somebody")
		if ref, _ := sent["supplier"].(map[string]any); ref["id"] != seller || ref["name"] != "Acme Industrial" || ref["@referredType"] != "Supplier" {
			t.Errorf("a delivery of a supplier: %v", sent)
		}
		if got := v.want(200, "GET", depot+"delivery?filter="+url.QueryEscape(`$[?(@.supplier.id=='`+seller+`')]`), ""); len(got["list"].([]any)) != 1 {
			t.Errorf("deliveries of that supplier: %v", got)
		}
		again := fmt.Sprint(sent["id"])
		v.want(200, "PATCH", depot+"delivery/"+again, `{"supplier":null}`)
		if got := v.want(200, "GET", depot+"delivery/"+again, ""); got["supplier"] != nil {
			t.Errorf("without a supplier: %v", got)
		}
		if got := rows(t, db, `SELECT count(*)::text FROM depot_delivery_supplier`); got[0] != "0" {
			t.Errorf("rows nothing refers to: %v", got)
		}

		// one that somebody has worked with since stays
		out, made = v.step(201, depot+"delivery", body, "make-another")
		id = fmt.Sprint(out["id"])
		v.want(200, "PATCH", depot+"delivery/"+id, `{"quantity":4}`)
		if got := v.want(409, "POST", depot+"delivery/"+id+"/create/undo", `{"done":"`+made+`"}`); got["problem"] != "changed-since" {
			t.Errorf("changed since it was made: %v", got)
		}
		v.want(200, "GET", depot+"delivery/"+id, "")
	})
}

func TestAnActionReachesAsFarAsTheRightToIt(t *testing.T) {
	inBothShapes(t, map[string]string{"DB_MAX_OPEN": "4", "DB_MAX_IDLE": "1"}, func(t *testing.T, h *house) {
		db := people(t)
		// cika plans at the sites in the west: ins-1 and not ins-3
		cika := h.visitor().signIn("cika")
		cika.want(404, "POST", inspection+"ins-3/replace", `{"cancelReason":"Bukan wilayahnya"}`)
		if got := rows(t, db, `SELECT status FROM check_inspection WHERE id = 'ins-3'`); got[0] != "Not Started" {
			t.Errorf("out of reach, and changed all the same: %v", got)
		}
		ana := h.visitor().signIn("ana")
		out, _ := ana.step(200, inspection+"ins-2/replace", `{"cancelReason":"Salah jadwal"}`, "replace")
		if out["status"] != "Cancelled" || out["cancelReason"] != "Salah jadwal" {
			t.Fatalf("replaced: %v", out)
		}
		history := rows(t, db, `SELECT concat_ws(' ', i.site_id, i.status, h.from_status, '->', h.to_status, h.reason, h.actor_id) FROM check_inspection_history h JOIN check_inspection i ON i.id = h.inspection_id WHERE i.site_id = 'site-b' ORDER BY i.status, h.occurred_at`)
		if want := []string{"site-b Cancelled Not Started -> Cancelled Salah jadwal per-admin", "site-b Not Started -> Not Started per-admin"}; !slices.Equal(history, want) {
			t.Errorf("history:\n%q\nwant\n%q", history, want)
		}
		audit := rows(t, db, `SELECT concat_ws(' ', action, nullif(object_key = 'ins-2', false), actor_id) FROM check_audit_entry WHERE object_type = 'inspection' AND actor_id IS NOT NULL ORDER BY action`)
		if want := []string{"create per-admin", "replace t per-admin"}; !slices.Equal(audit, want) {
			t.Errorf("audit log: %q, want %q", audit, want)
		}
		if got := fmt.Sprint(ana.want(200, "GET", inspection+"ins-1/actions", "")["list"]); !strings.Contains(got, "replace") {
			t.Errorf("what can be done to a record: %s", got)
		}
	})
}
