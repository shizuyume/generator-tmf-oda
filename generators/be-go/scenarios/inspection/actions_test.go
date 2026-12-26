//go:build integration

package app

import (
	"fmt"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"gorm.io/gorm/clause"

	"example.com/tmf/inspection/internal/platform/auth"
	"example.com/tmf/inspection/internal/platform/runtime"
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
	w := people(t).checked()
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

// There is one draft of a sheet at a time, however it comes to be one.
func TestActionsOneDraft(t *testing.T) {
	w := people(t)
	other := w.make("ana", "/sheet", `{"name":"Kebersihan"}`)
	draft := func(sheet string) string {
		return `{"name":"Draf","reviewMode":"none","sheet":{"id":"` + sheet + `"},"topic":{"id":"top-safety"}}`
	}
	made := w.make("ana", "/sheetVersion", draft("sht-door"))
	w.refused(409, "exists", "ana", "POST", "/sheetVersion", draft("sht-door"))
	w.refused(409, "exists", "ana", "POST", door+"/newVersion", "")
	second := w.make("ana", "/sheetVersion", draft(other))
	w.refused(409, "exists", "ana", "PATCH", "/sheetVersion/"+second, `{"sheet":{"id":"sht-door"}}`)
	w.want(200, "ana", "PATCH", "/sheetVersion/"+made, `{"name":"Draf 2","sheet":{"id":"sht-door"}}`)
	check(t, "one each", w.count(`SELECT count(*) FROM sheet_version WHERE status = 'Draft'`), 2)

	// it makes room when it is no draft any more, or gone
	w.exec(`UPDATE sheet_version SET status = 'Superseded' WHERE id = ?`, made)
	w.want(200, "ana", "PATCH", "/sheetVersion/"+second, `{"sheet":{"id":"sht-door"}}`)
	w.exec(`UPDATE sheet_version SET deleted_at = now() WHERE id = ?`, second)
	codes := map[int]int{}
	for _, rec := range atOnce(8, func(i int) *httptest.ResponseRecorder {
		if i%2 == 0 {
			return w.do("ana", "POST", door+"/newVersion", "")
		}
		return w.do("ana", "POST", "/sheetVersion", draft("sht-door"))
	}) {
		codes[rec.Code]++
	}
	check(t, "at the same moment", codes, map[int]int{201: 1, 409: 7})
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

// The same for people and for what says who may do what: there the rights decide, and
// nobody does it to themselves.
func TestActionsAreTrueAboutRights(t *testing.T) {
	w := people(t)
	// wawan may switch people off and give them passwords, cika only look at them; oki is a second administrator
	w.want(200, "ana", "PUT", "/role/role-work/matrix", `{"rows":[{"feature":"ftr-people","rights":{"read":true},"buttons":{"person.deactivate":true,"person.resetPassword":true}},{"feature":"ftr-roles","rights":{"read":true}}]}`)
	w.want(200, "ana", "PATCH", "/roleGrant/grt-check-works", `{"endDate":"2026-01-02T00:00:00Z"}`)
	w.want(200, "ana", "PUT", "/role/role-check/matrix", `{"rows":[{"feature":"ftr-roles","rights":{"read":true}}]}`)
	w.grant("per-other", "role-admin", `"everything"`)
	w.make("oki", "/roleGrantTopic", `{"id":"limit-ana","roleGrant":{"id":"grt-admin"},"topic":{"id":"top-clean"}}`)
	w.exec(`UPDATE role_grant_topic SET id = 'limit-cika' WHERE role_grant_id = 'grt-check'`)
	do := func(login, record, action string) int {
		switch {
		case action == "update":
			return w.do(login, "PATCH", record, `{"note":"x"}`).Code
		case action == "delete":
			return w.do(login, "DELETE", record, "").Code
		case strings.HasPrefix(record, "/person/"):
			return w.do(login, "POST", record+"/"+action, `{"statusReason":"x"}`).Code
		}
		return w.do(login, "POST", record+"/"+action, `{"roleGrant":{"id":"grt-other"}}`).Code
	}
	said := []string{}
	for _, login := range []string{"ana", "cika", "wawan"} {
		for record, all := range map[string]string{"/person/per-admin": "update deactivate activate resetPassword", "/person/per-check": "update deactivate activate resetPassword",
			"/person/per-work": "update deactivate activate resetPassword", "/roleGrantTopic/limit-ana": "update move repeat delete", "/roleGrantTopic/limit-cika": "update move repeat delete"} {
			rec := w.do(login, "GET", record+"/actions", "")
			offered := texts(object(rec)["list"])
			said = append(said, login+" "+record+": "+offered)
			for _, a := range strings.Fields(all) {
				code := do(login, record, a)
				if done := code < 300; done != slices.Contains(strings.Fields(offered), a) {
					t.Errorf("%s, %s: %s is offered: %v; in fact: %d", login, record, a, !done, code)
				}
				w.exec(`UPDATE person SET status = 'active', status_reason = NULL`)
				w.exec(`DELETE FROM role_grant_topic WHERE id NOT IN ('limit-ana', 'limit-cika')`)
				w.exec(`UPDATE role_grant_topic SET deleted_at = NULL, role_grant_id = CASE id WHEN 'limit-ana' THEN 'grt-admin' ELSE 'grt-check' END`)
			}
		}
	}
	slices.Sort(said)
	check(t, "what is offered", strings.Join(said, "\n"), strings.Join([]string{
		"ana /person/per-admin: update resetPassword", "ana /person/per-check: update deactivate resetPassword", "ana /person/per-work: update deactivate resetPassword",
		"ana /roleGrantTopic/limit-ana: repeat", "ana /roleGrantTopic/limit-cika: update delete move repeat",
		"cika /person/per-admin: ", "cika /person/per-check: ", "cika /person/per-work: ", "cika /roleGrantTopic/limit-ana: ", "cika /roleGrantTopic/limit-cika: ",
		"wawan /person/per-admin: deactivate", "wawan /person/per-check: deactivate resetPassword", "wawan /person/per-work: resetPassword", "wawan /roleGrantTopic/limit-ana: ", "wawan /roleGrantTopic/limit-cika: ",
	}, "\n"))
}

// role makes one with a matrix of its own: reach, and the rows in it.
func (w *world) role(name, reach, rows string) string {
	w.t.Helper()
	id := w.make("ana", "/role", `{"name":"`+name+`","reach":"`+reach+`","status":"active"}`)
	w.want(200, "ana", "PUT", "/role/"+id+"/matrix", `{"rows":[`+rows+`]}`)
	return id
}

// Whoever gives somebody a new password can sign in as them. So it takes everything that
// person may do about people and roles: whatever the matrix gives there, except looking.
func TestActionsResetRights(t *testing.T) {
	w := people(t)
	const button = `"buttons":{"person.resetPassword":true}`
	desk := w.role("Meja bantuan", "scoped", `{"feature":"ftr-people","rights":{"read":true},`+button+`}`)
	w.grant("per-work", desk, `"everything"`)
	reset := func(login, person, problem string) {
		t.Helper()
		before := w.count(`SELECT count(*) FROM account_password WHERE person = ?`, person)
		offered := slices.Contains(strings.Fields(w.can(login, "/person/"+person)), "resetPassword")
		check(t, login+" is told so about "+person, offered, problem == "")
		if problem == "" {
			w.want(200, login, "POST", "/person/"+person+"/resetPassword", "")
			return
		}
		w.refused(403, problem, login, "POST", "/person/"+person+"/resetPassword", "")
		check(t, person+" keeps the password", w.count(`SELECT count(*) FROM account_password WHERE person = ?`, person), before)
	}
	reset("wawan", "per-check", "") // checks inspections, and may look at people
	reset("wawan", "per-other", "") // an administrator until 2025
	reset("wawan", "per-admin", "rights")
	reset("wawan", "per-work", "")
	reset("ana", "per-work", "")

	// each of the rights is enough, but not looking
	for rows, problem := range map[string]string{
		`{"feature":"ftr-people","rights":{"create":true}}`:                "rights",
		`{"feature":"ftr-people","rights":{"update":true}}`:                "rights",
		`{"feature":"ftr-people","buttons":{"person.activate":true}}`:      "rights",
		`{"feature":"ftr-roles","rights":{"read":true,"create":true}}`:     "rights", // who can give everybody every role
		`{"feature":"ftr-roles","rights":{"delete":true}}`:                 "rights",
		`{"feature":"ftr-people","rights":{"read":true},` + button + `}`:   "",
		`{"feature":"ftr-roles","rights":{"read":true}}`:                   "",
		`{"feature":"ftr-places","rights":{"create":true,"update":true}}`:  "",
		`{"feature":"ftr-check","rights":{"read":true,"approve":true}}`:    "",
		`{"feature":"ftr-sheets","buttons":{"sheetVersion.publish":true}}`: "",
	} {
		role := w.role("Percobaan", "scoped", rows)
		grant := w.grant("per-other", role, `"one_site","site":{"id":"site-a"}`)
		reset("wawan", "per-other", problem)
		w.exec(`DELETE FROM role_grant WHERE id = ?`, grant)
		w.exec(`UPDATE role SET deleted_at = now() WHERE id = ?`, role)
	}

	// what somebody is going to have counts, what they had does not; of the caller only what
	// they have now
	giver := w.grant("per-other", w.role("Pemberi akses", "scoped", `{"feature":"ftr-roles","rights":{"create":true}}`), `"everything"`)
	w.exec(`UPDATE role_grant SET start_date = '2099-01-01' WHERE id = ?`, giver)
	reset("wawan", "per-other", "rights")
	w.exec(`UPDATE role_grant SET start_date = '2025-01-01' WHERE id = ?`, giver)
	w.exec(`UPDATE role SET status = 'inactive' WHERE name = 'Pemberi akses'`)
	reset("wawan", "per-other", "rights") // the role may be used again tomorrow
	w.exec(`UPDATE role_grant SET end_date = '2025-01-02' WHERE id = ?`, giver)
	reset("wawan", "per-other", "")
	w.exec(`UPDATE role_grant SET person_id = 'per-work', end_date = NULL WHERE id = ?`, giver)
	reset("wawan", "per-work", "") // one's own, whatever one may do
	w.exec(`DELETE FROM role_grant WHERE id = ?`, giver)

	// the same rights, but for how much?
	hr := w.role("Personalia", "scoped", `{"feature":"ftr-people","rights":{"read":true,"update":true},`+button+`}`)
	mine, theirs := w.grant("per-check", hr, `"everything"`), w.grant("per-other", hr, `"everything"`)
	second := w.grant("per-check", hr, `"one_site","site":{"id":"site-c"}`)
	set := func(grant, reaches string, site, region any) {
		w.exec(`UPDATE role_grant SET reaches = ?, site_id = ?, region_id = ?, end_date = NULL WHERE id = ?`, reaches, site, region, grant)
	}
	reset("cika", "per-other", "")
	reset("wawan", "per-other", "rights")
	set(mine, "one_region", nil, "reg-west")
	reset("cika", "per-other", "rights") // everything is more than every place there is
	set(theirs, "one_region", nil, "reg-west")
	reset("cika", "per-other", "")
	set(mine, "one_site", "site-a", nil)
	reset("cika", "per-other", "rights") // site b is in the west, too
	set(second, "one_site", "site-b", nil)
	reset("cika", "per-other", "") // a and b are all of it
	set(theirs, "one_site", "site-c", nil)
	reset("cika", "per-other", "rights")
	w.exec(`UPDATE role SET reach = 'all' WHERE id = ?`, hr)
	reset("cika", "per-other", "")
	w.exec(`UPDATE role SET reach = 'scoped' WHERE id = ?`, hr)
	set(mine, "everything", nil, nil)
	w.make("ana", "/roleGrantTopic", `{"id":"limit","roleGrant":{"id":"`+mine+`"},"topic":{"id":"top-clean"}}`)
	reset("cika", "per-other", "rights") // only one kind
	w.make("ana", "/roleGrantTopic", `{"roleGrant":{"id":"`+theirs+`"},"topic":{"id":"top-clean"}}`)
	reset("cika", "per-other", "")
	w.want(200, "ana", "PATCH", "/roleGrant/"+mine, `{"endDate":"2026-01-02T00:00:00Z"}`)
	reset("cika", "per-other", "rights") // … until cika no longer has it
	w.exec(`UPDATE role_grant SET start_date = '2099-01-01', end_date = NULL WHERE id = ?`, mine)
	reset("cika", "per-other", "rights") // or does not have it yet
	w.exec(`UPDATE role_grant SET start_date = '2026-01-01' WHERE id = ?`, mine)

	// a role for one's own records is less than one for those of others
	w.exec(`DELETE FROM role_grant_topic WHERE topic_id = 'top-clean'`)
	set(mine, "everything", nil, nil)
	own := w.role("Personalia sendiri", "own", `{"feature":"ftr-people","rights":{"read":true,"update":true},`+button+`}`)
	w.exec(`UPDATE role_grant SET role_id = ? WHERE id = ?`, own, mine)
	reset("cika", "per-other", "rights")
	w.exec(`UPDATE role_grant SET role_id = ? WHERE id = ?`, own, theirs)
	reset("cika", "per-other", "")
}

// A step that moves a record does not take it to where the caller does not reach it, as
// little as changing it does. Giving it to somebody else is another matter.
func TestActionsMove(t *testing.T) {
	w := people(t)
	const p = "/placement/plc-work" // wawan at site a, in the west like site b
	east, own := `{"site":{"id":"site-c"}}`, `{"person":{"id":"per-other"}}`
	check(t, "within reach", at(w.want(200, "cika", "POST", p+"/move", `{"site":{"id":"site-b"}}`), "site.id"), "site-b")
	stored := func() int64 {
		return w.count(`SELECT count(*) FROM placement WHERE id = 'plc-work' AND site_id = 'site-b' AND person_id = 'per-work' AND row_version = 1`)
	}
	log := w.count(`SELECT count(*) FROM audit_entry`)
	w.refused(403, "place", "cika", "POST", p+"/move", east)
	w.refused(403, "place", "cika", "POST", p+"/move", `{"site":{"id":"site-c"},"person":{"id":"per-check"}}`)
	w.refused(403, "place", "cika", "POST", p+"/repeat", `{"startDate":"2026-12-01","site":{"id":"site-c"}}`)
	w.want(404, "cika", "POST", "/placement/plc-other/move", `{"site":{"id":"site-a"}}`) // nor is one fetched from there
	check(t, "nothing is left of it", []any{stored(), w.count(`SELECT count(*) FROM placement`), w.count(`SELECT count(*) FROM audit_entry`) - log}, []any{1, 2, 0})
	w.want(200, "ana", "PATCH", p, east) // that is for the step
	check(t, "not by hand", at(w.want(200, "ana", "GET", p, ""), "site.id"), "site-b")

	// a role for one's own work reaches that where the grant is for, and can hand it over there
	w.want(200, "ana", "PUT", "/role/role-work/matrix", `{"rows":[{"feature":"ftr-plan","rights":{"read":true,"update":true}}]}`)
	w.want(404, "wawan", "POST", p+"/move", own) // it is at site b
	w.grant("per-work", "role-work", `"one_region","region":{"id":"reg-west"}`)
	w.refused(403, "place", "wawan", "POST", p+"/move", east)
	w.refused(403, "place", "wawan", "POST", p+"/move", `{"site":{"id":"site-a"},"person":{"id":"per-other"}}`)
	w.want(200, "wawan", "POST", p+"/move", `{"site":{"id":"site-a"}}`)
	check(t, "handed over", at(w.want(200, "wawan", "POST", p+"/move", own), "person.id"), "per-other")
	w.want(404, "wawan", "GET", p, "")
	w.want(200, "ana", "POST", p+"/move", `{"site":{"id":"site-b"}}`)
}

// A copy takes what is asked for, why it is made, and is a record like any other.
func TestActionsRepeat(t *testing.T) {
	w := people(t)
	const p = "/placement/plc-other" // oki at site c, until the end of 2025
	check(t, "since when", problems(w.want(400, "ana", "POST", p+"/repeat", "")), "startDate required")
	check(t, "what day is that", problems(w.want(400, "ana", "POST", p+"/repeat", `{"startDate":"tomorrow"}`)), "startDate type")
	check(t, "where", problems(w.want(422, "ana", "POST", p+"/repeat", `{"startDate":"2026-12-01","site":{"id":"nowhere"}}`)), "site reference")
	again := func() *httptest.ResponseRecorder {
		return w.do("ana", "POST", p+"/repeat", `{"startDate":"2026-12-01","reason":"Kembali bekerja"}`, "Idempotency-Key", "k")
	}
	rec := again()
	made := object(rec)
	id, _ := made["id"].(string)
	check(t, "copy", []any{rec.Code, rec.Header().Get("Location"), rec.Header().Get("ETag"), made["startDate"], made["endDate"], at(made, "person.id"), at(made, "site.id")},
		[]any{201, base + "/placement/" + id, `"0"`, "2026-12-01", nil, "per-other", "site-c"})
	check(t, "in the log", w.logged(id), "repeat Oki Petugas, Gedung C by per-admin\nMulai: <nil> → 2026-12-01\nperson: <nil> → Oki Petugas\nsite: <nil> → Gedung C")
	check(t, "why", w.count(`SELECT count(*) FROM audit_entry WHERE object_key = ? AND reason = 'Kembali bekerja'`, id), 1)
	check(t, "the original", w.want(200, "ana", "GET", p, "")["endDate"], "2025-12-31")
	check(t, "somewhere else", at(w.want(201, "ana", "POST", p+"/repeat", `{"startDate":"2026-12-01","site":{"id":"site-a"}}`), "site.name"), "Gedung A")

	// the same request once more is the same copy, as long as it is there
	check(t, "once more", []any{again().Code, object(again())["id"]}, []any{201, id})
	w.exec(`UPDATE placement SET deleted_at = now() WHERE id = ?`, id)
	check(t, "it is gone since", again().Code, 409)
	check(t, "copies", w.count(`SELECT count(*) FROM placement WHERE start_date = '2026-12-01'`), 2)
}

// What says who may do what is not changed for oneself: not by a step that starts from
// one's own, nor by one that ends there, nor by a copy.
func TestActionsOwnRights(t *testing.T) {
	w := withSystem(t)
	w.make("system", "/roleGrantTopic", `{"id":"mine","roleGrant":{"id":"grt-admin"},"topic":{"id":"top-clean"}}`)
	w.exec(`UPDATE role_grant_topic SET id = 'cikas' WHERE role_grant_id = 'grt-check'`)
	to := func(grant string) string { return `{"roleGrant":{"id":"` + grant + `"}}` }
	stored := func() int64 {
		return w.count(`SELECT count(*) FROM role_grant_topic WHERE (id = 'mine' AND role_grant_id = 'grt-admin') OR (id = 'cikas' AND role_grant_id = 'grt-check')`)*10 + w.count(`SELECT count(*) FROM role_grant_topic`)
	}
	w.refused(403, "own-access", "ana", "POST", "/roleGrantTopic/mine/move", to("grt-other"))
	w.refused(403, "own-access", "ana", "POST", "/roleGrantTopic/cikas/move", to("grt-admin"))
	w.refused(403, "own-access", "ana", "POST", "/roleGrantTopic/cikas/repeat", to("grt-admin"))
	check(t, "as it was", stored(), 22)
	w.want(201, "ana", "POST", "/roleGrantTopic/cikas/repeat", to("grt-work"))
	w.want(200, "ana", "POST", "/roleGrantTopic/cikas/move", to("grt-other"))
	w.want(200, "system", "POST", "/roleGrantTopic/mine/move", to("grt-check"))
}

// What somebody says is kept, also when the step changes nothing.
func TestActionsReasonAlone(t *testing.T) {
	w := people(t)
	kept := func() []any {
		return []any{w.count(`SELECT count(*) FROM audit_entry WHERE object_key = 'ins-1'`), w.count(`SELECT count(*) FROM inspection_history`), w.count(`SELECT count(*) FROM outbox WHERE resource_id = 'ins-1'`)}
	}
	events := w.count(`SELECT count(*) FROM outbox WHERE resource_id = 'ins-1'`)
	w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-work"}}`)
	check(t, "nothing happened", kept(), []any{0, 0, events})
	w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-work"},"reason":"Tetap Wawan"}`)
	check(t, "somebody said why", kept(), []any{1, 0, events})
	check(t, "in the log", []any{w.logged("ins-1"), w.count(`SELECT count(*) FROM audit_entry WHERE reason = 'Tetap Wawan'`)}, []any{"assign CONTOH-1 by per-admin", 1})
	check(t, "too long", problems(w.want(400, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-check"},"reason":"`+strings.Repeat("x", 1001)+`"}`)), "reason max-length")
}

// However many change a record at once, its history and the log tell one story.
func TestActionsHistoryAtOnce(t *testing.T) {
	w := people(t).checked()
	w.grant("per-other", "role-work", `"one_site","site":{"id":"site-a"}`)
	who := []string{"per-work", "per-check", "per-other"}
	for i, rec := range atOnce(24, func(i int) *httptest.ResponseRecorder {
		if i%8 == 7 {
			return w.do("cika", "PATCH", ins, fmt.Sprintf(`{"dueAt":"2031-01-%02dT00:00:00Z"}`, i))
		}
		return w.do("ana", "POST", ins+"/assign", `{"inspector":{"id":"`+who[i%3]+`"},"reason":"nomor `+fmt.Sprint(i)+`"}`)
	}) {
		if rec.Code != 200 {
			t.Errorf("request %d: %d %s", i, rec.Code, rec.Body)
		}
	}
	w.want(200, "ana", "POST", ins+"/cancel", `{"cancelReason":"Selesai"}`)
	// each step begins where the one before has ended
	check(t, "steps that do not follow each other", w.count(`SELECT count(*) FROM (SELECT from_status, inspector_id, to_status, lag(to_status) OVER w AS before, lag(inspector_id) OVER w AS had FROM inspection_history WINDOW w AS (ORDER BY occurred_at)) x
		WHERE before <> from_status OR had = inspector_id AND from_status = to_status`), 0)
	check(t, "changes that do not follow each other", w.count(`SELECT count(*) FROM (SELECT c.old_value, lag(c.new_value) OVER (ORDER BY e.occurred_at) AS before FROM audit_entry e JOIN audit_entry_change c ON c.owner_id = e.id WHERE c.attribute = 'inspector') x WHERE before <> old_value`), 0)
	check(t, "the last one", w.count(`SELECT count(*) FROM inspection i WHERE id = 'ins-1' AND status = 'Cancelled' AND inspector_id = (SELECT inspector_id FROM inspection_history ORDER BY occurred_at DESC LIMIT 1)`), 1)
	check(t, "everybody who said why", w.count(`SELECT count(*) FROM audit_entry WHERE reason LIKE 'nomor %'`), 21)
}

// Making a new version waits for whoever is just publishing one, without holding anything
// they need: otherwise both would wait for each other.
func TestActionsCopyWhilePublishing(t *testing.T) {
	w := people(t)
	publishing := w.d.DB.Begin()
	defer publishing.Rollback()
	if err := publishing.Exec(`SELECT 1 FROM sheet WHERE id = 'sht-door' FOR UPDATE`).Error; err != nil {
		t.Fatal(err)
	}
	made := make(chan int, 1)
	go func() { made <- w.do("ana", "POST", door+"/newVersion", "").Code }()
	waited := w.waiting()
	var free []string
	err := publishing.Table("sheet_version").Clauses(clause.Locking{Strength: "UPDATE", Options: "NOWAIT"}).Where("id = 'ver-door-1'").Pluck("id", &free).Error
	check(t, "the version is free", []any{waited, free, err}, []any{true, []string{"ver-door-1"}, nil})
	publishing.Rollback()
	check(t, "then it is made", <-made, 201)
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

// A database that is busy says so, also when more than one reference is looked up: what goes
// wrong after that, because the transaction is lost, does not hide why.
func TestActionsReferenceIsBusy(t *testing.T) {
	w := start(t, func(d runtime.Deps) auth.Verifier { return byHeader{d} }, map[string]string{"DB_LOCK_TIMEOUT": "200ms"}).checked()
	busy := w.d.DB.Begin()
	defer busy.Rollback()
	if err := busy.Exec(`SELECT 1 FROM person WHERE id = 'per-work' FOR UPDATE`).Error; err != nil {
		t.Fatal(err)
	}
	const refs = `"person":{"id":"per-work"},"site":{"id":"site-a"}`
	w.want(503, "cika", "POST", "/placement", `{"startDate":"2026-02-01",`+refs+`}`)
	w.want(503, "cika", "PATCH", "/placement/plc-work", `{"endDate":"2026-12-31",`+refs+`}`)
	busy.Rollback()
	w.want(201, "cika", "POST", "/placement", `{"startDate":"2026-02-01",`+refs+`}`)
}
