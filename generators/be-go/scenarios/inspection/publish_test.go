//go:build integration

package app

import (
	"fmt"
	"net/http/httptest"
	"testing"
)

const door = "/sheetVersion/ver-door-1"

// draft makes the next version of the door sheet and returns its address.
func (w *world) draft() string {
	w.t.Helper()
	return "/sheetVersion/" + w.want(201, "ana", "POST", door+"/newVersion", "")["id"].(string)
}

func TestFillPublish(t *testing.T) {
	w := people(t)
	next := w.draft()
	w.want(403, "cika", "POST", next+"/publish", `{"changeNote":"x"}`)
	w.refused(409, "status", "ana", "POST", door+"/publish", `{"changeNote":"x"}`)
	w.refused(409, "status", "ana", "PATCH", door, `{"name":"Lain"}`)

	// everything that is wrong is said at once, each with its place
	w.want(200, "ana", "PATCH", next, `{"topic":null,"field":[{"code":"a","sectionCode":"gone","type":"short_text","label":"A"},{"code":"b","sectionCode":"pintu","type":"single_select","label":"B"}],"rule":[],"condition":[],"fileType":[],"option":[]}`)
	refused := w.refused(400, "definition", "ana", "POST", next+"/publish", `{"changeNote":"x"}`)
	check(t, "problems", problems(refused), "topic VP-01, section.penutup VP-03, field.a VP-00, field.b VP-05")
	check(t, "still a draft", at(w.want(200, "ana", "GET", next, ""), "status"), "Draft")

	w.want(200, "ana", "PATCH", next, `{"topic":{"id":"top-safety"},"section":[{"code":"pintu","name":"Pintu"}],"field":[{"code":"a","sectionCode":"pintu","type":"short_text","label":"A"}]}`)
	check(t, "why", problems(w.want(400, "ana", "POST", next+"/publish", `{"changeNote":" "}`)), "changeNote required")
	out := w.want(200, "ana", "POST", next+"/publish", `{"changeNote":"Lebih pendek"}`)
	check(t, "in force", []any{out["status"], out["changeNote"], at(out, "publishedBy.id"), out["publishedAt"] != nil}, []any{"Published", "Lebih pendek", "per-admin", true})
	check(t, "the one before", at(w.want(200, "ana", "GET", door, ""), "status"), "Superseded")

	// work that has begun, or was planned, keeps the form it was made with
	check(t, "planned work", at(w.want(200, "wawan", "GET", ins+"/fill", ""), "form.fields.0.code"), "terbuka")
	w.want(422, "cika", "POST", "/inspection", `{"dueAt":"2030-01-01T00:00:00Z","sheetVersion":{"id":"ver-door-1"},"site":{"id":"site-a"}}`)
}

// The first version puts the sheet itself to use.
func TestFillPublishFirst(t *testing.T) {
	w := people(t)
	sheet := w.want(201, "ana", "POST", "/sheet", `{"name":"Tangga"}`)
	check(t, "not yet", sheet["status"], "inactive")
	version := w.want(201, "ana", "POST", "/sheetVersion", `{"name":"Tangga","reviewMode":"none","sheet":{"id":"`+sheet["id"].(string)+`"},"topic":{"id":"top-safety"},
		"section":[{"code":"s","name":"S"}],"field":[{"code":"a","sectionCode":"s","type":"short_text","label":"A"}]}`)
	check(t, "first", []any{version["number"], version["status"]}, []any{1, "Draft"})
	w.want(200, "ana", "POST", "/sheetVersion/"+version["id"].(string)+"/publish", `{"changeNote":"Pertama"}`)
	check(t, "in use", at(w.want(200, "ana", "GET", "/sheet/"+sheet["id"].(string), ""), "status"), "active")
}

// Of two versions published at the same moment, one is in force. There is one draft at a
// time now; a database from before that rule can still hold two.
func TestFillPublishAtOnce(t *testing.T) {
	w := people(t)
	a := w.draft()
	w.exec(`DROP INDEX uq_sheet_version_sheet_id_status_draft`)
	w.exec(`INSERT INTO sheet_version (id, name, number, status, review_mode, sheet_id, topic_id, created_date) SELECT 'ver-b', name, 3, 'Draft', review_mode, sheet_id, topic_id, now() FROM sheet_version WHERE id = 'ver-door-1'`)
	form := `{"section":[{"code":"s","name":"S"}],"field":[{"code":"a","sectionCode":"s","type":"short_text","label":"A"}],"rule":[],"condition":[],"fileType":[]}`
	for _, v := range []string{a, "/sheetVersion/ver-b"} {
		w.want(200, "ana", "PATCH", v, form)
	}
	// both have begun before either of them can replace the one in force
	busy := w.d.DB.Begin()
	defer busy.Rollback()
	busy.Exec(`SELECT 1 FROM sheet_version WHERE id = 'ver-door-1' FOR UPDATE`)
	go func() {
		w.blocked(2)
		busy.Rollback()
	}()
	for _, rec := range atOnce(2, func(i int) *httptest.ResponseRecorder {
		return w.do("ana", "POST", []string{a, "/sheetVersion/ver-b"}[i]+"/publish", `{"changeNote":"x"}`)
	}) {
		check(t, "published", rec.Code, 200)
	}
	check(t, "in force", []any{w.count(`SELECT count(*) FROM sheet_version WHERE status = 'Published'`), w.count(`SELECT count(*) FROM sheet_version WHERE status = 'Superseded'`)}, []any{1, 2})
}

const short = `"section":[{"code":"s","name":"S"}],"field":[{"code":"a","sectionCode":"s","type":"short_text","label":"A"}],"rule":[],"condition":[],"fileType":[],"option":[]`

// Two codes that only differ in case would leave a form nobody can send.
func TestFillPublishAlike(t *testing.T) {
	w := people(t)
	next := w.draft()
	w.want(200, "ana", "PATCH", next, `{"section":[{"code":"s","name":"S"}],"field":[{"code":"a","sectionCode":"s","type":"short_text","label":"A"},{"code":"A","sectionCode":"s","type":"short_text","label":"B"}],"rule":[],"condition":[],"fileType":[]}`)
	check(t, "problems", problems(w.refused(400, "definition", "ana", "POST", next+"/publish", `{"changeNote":"x"}`)), "field.A VP-00")
}

// Publishing happens once, also when the answer got lost, or when the database has to begin
// again; and only what is on the screen is published.
func TestFillPublishAgain(t *testing.T) {
	w := people(t)
	next := w.draft()
	seen := w.do("ana", "GET", next, "").Header().Get("ETag")
	w.want(200, "ana", "PATCH", next, `{`+short+`}`)
	w.want(412, "ana", "POST", next+"/publish", `{"changeNote":"x"}`, "If-Match", seen)
	seen = w.do("ana", "GET", next, "").Header().Get("ETag")
	w.exec(`UPDATE sheet SET status = 'inactive'`)
	w.failsOnce("outbox")
	send := func() *httptest.ResponseRecorder {
		return w.do("ana", "POST", next+"/publish", `{"changeNote":"x"}`, "If-Match", seen, "Idempotency-Key", "a")
	}
	first, second := send(), send()
	w.failed()
	check(t, "twice", []any{first.Code, second.Code, first.Body.String() == second.Body.String(), first.Header().Get("ETag") == second.Header().Get("ETag")}, []any{200, 200, true, true})
	w.refused(409, "status", "ana", "POST", next+"/publish", `{"changeNote":"x"}`, "Idempotency-Key", "b")
	check(t, "written down once", w.count(`SELECT count(*) FROM audit_entry WHERE action IN ('publish', 'supersede')`), 2)
	check(t, "told once", w.count(`SELECT count(*) FROM outbox WHERE event_type = 'SheetVersionStateChangeEvent'`), 2)
	check(t, "a sheet that was taken out of use stays so", w.count(`SELECT count(*) FROM sheet WHERE status = 'inactive'`), 1)
}

// A new version does not disturb the work that has begun with the one before.
func TestFillPublishMeanwhile(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	next := w.draft()
	w.want(200, "ana", "PATCH", next, `{`+short+`}`)
	w.want(200, "ana", "POST", next+"/publish", `{"changeNote":"x"}`)
	for _, round := range []string{"1", "2"} {
		w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"fail","sebab":"Macet `+round+`","a":"x"}}`)
		w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg")
		w.complete("wawan", ins)
		w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"fail","sebab":"Macet `+round+`"}}`)
		doc := w.want(200, "wawan", "POST", ins+"/submit", "{}")
		check(t, "round "+round, []any{at(doc, "round.number"), at(doc, "answers.sebab"), at(doc, "answers.a"), at(doc, "record.status")}, []any{round, "Macet " + round, nil, "Pending Review"})
		if round == "1" {
			w.want(200, "cika", "POST", ins+"/revise", `{"note":"x","fields":[{"code":"sebab"}]}`)
			w.want(200, "wawan", "POST", ins+"/start", "")
		}
	}
	w.want(200, "cika", "POST", ins+"/approve", "{}")
}

// At the same moment somebody changes the form, or begins the next version: what is in force
// can be filled in, and nobody waits for the other forever.
func TestFillPublishRace(t *testing.T) {
	w := people(t)
	version := door
	for i := range 6 {
		next := "/sheetVersion/" + w.want(201, "ana", "POST", version+"/newVersion", "")["id"].(string)
		w.want(200, "ana", "PATCH", next, `{`+short+`}`)
		got := atOnce(3, func(i int) *httptest.ResponseRecorder {
			switch i {
			case 0:
				return w.do("ana", "POST", next+"/publish", `{"changeNote":"x"}`)
			case 1:
				return w.do("ana", "PATCH", next, `{"field":[]}`)
			}
			return w.do("ana", "POST", version+"/newVersion", "")
		})
		codes := []any{got[0].Code, got[1].Code, got[2].Code}
		switch fmt.Sprint(codes) {
		case fmt.Sprint([]any{200, 409, 409}):
			version = next
		case fmt.Sprint([]any{400, 200, 409}):
			w.want(200, "ana", "PATCH", next, `{`+short+`}`)
			w.want(200, "ana", "POST", next+"/publish", `{"changeNote":"x"}`)
			version = next
		default:
			t.Fatalf("%d: %v %s %s %s", i, codes, got[0].Body, got[1].Body, got[2].Body)
		}
		if n := w.count(`SELECT count(*) FROM sheet_version v WHERE status = 'Published' AND EXISTS (SELECT 1 FROM sheet_version_field f WHERE f.owner_id = v.id)`); n != 1 {
			t.Fatalf("%d: %d forms in force", i, n)
		}
	}
}
