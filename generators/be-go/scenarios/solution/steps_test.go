//go:build integration

package app

import (
	"context"
	"fmt"
	"slices"
	"testing"

	"gorm.io/gorm"

	"example.com/golden/demo/internal/platform/database"
)

// The steps of a domain in a solution (02-daftar-kemampuan.md, T5): each is kept in the journal of actions, so that a
// key has one answer for ever, and the answer says which line it is (X-Action-Id). What a step has changed is put back
// by its undo, with the same change a step makes, so that the history and the audit log tell of both; what was done to
// a record is taken back from the last, and nothing that somebody has changed since is overwritten.

const inspection = peoplesPath + "/inspection/"

// people is the database of the application, to look at what happened and to change what nobody may change.
func people(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := database.Open(context.Background(), database.Config{URL: where(t), MaxOpen: 2, MaxIdle: 1})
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

func run(t *testing.T, db *gorm.DB, query string, args ...any) {
	t.Helper()
	if err := db.Exec(query, args...).Error; err != nil {
		t.Fatal(err)
	}
}

// rows are what a query gives, one text per row.
func rows(t *testing.T, db *gorm.DB, query string, args ...any) []string {
	t.Helper()
	var out []string
	if err := db.Raw(query, args...).Scan(&out).Error; err != nil {
		t.Fatal(err)
	}
	return out
}

// step sends a step, or what takes one back, with a key; it gives the answer and its X-Action-Id.
func (v *visitor) step(want int, path, body, key string) (map[string]any, string) {
	v.h.t.Helper()
	got, out, header := v.ask("POST", path, body, "Idempotency-Key", key)
	if got != want {
		v.h.t.Fatalf("POST %s %s: got %d %v, want %d", path, body, got, out, want)
	}
	return out, header.Get("X-Action-Id")
}

func idOf(v any) any {
	ref, _ := v.(map[string]any)
	return ref["id"]
}

func TestStepsAreTakenBack(t *testing.T) {
	// one request at a time needs few connections; the database is shared with the stories before this one
	inBothShapes(t, map[string]string{"DB_MAX_OPEN": "4", "DB_MAX_IDLE": "1"}, func(t *testing.T, h *house) {
		db := people(t)
		// somebody who checks everywhere, so that cika may do the work of ins-1 and still have it checked by another
		run(t, db, `INSERT INTO check_person (id, name, login, status) VALUES ('per-far', 'Dewi Pengawas', 'dewi', 'active')`)
		run(t, db, `INSERT INTO check_role (id, name, reach, status) VALUES ('role-far', 'Pengawas', 'all', 'active')`)
		run(t, db, `INSERT INTO check_role_right (id, role_id, feature_id, can_approve) VALUES ('rr-far', 'role-far', 'ftr-check', true)`)
		run(t, db, `INSERT INTO check_role_grant (id, reaches, reason, start_date, person_id, role_id) VALUES ('grt-far', 'everything', 'Uji', '2026-01-01', 'per-far', 'role-far')`)
		v := h.visitor().signIn("ana")
		ins := inspection + "ins-1"

		// assigned: the same key again gets the same answer and the same line, and nothing happens twice
		out, assigned := v.step(200, ins+"/assign", `{"inspector":{"id":"per-check"},"reason":"Cuti"}`, "assign")
		if idOf(out["inspector"]) != "per-check" || assigned == "" {
			t.Fatalf("assigned: %v, line %q", out, assigned)
		}
		if again, line := v.step(200, ins+"/assign", `{"inspector":{"id":"per-check"},"reason":"Cuti"}`, "assign"); line != assigned || idOf(again["inspector"]) != "per-check" {
			t.Errorf("the same request again: %v, line %q", again, line)
		}
		v.want(422, "POST", ins+"/assign", `{"inspector":{"id":"per-work"}}`, "Idempotency-Key", "assign")
		// cancelled after that: the assignment cannot be taken back while the cancellation is in effect
		out, cancelled := v.step(200, ins+"/cancel", `{"cancelReason":"Ditutup"}`, "cancel")
		if out["status"] != "Cancelled" || cancelled == "" || cancelled == assigned {
			t.Fatalf("cancelled: %v, line %q", out, cancelled)
		}
		if got := v.want(409, "POST", ins+"/assign/undo", `{"done":"`+assigned+`"}`, "Idempotency-Key", "too-early"); got["problem"] != "changed-since" {
			t.Errorf("an earlier step while a later one is in effect: %v", got)
		}
		v.want(404, "POST", ins+"/cancel/undo", `{"done":"`+assigned+`"}`) // that line is of another step
		v.want(400, "POST", ins+"/cancel/undo", `{}`)

		// taken back from the last; twice is once, with the same key and with another
		out, back := v.step(200, ins+"/cancel/undo", `{"done":"`+cancelled+`"}`, "back")
		if out["status"] != "Not Started" || out["cancelReason"] != nil || idOf(out["inspector"]) != "per-check" || back == "" || back == cancelled {
			t.Errorf("the cancellation taken back: %v, line %q", out, back)
		}
		if _, line := v.step(200, ins+"/cancel/undo", `{"done":"`+cancelled+`"}`, "back"); line != back {
			t.Errorf("taken back again with the same key: line %q, first %q", line, back)
		}
		v.step(200, ins+"/cancel/undo", `{"done":"`+cancelled+`"}`, "back-again")
		if got := v.want(409, "POST", ins+"/assign/undo", `{"done":"`+assigned+`"}`, "Idempotency-Key", "too-early"); got["problem"] != "changed-since" {
			t.Errorf("a refused request is refused again, also once it could be done: %v", got)
		}
		out, _ = v.step(200, ins+"/assign/undo", `{"done":"`+assigned+`"}`, "back-assign")
		if idOf(out["inspector"]) != "per-work" || out["status"] != "Not Started" {
			t.Errorf("the assignment taken back: %v", out)
		}

		// the history and the audit log tell of each step and of what took it back, once
		history := rows(t, db, `SELECT concat_ws(' ', from_status, '->', to_status, inspector_id, nullif(reason, '')) FROM check_inspection_history WHERE inspection_id = 'ins-1' ORDER BY occurred_at, id`)
		if want := []string{"Not Started -> Not Started per-check Cuti", "Not Started -> Cancelled per-check Ditutup", "Cancelled -> Not Started per-check", "Not Started -> Not Started per-work"}; !slices.Equal(history, want) {
			t.Errorf("history:\n%q\nwant\n%q", history, want)
		}
		audit := rows(t, db, `SELECT action FROM check_audit_entry WHERE object_key = 'ins-1' ORDER BY occurred_at, id`)
		if want := []string{"assign", "cancel", "undoCancel", "undoAssign"}; !slices.Equal(audit, want) {
			t.Errorf("audit log: %q, want %q", audit, want)
		}
		if n := rows(t, db, `SELECT count(*)::text FROM action_done WHERE component = 'check' AND record_id = 'ins-1' AND undone_at IS NOT NULL`); n[0] != "2" {
			t.Errorf("lines taken back: %v", n)
		}

		// what somebody has changed since is not overwritten
		_, cancelled = v.step(200, ins+"/cancel", `{"cancelReason":"Lagi"}`, "cancel-again")
		run(t, db, `UPDATE check_inspection SET status = 'In Progress' WHERE id = 'ins-1'`)
		if got := v.want(409, "POST", ins+"/cancel/undo", `{"done":"`+cancelled+`"}`, "Idempotency-Key", "since"); got["problem"] != "changed-since" {
			t.Errorf("changed since: %v", got)
		}
		if got := v.want(200, "GET", ins, ""); got["status"] != "In Progress" || got["cancelReason"] != "Lagi" {
			t.Errorf("changed since, and still taken back: %v", got)
		}

		// a no is remembered with its key: the same request is refused again once it could be done
		other := inspection + "ins-2"
		run(t, db, `UPDATE check_inspection SET status = 'Pending Review' WHERE id = 'ins-2'`)
		if got := v.want(409, "POST", other+"/cancel", `{"cancelReason":"x"}`, "Idempotency-Key", "late"); got["problem"] != "status" {
			t.Errorf("from Pending Review: %v", got)
		}
		run(t, db, `UPDATE check_inspection SET status = 'Not Started' WHERE id = 'ins-2'`)
		if got := v.want(409, "POST", other+"/cancel", `{"cancelReason":"x"}`, "Idempotency-Key", "late"); got["problem"] != "status" {
			t.Errorf("the same request once it could be done: %v", got)
		}
		if out, _ := v.step(200, other+"/cancel", `{"cancelReason":"x"}`, "in-time"); out["status"] != "Cancelled" {
			t.Errorf("with another key: %v", out)
		}

		// a copy is listed as making a record, with a line of its own; what it has made stays
		out, copied := v.step(201, peoplesPath+"/sheetVersion/ver-door-1/newVersion", "", "copy")
		if again, line := v.step(201, peoplesPath+"/sheetVersion/ver-door-1/newVersion", "", "copy"); copied == "" || line != copied || again["id"] != out["id"] {
			t.Errorf("a copy again: %v %q, first %v %q", again["id"], line, out["id"], copied)
		}
		v.want(404, "POST", peoplesPath+"/sheetVersion/ver-door-1/newVersion/undo", fmt.Sprintf(`{"done":%q}`, copied))
	})
}
