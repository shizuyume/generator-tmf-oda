//go:build integration

package app

import (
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

// Of two versions published at the same moment, one is in force.
func TestFillPublishAtOnce(t *testing.T) {
	w := people(t)
	a := w.draft()
	if err := w.d.DB.Exec(`INSERT INTO sheet_version (id, name, number, status, review_mode, sheet_id, topic_id, created_date) SELECT 'ver-b', name, 3, 'Draft', review_mode, sheet_id, topic_id, now() FROM sheet_version WHERE id = 'ver-door-1'`).Error; err != nil {
		t.Fatal(err)
	}
	form := `{"section":[{"code":"s","name":"S"}],"field":[{"code":"a","sectionCode":"s","type":"short_text","label":"A"}],"rule":[],"condition":[],"fileType":[]}`
	for _, v := range []string{a, "/sheetVersion/ver-b"} {
		w.want(200, "ana", "PATCH", v, form)
	}
	atOnce(2, func(i int) *httptest.ResponseRecorder {
		return w.do("ana", "POST", []string{a, "/sheetVersion/ver-b"}[i]+"/publish", `{"changeNote":"x"}`)
	})
	check(t, "in force", []any{w.count(`SELECT count(*) FROM sheet_version WHERE status = 'Published'`), w.count(`SELECT count(*) FROM sheet_version WHERE status = 'Superseded'`)}, []any{1, 2})
}
