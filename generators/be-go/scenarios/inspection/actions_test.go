//go:build integration

package app

import (
	"fmt"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

// can is what the service says somebody can do with a record now.
func (w *world) can(login, record string) string {
	w.t.Helper()
	list, _ := w.want(200, login, "GET", record+"/actions", "")["list"].([]any)
	return texts(list)
}

func TestActions(t *testing.T) {
	w := people(t)
	person := "/person/per-other"

	// what it asks for has to be there, and only that counts
	check(t, "without a reason", problems(w.want(400, "ana", "POST", person+"/deactivate", "")), "statusReason required")
	check(t, "a blank one", problems(w.want(400, "ana", "POST", person+"/deactivate", `{"statusReason":"  "}`)), "statusReason required")
	w.want(400, "ana", "POST", person+"/deactivate", `{"statusReason":"`+strings.Repeat("x", 501)+`"}`)
	w.want(403, "cika", "POST", person+"/deactivate", `{"statusReason":"x"}`)
	w.want(404, "ana", "POST", "/person/nobody/deactivate", `{"statusReason":"x"}`)
	out := w.want(200, "ana", "POST", person+"/deactivate", `{"statusReason":"Pindah","name":"Lain"}`)
	check(t, "deactivated", []any{out["status"], out["statusReason"], out["name"]}, []any{"inactive", "Pindah", "Oki Petugas"})
	w.refused(409, "status", "ana", "POST", person+"/deactivate", `{"statusReason":"Pindah"}`)
	check(t, "what is left", w.can("ana", person), "update activate")
	out = w.want(200, "ana", "POST", person+"/activate", "")
	check(t, "activated", []any{out["status"], out["statusReason"]}, []any{"active", nil})

	// the status changes in no other way
	w.want(200, "ana", "PATCH", person, `{"status":"inactive","statusReason":"x"}`)
	check(t, "by hand", w.count(`SELECT count(*) FROM person WHERE status <> 'active'`), 0)
	check(t, "at birth", w.want(201, "ana", "POST", "/person", `{"name":"Baru","login":"baru","status":"inactive"}`)["status"], "active")

	// the version somebody has seen, and a request that is sent twice
	rec := w.do("ana", "GET", person, "")
	seen := rec.Header().Get("ETag")
	w.want(200, "ana", "PATCH", person, `{"name":"Oki"}`)
	w.want(412, "ana", "POST", person+"/deactivate", `{"statusReason":"x"}`, "If-Match", seen)
	for range 2 {
		w.want(200, "ana", "POST", person+"/deactivate", `{"statusReason":"x"}`, "Idempotency-Key", "once")
	}
	check(t, "done once", w.count(`SELECT count(*) FROM audit_entry WHERE action = 'deactivate' AND object_key = 'per-other' AND reason = 'x'`), 1)
	check(t, "reached by rights only", w.do("wawan", "GET", person+"/actions", "").Code, 403)
}

func TestActionsOnInspections(t *testing.T) {
	w := people(t)
	w.want(422, "ana", "POST", ins+"/assign", `{"inspector":{"id":"nobody"}}`)
	check(t, "whom", problems(w.want(400, "ana", "POST", ins+"/assign", `{"reason":"Cuti"}`)), "inspector required")
	out := w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-check"},"reason":"Cuti"}`)
	check(t, "assigned", []any{at(out, "inspector.id"), out["status"]}, []any{"per-check", "Not Started"})
	check(t, "in the history", w.count(`SELECT count(*) FROM inspection_history WHERE inspection_id = 'ins-1' AND from_status = 'Not Started' AND to_status = 'Not Started' AND inspector_id = 'per-check' AND actor_id = 'per-admin' AND reason = 'Cuti'`), 1)

	// somebody who is not active can no longer be asked
	w.want(200, "ana", "POST", "/person/per-other/deactivate", `{"statusReason":"Pindah"}`)
	w.want(422, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-other"}}`)

	w.want(404, "cika", "POST", "/inspection/ins-3/cancel", `{"cancelReason":"x"}`) // in the east
	w.want(200, "cika", "POST", "/inspection/ins-2/cancel", `{"cancelReason":"Ditutup"}`)
	w.refused(409, "status", "cika", "POST", "/inspection/ins-2/cancel", `{"cancelReason":"Ditutup"}`)
	check(t, "why", w.count(`SELECT count(*) FROM inspection_history WHERE inspection_id = 'ins-2' AND to_status = 'Cancelled' AND reason = 'Ditutup'`), 1)
}

func TestActionsCopy(t *testing.T) {
	w := people(t)
	rec := w.do("ana", "POST", door+"/newVersion", "", "Idempotency-Key", "copy")
	next := object(rec)
	check(t, "copy", []any{rec.Code, next["number"], next["status"], next["publishedAt"], next["changeNote"], at(next, "sheet.id"), at(next, "field.4.code"), at(next, "condition.1.value")},
		[]any{201, 2, "Draft", nil, nil, "sht-door", "ttd", "fail"})
	check(t, "where", rec.Header().Get("Location"), base+"/sheetVersion/"+next["id"].(string))
	again := object(w.do("ana", "POST", door+"/newVersion", "", "Idempotency-Key", "copy"))
	check(t, "once more", again["id"], next["id"])
	w.refused(409, "exists", "ana", "POST", door+"/newVersion", "")
	w.refused(409, "status", "ana", "POST", "/sheetVersion/"+next["id"].(string)+"/newVersion", "")
	check(t, "the original keeps its parts", w.count(`SELECT count(*) FROM sheet_version_field WHERE owner_id = 'ver-door-1'`), 5)

	w = people(t)
	got := atOnce(8, func(int) *httptest.ResponseRecorder { return w.do("ana", "POST", door+"/newVersion", "") })
	made := slices.IndexFunc(got, func(r *httptest.ResponseRecorder) bool { return r.Code == 201 })
	check(t, "at the same moment", []any{made >= 0, w.count(`SELECT count(*) FROM sheet_version WHERE status = 'Draft'`)}, []any{true, 1})
}

func TestActionsAtOnce(t *testing.T) {
	w := people(t)
	got := atOnce(10, func(i int) *httptest.ResponseRecorder {
		if i%2 == 0 {
			return w.do("ana", "POST", ins+"/cancel", `{"cancelReason":"x"}`)
		}
		return w.do("ana", "POST", ins+"/assign", `{"inspector":{"id":"per-check"}}`)
	})
	cancelled := 0
	for i, r := range got {
		if i%2 == 0 && r.Code == 200 {
			cancelled++
		}
	}
	check(t, "cancelled", []any{cancelled, w.count(`SELECT count(*) FROM inspection_history WHERE inspection_id = 'ins-1' AND to_status = 'Cancelled' AND from_status <> 'Cancelled'`)}, []any{1, 1})
}

// What GET …/actions says is what the endpoints do, for everybody and in every status.
func TestActionsAreTrue(t *testing.T) {
	w := people(t)
	body := map[string]string{"cancel": `{"cancelReason":"x"}`, "assign": `{"inspector":{"id":"per-work"}}`, "revise": `{"note":"x"}`, "update": `{"dueAt":"2031-01-01T00:00:00Z"}`}
	all := []string{"update", "assign", "cancel", "start", "fill", "submit", "approve", "revise"}
	status := func(s string) {
		t.Helper()
		if err := w.d.DB.Exec(`UPDATE inspection SET status = ? WHERE id = 'ins-1'`, s).Error; err != nil {
			t.Fatal(err)
		}
	}
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.complete("wawan", ins)
	for _, s := range []string{"Not Started", "In Progress", "Pending Review", "Changes Needed", "Completed", "Cancelled"} {
		for _, login := range []string{"ana", "cika", "wawan", "oki"} {
			status(s)
			rec := w.do(login, "GET", ins+"/actions", "")
			var said []string
			if rec.Code == 200 {
				said = strings.Fields(texts(object(rec)["list"]))
			}
			for _, a := range all {
				status(s)
				method, path := "POST", ins+"/"+a
				if a == "update" {
					method, path = "PATCH", ins
				}
				if a == "fill" {
					method = "PUT"
				}
				code := w.do(login, method, path, cmpOr(body[a], "{}")).Code
				if s == "In Progress" && a == "start" && code == 200 {
					continue // opening it once more is no step
				}
				if done := code == 200; done != slices.Contains(said, a) {
					t.Errorf("%s, %s: %s is %v by the list, and %d in fact", s, login, a, slices.Contains(said, a), code)
				}
				w.restore()
			}
		}
	}
}

func cmpOr(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

// restore puts the inspection back as TestActionsAreTrue wants it: one round that could
// be sent, nobody else's, not decided.
func (w *world) restore() {
	w.t.Helper()
	for _, sql := range []string{
		`DELETE FROM inspection_decision_flagged`, `DELETE FROM inspection_decision`,
		`DELETE FROM inspection_photo WHERE inspection_answer_id IN (SELECT a.id FROM inspection_answer a JOIN inspection_round r ON r.id = a.inspection_round_id WHERE r.number > 1)`,
		`DELETE FROM inspection_answer WHERE inspection_round_id IN (SELECT id FROM inspection_round WHERE number > 1)`,
		`DELETE FROM inspection_round WHERE number > 1`,
		`UPDATE inspection_round SET submitted_at = NULL`,
		`UPDATE inspection SET inspector_id = 'per-work', cancel_reason = NULL, due_at = '2030-01-01T00:00:00Z' WHERE id = 'ins-1'`,
	} {
		if err := w.d.DB.Exec(sql).Error; err != nil {
			w.t.Fatal(fmt.Errorf("%s: %w", sql, err))
		}
	}
}
