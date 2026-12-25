//go:build integration

package app

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"gorm.io/gorm"
)

// Filling in a form made from records: wawan does the inspections of site A, cika
// checks them, ana plans.

const ins = "/inspection/ins-1"

// picture is a photo of its own (shade), as a phone or a signature pad sends it.
func picture(t *testing.T, kind string, shade uint8) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 40, 30))
	for x := range 40 {
		for y := range 30 {
			img.Set(x, y, color.RGBA{shade, uint8(x * 6), uint8(y * 8), 255})
		}
	}
	var buf bytes.Buffer
	var err error
	if kind == "jpeg" {
		err = jpeg.Encode(&buf, img, nil)
	} else {
		err = png.Encode(&buf, img)
	}
	if err != nil {
		t.Fatal(err)
	}
	return buf.String()
}

func (w *world) attach(login, record, field, content, kind string) *httptest.ResponseRecorder {
	return w.do(login, "POST", record+"/fill/"+field+"/file?name=foto.jpg", content, "Content-Type", kind)
}

// slowly is attach over a connection on which something happens after half of the content.
func (w *world) slowly(ctx context.Context, login, record, field, content string, halfway func() error) *httptest.ResponseRecorder {
	half := len(content) / 2
	req := httptest.NewRequest("POST", base+record+"/fill/"+field+"/file", io.MultiReader(strings.NewReader(content[:half]), pause(halfway), strings.NewReader(content[half:])))
	req.Header.Set("Content-Type", "image/jpeg")
	req.Header.Set("X-Login", login)
	rec := httptest.NewRecorder()
	w.e.ServeHTTP(rec, req.WithContext(ctx))
	return rec
}

// pause is a part of a body that is empty, and takes as long as what is done meanwhile.
type pause func() error

func (p pause) Read([]byte) (int, error) {
	if err := p(); err != nil {
		return 0, err
	}
	return 0, io.EOF
}

// blocked waits until n requests wait for something that others hold.
func (w *world) blocked(n int64) {
	w.t.Helper()
	for end := time.Now().Add(5 * time.Second); w.count(`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`) < n; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			w.t.Fatal("nobody waits")
		}
	}
}

// with plans an inspection of site A for wawan, with a form of its own.
func (w *world) with(form string) string {
	w.t.Helper()
	version := strings.TrimPrefix(w.draft(), "/sheetVersion/")
	w.want(200, "ana", "PATCH", "/sheetVersion/"+version, form)
	w.want(200, "ana", "POST", "/sheetVersion/"+version+"/publish", `{"changeNote":"x"}`)
	made := w.want(201, "cika", "POST", "/inspection", `{"dueAt":"2030-01-01T00:00:00Z","sheetVersion":{"id":"`+version+`"},"site":{"id":"site-a"},"inspector":{"id":"per-work"}}`)
	return "/inspection/" + made["id"].(string)
}

// refused checks the status and the reason of a refusal.
func (w *world) refused(status int, problem, login, method, path, body string, headers ...string) map[string]any {
	w.t.Helper()
	answer := w.want(status, login, method, path, body, headers...)
	if got, _ := answer["problem"].(string); got != problem {
		w.t.Fatalf("%s %s as %s: refused as %q, wanted %q: %v", method, path, login, got, problem, answer["message"])
	}
	return answer
}

// problems are the refused fields with the reason of each: "sebab required".
func problems(answer map[string]any) string {
	var out []string
	list, _ := answer["errors"].([]any)
	for _, e := range list {
		m := e.(map[string]any)
		out = append(out, fmt.Sprintf("%v %v", m["path"], m["code"]))
	}
	return strings.Join(out, ", ")
}

func texts(v any) string {
	var out []string
	list, _ := v.([]any)
	for _, x := range list {
		out = append(out, fmt.Sprint(x))
	}
	return strings.Join(out, " ")
}

func check(t *testing.T, what string, got, want any) {
	t.Helper()
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("%s: %v, wanted %v", what, got, want)
	}
}

// complete fills in everything the form of ins-1 asks for when the door opens.
func (w *world) complete(login, record string) {
	w.t.Helper()
	w.want(200, login, "PUT", record+"/fill", `{"answers":{"terbuka":"pass","jumlah":"3"}}`)
	if rec := w.attach(login, record, "ttd", picture(w.t, "png", 1), "image/png"); rec.Code != 201 {
		w.t.Fatalf("signature: %d %s", rec.Code, rec.Body)
	}
}

func TestFillLife(t *testing.T) {
	w := people(t)
	doc := w.want(200, "wawan", "GET", ins+"/fill", "")
	check(t, "before", []any{at(doc, "record.title"), at(doc, "record.status"), doc["round"], texts(doc["may"]), at(doc, "form.instruction"), at(doc, "form.review")},
		[]any{"Pintu darurat", "Not Started", nil, "start", "Bawa senter.", true})

	doc = w.want(200, "wawan", "POST", ins+"/start", "")
	check(t, "started", []any{at(doc, "record.status"), at(doc, "round.number"), texts(doc["may"]), at(doc, "progress.done"), at(doc, "progress.total"), texts(doc["notApplicable"])},
		[]any{"In Progress", 1, "fill submit", 0, 4, "sebab"})
	first := at(doc, "round.revision").(string)

	// kept: only what is sent changes, unknown codes and those of files do not matter
	saved := w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"fail","jumlah":"9","foto":"x","other":"y"}}`, "If-Match", first)
	w.want(412, "wawan", "PUT", ins+"/fill", `{"answers":{"jumlah":"4"}}`, "If-Match", first)
	w.want(400, "wawan", "PUT", ins+"/fill", `{"answers":{"jumlah":4}}`)
	saved = w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"sebab":"Engsel rusak"}}`, "If-Match", saved["revision"].(string))
	saved = w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"sebab":null}}`, "If-Match", saved["revision"].(string))
	doc = w.want(200, "wawan", "GET", ins+"/fill", "")
	check(t, "answers", doc["answers"], map[string]any{"terbuka": "fail", "jumlah": "9"})
	check(t, "revision", at(doc, "round.revision"), saved["revision"])

	// until it is sent, others see how far it is and nothing else
	other := w.want(200, "cika", "GET", ins+"/fill", "")
	check(t, "for others", []any{other["answers"], other["files"], at(other, "progress.done"), at(other, "progress.total"), texts(other["may"])}, []any{map[string]any{}, map[string]any{}, 2, 5, ""})

	refused := w.refused(400, "answers", "wawan", "POST", ins+"/submit", "{}")
	check(t, "what is missing", problems(refused), "sebab required, foto files-min, jumlah max, ttd required")

	photo := w.attach("wawan", ins, "foto", picture(t, "jpeg", 10), "image/jpeg")
	check(t, "photo", []any{photo.Code, at(object(photo), "name"), at(object(photo), "type"), at(object(photo), "by")}, []any{201, "foto.jpg", "image/jpeg", "Wawan Petugas"})
	check(t, "signature", w.attach("wawan", ins, "ttd", picture(t, "png", 1), "image/png").Code, 201)
	doc = w.want(200, "wawan", "POST", ins+"/submit", `{"answers":{"sebab":"Engsel rusak","jumlah":"3"}}`, "Idempotency-Key", "sent-1")
	check(t, "sent", []any{at(doc, "record.status"), at(doc, "progress.done"), texts(doc["may"]), at(doc, "record.late")}, []any{"Pending Review", 5, "", false})
	again := w.want(200, "wawan", "POST", ins+"/submit", `{"answers":{"sebab":"Engsel rusak","jumlah":"3"}}`, "Idempotency-Key", "sent-1")
	check(t, "sent once more", at(again, "record.status"), "Pending Review")
	check(t, "rounds", w.count(`SELECT count(*) FROM inspection_round`), 1)
	check(t, "what the record said", w.count(`SELECT count(*) FROM inspection_round WHERE site_snapshot = 'Gedung A' AND inspector_snapshot = 'Wawan Petugas' AND content_hash <> ''`), 1)

	// locked
	w.refused(409, "status", "wawan", "PUT", ins+"/fill", `{"answers":{"jumlah":"4"}}`)
	check(t, "photo after sending", w.attach("wawan", ins, "foto", picture(t, "jpeg", 11), "image/jpeg").Code, 409)
	w.refused(409, "status", "wawan", "DELETE", ins+"/fill/foto/file/"+at(object(photo), "id").(string), "")

	// sent back
	doc = w.want(200, "cika", "GET", ins+"/fill", "")
	check(t, "to check", []any{texts(doc["may"]), at(doc, "answers.sebab"), at(doc, "files.foto.0.name")}, []any{"approve revise", "Engsel rusak", "foto.jpg"})
	check(t, "without a note", problems(w.want(400, "cika", "POST", ins+"/revise", "{}")), "note required")
	w.want(400, "cika", "POST", ins+"/revise", `{"note":"x","fields":[{"code":"nothing"}]}`)
	doc = w.want(200, "cika", "POST", ins+"/revise", `{"note":"Foto kabur","fields":[{"code":"foto","note":"Ulangi"}]}`)
	check(t, "sent back", []any{at(doc, "record.status"), at(doc, "decision.what"), at(doc, "decision.note"), at(doc, "decision.by"), at(doc, "decision.fields.0.code")}, []any{"Changes Needed", "revise", "Foto kabur", "Cika Pemeriksa", "foto"})

	// the second round starts with what there was, but for the signature
	doc = w.want(200, "wawan", "POST", ins+"/start", "")
	check(t, "second round", []any{at(doc, "round.number"), at(doc, "answers.sebab"), at(doc, "files.foto.0.name"), at(doc, "files.ttd")}, []any{2, "Engsel rusak", "foto.jpg", nil})
	w.attach("wawan", ins, "ttd", picture(t, "png", 2), "image/png")
	w.refused(409, "unchanged", "wawan", "POST", ins+"/submit", "{}")
	copied := at(doc, "files.foto.0.id").(string)
	w.want(204, "wawan", "DELETE", ins+"/fill/foto/file/"+copied, "")
	check(t, "new photo", w.attach("wawan", ins, "foto", picture(t, "jpeg", 12), "image/jpeg").Code, 201)
	w.want(200, "wawan", "POST", ins+"/submit", `{"note":"Foto baru"}`)
	doc = w.want(200, "cika", "POST", ins+"/approve", "{}")
	check(t, "approved", []any{at(doc, "record.status"), at(doc, "rounds.0.decision"), at(doc, "rounds.1.decision"), at(doc, "round.note")}, []any{"Completed", "revise", "approve", "Foto baru"})
	first1 := w.want(200, "cika", "GET", ins+"/fill?round=1", "")
	check(t, "the first round is as it was", []any{at(first1, "round.number"), at(first1, "files.foto.0.id"), at(first1, "decision.note")}, []any{1, at(object(photo), "id"), "Foto kabur"})
	w.want(404, "cika", "GET", ins+"/fill?round=3", "")
	w.refused(409, "status", "wawan", "POST", ins+"/start", "")
	w.refused(409, "status", "cika", "POST", ins+"/approve", "{}")
	check(t, "nothing is lost", w.count(`SELECT count(*) FROM inspection_photo WHERE removed_at IS NOT NULL`), 1)
}

func TestFillWho(t *testing.T) {
	w := people(t).checked()
	w.want(404, "oki", "GET", ins+"/fill", "")                // not his
	w.want(404, "oki", "POST", ins+"/start", "")              // not his either
	w.want(403, "ana", "POST", ins+"/start", "")              // she plans, she does not inspect
	w.want(404, "wawan", "GET", "/inspection/ins-3/fill", "") // of another site
	w.want(404, "wawan", "GET", "/inspection/nothing/fill", "")

	// cika works at site A too, but only on what is hers
	w.want(404, "cika", "POST", ins+"/start", "")
	w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-check"}}`)
	w.want(404, "wawan", "POST", ins+"/start", "")
	w.want(200, "cika", "POST", ins+"/start", "")
	w.complete("cika", ins)
	doc := w.want(200, "cika", "POST", ins+"/submit", "{}")
	check(t, "nobody checks their own work", texts(doc["may"]), "")
	w.refused(403, "own-work", "cika", "POST", ins+"/approve", "{}")
}

// Whoever has done a part of the work does not check it either, whoever has sent it.
func TestFillOwnWork(t *testing.T) {
	w := people(t)
	w.exec(`INSERT INTO role_grant (id, reaches, start_date, person_id, role_id) VALUES ('grt-more', 'everything', '2026-01-01', 'per-other', 'role-check')`)
	hand := func(person string) {
		t.Helper()
		w.want(200, "cika", "POST", ins+"/assign", `{"inspector":{"id":"`+person+`"}}`)
	}
	review := func(what, login, may string) {
		t.Helper()
		check(t, what, texts(w.want(200, login, "GET", ins+"/fill", "")["may"]), may)
		if may == "" {
			w.refused(403, "own-work", login, "POST", ins+"/approve", "{}")
			w.refused(403, "own-work", login, "POST", ins+"/revise", `{"note":"x"}`)
		}
	}
	hand("per-check")
	w.want(200, "cika", "POST", ins+"/start", "")
	w.want(200, "cika", "PUT", ins+"/fill", `{"answers":{"terbuka":"pass","jumlah":"3"}}`)
	hand("per-work")
	w.attach("wawan", ins, "ttd", picture(t, "png", 1), "image/png")
	w.want(200, "wawan", "POST", ins+"/submit", "{}")
	review("answers of hers", "cika", "")
	review("nothing of his", "oki", "approve revise")

	// in the next round only a photo is left of what she did
	w.want(200, "oki", "POST", ins+"/revise", `{"note":"x"}`)
	hand("per-check")
	w.want(200, "cika", "POST", ins+"/start", "")
	w.attach("cika", ins, "foto", picture(t, "jpeg", 1), "image/jpeg")
	hand("per-work")
	w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"fail","jumlah":"4","sebab":"Macet"}}`)
	w.attach("wawan", ins, "ttd", picture(t, "png", 2), "image/png")
	w.want(200, "wawan", "POST", ins+"/submit", "{}")
	review("a photo of hers", "cika", "")
	w.exec(`UPDATE inspection_photo SET removed_at = now()`)
	review("which she has taken away", "cika", "approve revise")
}

func TestFillWhen(t *testing.T) {
	w := people(t)
	moment := func(d time.Duration) string { return time.Now().Add(d).UTC().Format(time.RFC3339) }
	set := func(column, value string) {
		t.Helper()
		if err := w.d.DB.Exec(`UPDATE inspection SET `+column+` = ? WHERE id = 'ins-1'`, value).Error; err != nil {
			t.Fatal(err)
		}
	}
	set("opens_at", moment(time.Hour))
	w.refused(409, "not-yet", "wawan", "POST", ins+"/start", "")
	check(t, "why", w.want(200, "wawan", "GET", ins+"/fill", "")["why"], "not-yet")
	set("opens_at", moment(-time.Hour))
	set("due_at", moment(-time.Minute))
	doc := w.want(200, "wawan", "POST", ins+"/start", "")
	check(t, "late", at(doc, "record.late"), true)
	set("closes_at", moment(-time.Second))
	w.refused(409, "closed", "wawan", "PUT", ins+"/fill", `{"answers":{"jumlah":"4"}}`)
	w.refused(409, "closed", "wawan", "POST", ins+"/submit", "{}")
	check(t, "why", w.want(200, "wawan", "GET", ins+"/fill", "")["why"], "closed")

	// the end is for sending it at all: what is sent back can be repaired after it
	set("closes_at", moment(time.Hour))
	w.complete("wawan", ins)
	w.want(200, "wawan", "POST", ins+"/submit", "{}")
	set("closes_at", moment(-time.Second))
	w.want(200, "cika", "POST", ins+"/revise", `{"note":"Foto kabur"}`)
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"jumlah":"5"}}`)

	w.grant("per-work", "role-work", `"one_site","site":{"id":"site-b"}`)
	w.want(200, "ana", "POST", "/inspection/ins-2/assign", `{"inspector":{"id":"per-work"}}`)
	if err := w.d.DB.Exec(`UPDATE inspection SET inspector_id = NULL WHERE id = 'ins-1'`).Error; err != nil {
		t.Fatal(err)
	}
	w.want(404, "wawan", "POST", ins+"/start", "") // nobody's: it is not his any more
	w.want(200, "wawan", "POST", "/inspection/ins-2/start", "")
}

// Whoever gets the work of somebody else goes on with it, and signs it themselves.
func TestFillTakenOver(t *testing.T) {
	w := people(t).checked()
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.complete("wawan", ins)
	w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-check"}}`)
	doc := w.want(200, "cika", "GET", ins+"/fill", "")
	check(t, "taken over", []any{at(doc, "answers.jumlah"), at(doc, "files.ttd"), texts(doc["may"])}, []any{"3", nil, "fill submit"})
	check(t, "not signed", problems(w.refused(400, "answers", "cika", "POST", ins+"/submit", "{}")), "ttd required")
	w.want(200, "cika", "PUT", ins+"/fill", `{"answers":{"jumlah":"4"}}`)
	check(t, "removed, not lost", w.count(`SELECT count(*) FROM inspection_signature WHERE signer_id = 'per-work' AND removed_at IS NOT NULL`), 1)
	check(t, "who said what", w.count(`SELECT count(*) FROM inspection_answer WHERE (field_code = 'terbuka' AND filled_by_id = 'per-work') OR (field_code = 'jumlah' AND filled_by_id = 'per-check')`), 2)
	w.attach("cika", ins, "ttd", picture(t, "png", 3), "image/png")
	w.want(200, "cika", "POST", ins+"/submit", "{}")
}

func TestFillFiles(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	refused := func(status int, problem string, rec *httptest.ResponseRecorder) {
		t.Helper()
		if got, _ := object(rec)["problem"].(string); rec.Code != status || got != problem {
			t.Errorf("%d %q, wanted %d %q: %s", rec.Code, got, status, problem, rec.Body)
		}
	}
	refused(400, "file-type", w.attach("wawan", ins, "foto", "MZ this is a program", "image/jpeg"))
	refused(400, "file-type", w.attach("wawan", ins, "ttd", picture(t, "jpeg", 1), "image/png"))
	refused(404, "", w.attach("wawan", ins, "jumlah", picture(t, "jpeg", 1), "image/jpeg"))
	refused(404, "", w.attach("cika", ins, "foto", picture(t, "jpeg", 1), "image/jpeg"))

	photo := object(w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg"))
	address := strings.TrimPrefix(photo["url"].(string), base)
	check(t, "its owner", w.do("wawan", "GET", address, "").Code, 200)
	for login, status := range map[string]int{"cika": 404, "oki": 404, "ana": 404} {
		check(t, login+" before it is sent", w.do(login, "GET", address, "").Code, status)
	}
	w.exec(`UPDATE sheet_version_field SET max_file_size_kb = 1 WHERE code = 'foto'`)
	refused(413, "file-size", w.attach("wawan", ins, "foto", asPNG(t, shot(300, 300)), "image/png"))
	w.exec(`UPDATE sheet_version_field SET max_file_size_kb = NULL, max_files = 1 WHERE code = 'foto'`)
	refused(409, "file-count", w.attach("wawan", ins, "foto", picture(t, "jpeg", 2), "image/jpeg"))
	// a second signature takes the place of the first
	w.attach("wawan", ins, "ttd", picture(t, "png", 1), "image/png")
	w.attach("wawan", ins, "ttd", picture(t, "png", 2), "image/png")
	check(t, "one signature", w.count(`SELECT count(*) FROM inspection_signature WHERE removed_at IS NULL`), 1)

	w.want(200, "wawan", "POST", ins+"/submit", `{"answers":{"terbuka":"pass","jumlah":"3"}}`)
	for login, status := range map[string]int{"cika": 200, "ana": 200, "oki": 404} {
		check(t, login+" after it was sent", w.do(login, "GET", address, "").Code, status)
	}
}

// What a condition takes off the screen is not sent, not even its photos.
func TestFillHidden(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.complete("wawan", ins)
	w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"fail","sebab":"Macet"}}`)
	doc := w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"pass"}}`)
	_ = doc
	doc = w.want(200, "wawan", "POST", ins+"/submit", "{}")
	check(t, "left out", []any{at(doc, "answers.sebab"), texts(doc["notApplicable"])}, []any{nil, "sebab"})
	check(t, "marked", w.count(`SELECT count(*) FROM inspection_answer WHERE field_code = 'sebab' AND not_applicable AND value IS NULL`), 1)
}

func TestFillAtOnce(t *testing.T) {
	w := people(t)
	codes := func(all []*httptest.ResponseRecorder) map[int]int {
		out := map[int]int{}
		for _, r := range all {
			out[r.Code]++
		}
		return out
	}
	got := codes(atOnce(20, func(int) *httptest.ResponseRecorder { return w.do("wawan", "POST", ins+"/start", "") }))
	check(t, "started", []any{got, w.count(`SELECT count(*) FROM inspection_round`)}, []any{map[int]int{200: 20}, 1})

	got = codes(atOnce(6, func(i int) *httptest.ResponseRecorder {
		return w.attach("wawan", ins, "foto", picture(t, "jpeg", uint8(i)), "image/jpeg")
	}))
	check(t, "photos", []any{got, w.count(`SELECT count(*) FROM inspection_photo WHERE removed_at IS NULL`)}, []any{map[int]int{201: 2, 409: 4}, 2})

	w.complete("wawan", ins)
	got = codes(atOnce(20, func(i int) *httptest.ResponseRecorder {
		return w.do("wawan", "POST", ins+"/submit", "{}", "Idempotency-Key", fmt.Sprintf("key-%d", i%10))
	}))
	check(t, "sent", []any{got[200] >= 2 && got[200]+got[409] == 20, w.count(`SELECT count(*) FROM inspection_round WHERE submitted_at IS NOT NULL`), w.count(`SELECT count(*) FROM inspection_history WHERE to_status = 'Pending Review'`)}, []any{true, 1, 1})

	got = codes(atOnce(10, func(i int) *httptest.ResponseRecorder {
		if i%2 == 0 {
			return w.do("cika", "POST", ins+"/approve", "{}")
		}
		return w.do("cika", "POST", ins+"/revise", `{"note":"Ulangi"}`)
	}))
	check(t, "decided", []any{got, w.count(`SELECT count(*) FROM inspection_decision`)}, []any{map[int]int{200: 1, 409: 9}, 1})
}

// A form that may not be kept half done begins anew each time.
func TestFillWithoutDrafts(t *testing.T) {
	w := people(t)
	if err := w.d.DB.Exec(`UPDATE sheet_version SET draft_allowed = false`).Error; err != nil {
		t.Fatal(err)
	}
	check(t, "told", at(w.want(200, "wawan", "POST", ins+"/start", ""), "form.drafts"), false)
	w.refused(409, "drafts", "wawan", "PUT", ins+"/fill", `{"answers":{"jumlah":"4"}}`)
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg")
	doc := w.want(200, "wawan", "POST", ins+"/start", "")
	check(t, "anew", []any{doc["files"], at(doc, "round.number")}, []any{map[string]any{}, 1})
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 2), "image/jpeg")
	w.attach("wawan", ins, "ttd", picture(t, "png", 1), "image/png")
	w.want(200, "wawan", "POST", ins+"/submit", `{"answers":{"terbuka":"pass","jumlah":"3"}}`)

	// a round to correct something begins with what was sent, however often it is opened
	w.want(200, "cika", "POST", ins+"/revise", `{"note":"x"}`)
	begins := func() (photo string) {
		t.Helper()
		doc := w.want(200, "wawan", "POST", ins+"/start", "")
		photos, _ := at(doc, "files.foto").([]any)
		check(t, "begins with", []any{at(doc, "round.number"), at(doc, "answers.jumlah"), len(photos), at(doc, "files.ttd")}, []any{2, "3", 1, nil})
		return at(photos, "0.url").(string)
	}
	first := begins()
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 3), "image/jpeg")
	second := begins()
	open := func(url string) int { return w.do("wawan", "GET", strings.TrimPrefix(url, base), "").Code }
	check(t, "the photo of the attempt before, and of this one", []any{open(first), open(second)}, []any{404, 200})
	check(t, "what others see of it", []any{w.count(`SELECT count(*) FROM inspection_round WHERE deleted_at IS NULL`), w.count(`SELECT count(*) FROM inspection_history`), len(w.want(200, "cika", "GET", ins+"/fill", "")["rounds"].([]any))}, []any{2, 4, 2})
	w.attach("wawan", ins, "ttd", picture(t, "png", 2), "image/png")
	w.want(200, "wawan", "POST", ins+"/submit", `{"answers":{"jumlah":"4"}}`)
}

// queries counts what the database is asked while do runs.
func (w *world) queries(do func()) int64 {
	w.t.Helper()
	var n atomic.Int64
	count := func(*gorm.DB) { n.Add(1) }
	on := w.d.DB.Callback()
	for _, err := range []error{on.Query().Replace("count", count), on.Row().Replace("count", count), on.Raw().Replace("count", count),
		on.Create().Replace("count", count), on.Update().Replace("count", count), on.Delete().Replace("count", count)} {
		if err != nil {
			w.t.Fatal(err)
		}
	}
	do()
	return n.Load()
}

// How long opening and keeping a large form takes. The database is not asked more often
// than for a small one.
func TestFillLarge(t *testing.T) {
	w := people(t)
	fields, rules := []string{}, []string{}
	for i := range 100 {
		fields = append(fields, fmt.Sprintf(`{"code":"f%d","sectionCode":"s%d","type":"short_text","label":"Pertanyaan %d"}`, i, i/10, i))
	}
	sections, conditions := []string{}, []string{}
	for i := range 10 {
		sections = append(sections, fmt.Sprintf(`{"code":"s%d","name":"Bagian %d"}`, i, i))
	}
	for i := range 30 {
		rules = append(rules, fmt.Sprintf(`{"code":"r%d","action":"show","targetFieldCode":"f%d"}`, i, i+1))
		conditions = append(conditions, fmt.Sprintf(`{"ruleCode":"r%d","triggerFieldCode":"f%d","operator":"filled"}`, i, i))
	}
	record := w.with(fmt.Sprintf(`{"name":"Besar","reviewMode":"none","draftAllowed":true,"section":[%s],"field":[%s],"rule":[%s],"condition":[%s]}`,
		strings.Join(sections, ","), strings.Join(fields, ","), strings.Join(rules, ","), strings.Join(conditions, ",")))
	w.want(200, "wawan", "POST", record+"/start", "")
	answers := func(n int, mark string) string {
		out := []string{}
		for i := range n {
			out = append(out, fmt.Sprintf(`"f%d":"Jawaban %d%s"`, i, i, mark))
		}
		return `{"answers":{` + strings.Join(out, ",") + `}}`
	}
	first := w.queries(func() { w.want(200, "wawan", "PUT", record+"/fill", answers(100, "")) })
	one := w.queries(func() { w.want(200, "wawan", "PUT", record+"/fill", answers(1, "x")) })
	open := w.queries(func() { w.want(200, "wawan", "GET", record+"/fill", "") })
	t.Logf("queries: %d to keep 100 answers, %d to keep one, %d to open", first, one, open)
	if first > one || open > 35 || one > 35 {
		t.Errorf("%d queries to keep 100 answers, %d to keep one, %d to open", first, one, open)
	}
	times := map[string][]time.Duration{}
	for i := range 20 {
		begin := time.Now()
		w.want(200, "wawan", "GET", record+"/fill", "")
		times["open"] = append(times["open"], time.Since(begin))
		begin = time.Now()
		w.want(200, "wawan", "PUT", record+"/fill", fmt.Sprintf(`{"answers":{"f3":"Lain %d"}}`, i))
		times["save"] = append(times["save"], time.Since(begin))
	}
	for what, all := range times {
		slices.Sort(all)
		t.Logf("%s: median %v", what, all[len(all)/2])
		if all[len(all)/2] > 200*time.Millisecond {
			t.Errorf("%s takes %v", what, all[len(all)/2])
		}
	}
	w.want(200, "wawan", "POST", record+"/submit", "{}")
}

// Every step says no in the same way, to whoever may not and whenever it cannot be.
func TestFillRefused(t *testing.T) {
	w := people(t)
	photo := picture(t, "jpeg", 1)
	steps := map[string]func(login string) *httptest.ResponseRecorder{
		"start": func(login string) *httptest.ResponseRecorder { return w.do(login, "POST", ins+"/start", "") },
		"save": func(login string) *httptest.ResponseRecorder {
			return w.do(login, "PUT", ins+"/fill", `{"answers":{"jumlah":"4"}}`)
		},
		"attach": func(login string) *httptest.ResponseRecorder {
			return w.attach(login, ins, "foto", photo, "image/jpeg")
		},
		"detach": func(login string) *httptest.ResponseRecorder {
			return w.do(login, "DELETE", ins+"/fill/foto/file/x", "")
		},
		"submit": func(login string) *httptest.ResponseRecorder { return w.do(login, "POST", ins+"/submit", "{}") },
	}
	all := func(login string, status int, problem string, but ...string) {
		t.Helper()
		for name, step := range steps {
			if slices.Contains(but, name) {
				continue
			}
			if rec := step(login); rec.Code != status || object(rec)["problem"] != problem {
				t.Errorf("%s as %s: %d %s, wanted %d %s", name, login, rec.Code, rec.Body, status, problem)
			}
		}
	}
	all("wawan", 409, "status", "start") // nobody has started
	w.want(200, "wawan", "POST", ins+"/start", "")

	// cika sees all the work of site A now, but it is not hers
	w.exec(`UPDATE role SET reach = 'scoped' WHERE id = 'role-work'`)
	all("cika", 403, "not-yours")
	check(t, "for her", texts(w.want(200, "cika", "GET", ins+"/fill", "")["may"]), "")
	w.exec(`UPDATE inspection SET inspector_id = NULL WHERE id = 'ins-1'`)
	all("wawan", 409, "no-one")
	w.exec(`UPDATE inspection SET inspector_id = 'per-work', opens_at = now() + interval '1 hour' WHERE id = 'ins-1'`)
	all("wawan", 409, "not-yet")
	w.exec(`UPDATE inspection SET opens_at = NULL, closes_at = now() - interval '1 second' WHERE id = 'ins-1'`)
	all("wawan", 409, "closed")
	w.exec(`UPDATE inspection SET closes_at = NULL WHERE id = 'ins-1'`)
	for _, status := range []string{"Pending Review", "Completed", "Cancelled"} {
		w.exec(`UPDATE inspection SET status = ? WHERE id = 'ins-1'`, status)
		all("wawan", 409, "status")
	}
	w.exec(`UPDATE inspection SET status = 'Changes Needed' WHERE id = 'ins-1'`)
	all("wawan", 409, "status", "start")
	check(t, "nothing has come of it", w.count(`SELECT count(*) FROM inspection_answer`)+w.count(`SELECT count(*) FROM stored_file`), 0)
	check(t, "one round", w.count(`SELECT count(*) FROM inspection_round`), 1)
}

// What is wrong with an answer is said at its question, also when it is only kept.
func TestFillWrong(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.complete("wawan", ins)
	for _, send := range [][2]string{{"PUT", ins + "/fill"}, {"POST", ins + "/submit"}} {
		refused := w.refused(400, "answers", "wawan", send[0], send[1], `{"answers":{"terbuka":true,"jumlah":4,"sebab":"a\u0000b","nothing":5}}`)
		check(t, send[0], problems(refused), "terbuka type, sebab type, jumlah type")
		check(t, send[0]+" says which", []any{at(refused, "errors.0.params.type"), at(refused, "errors.2.params.type")}, []any{"pass_fail", "number"})
		check(t, "a choice that finds no room", problems(w.refused(400, "answers", "wawan", send[0], send[1], `{"answers":{"terbuka":["`+strings.Repeat("x", 101)+`"]}}`)), "terbuka option")
		check(t, "too many", problems(w.refused(400, "answers", "wawan", send[0], send[1], `{"answers":{"terbuka":["x"`+strings.Repeat(`,"x"`, 1000)+`]}}`)), "terbuka option")
		check(t, "no answers", problems(w.want(400, "wawan", send[0], send[1], `{"answers":["x"]}`)), "answers <nil>")
	}
	check(t, "nothing of it is kept", w.want(200, "wawan", "GET", ins+"/fill", "")["answers"], map[string]any{"terbuka": "pass", "jumlah": "3"})
	check(t, "a note", problems(w.want(400, "wawan", "POST", ins+"/submit", `{"note":5}`)), "note type")

	w.want(200, "wawan", "POST", ins+"/submit", `{"answers":{"nothing":{"x":1},"foto":"x"},"note":null}`) // not questions of this form
	long := strings.Repeat("y", 1001)
	check(t, "what has to be changed", problems(w.want(400, "cika", "POST", ins+"/revise", `{"note":" ","fields":[{"code":"foto","note":"`+long+`"},{"code":"nothing"}]}`)),
		"note required, fields[0].note max-length, fields[1].code option")
	check(t, "not a list", problems(w.want(400, "cika", "POST", ins+"/revise", `{"note":"x","fields":{"code":"foto"}}`)), "fields <nil>")
	w.want(400, "cika", "POST", ins+"/approve", `{"note":["x"]}`)
	check(t, "not decided", w.count(`SELECT count(*) FROM inspection_decision`), 0)
}

// A record out of reach is not told from one that is not there, whatever is asked.
func TestFillOutOfReach(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.complete("wawan", ins)
	photo := object(w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg"))
	w.want(200, "wawan", "POST", ins+"/submit", "{}")
	w.exec(`UPDATE role_grant SET role_id = 'role-check', reaches = 'one_site' WHERE id = 'grt-other'`) // oki checks site C
	w.exec(`INSERT INTO role_grant (id, reaches, start_date, person_id, role_id, site_id) VALUES ('grt-more', 'one_site', '2026-01-01', 'per-other', 'role-work', 'site-c')`)
	jpeg := picture(t, "jpeg", 2)
	for _, x := range []struct{ method, path, body, kind string }{
		{"GET", "/fill", "", ""}, {"GET", "/fill?round=1", "", ""}, {"GET", "/fill?round=9", "", ""}, {"POST", "/start", "", ""}, {"PUT", "/fill", `{"answers":{"jumlah":"4"}}`, ""},
		{"POST", "/fill/foto/file", jpeg, "image/jpeg"}, {"POST", "/fill/nothing/file", jpeg, "image/jpeg"}, {"DELETE", "/fill/foto/file/" + photo["id"].(string), "", ""},
		{"POST", "/submit", "{}", ""}, {"POST", "/approve", "{}", ""}, {"POST", "/revise", `{"note":"x"}`, ""}, {"POST", "/revise", `{}`, ""},
	} {
		ask := func(record string) (int, string) {
			headers := []string{}
			if x.kind != "" {
				headers = append(headers, "Content-Type", x.kind)
			}
			rec := w.do("oki", x.method, "/inspection/"+record+x.path, x.body, headers...)
			return rec.Code, strings.ReplaceAll(rec.Body.String(), record, "?")
		}
		status, body := ask("ins-1")
		if missing, nothing := ask("ins-9"); status != 404 || status != missing || body != nothing {
			t.Errorf("%s %s: %d %s, but for one that is not there %d %s", x.method, x.path, status, body, missing, nothing)
		}
	}
	check(t, "its photo", w.do("oki", "GET", strings.TrimPrefix(photo["url"].(string), base), "").Code, 404)
}

// Until a round is sent, what is in it is between the service and the person who fills it in.
func TestFillUnsent(t *testing.T) {
	w := people(t)
	secret := "Engsel atas patah"
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"fail","sebab":"`+secret+`","jumlah":"3"}}`)
	first := strings.TrimPrefix(object(w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg"))["url"].(string), base)
	w.attach("wawan", ins, "ttd", picture(t, "png", 1), "image/png")
	hidden := func(login, path string) {
		t.Helper()
		doc := w.want(200, login, "GET", path, "")
		check(t, login+" "+path, []any{doc["answers"], doc["files"], texts(doc["notApplicable"]), at(doc, "progress.done")}, []any{map[string]any{}, map[string]any{}, "", 5})
	}
	for _, login := range []string{"ana", "cika"} {
		hidden(login, ins+"/fill")
		hidden(login, ins+"/fill?round=1")
		check(t, login+" opens the photo", w.do(login, "GET", first, "").Code, 404)
	}
	told := w.count(`SELECT count(*) FROM outbox WHERE payload::text LIKE ?`, "%"+secret+"%") +
		w.count(`SELECT count(*) FROM audit_entry_change WHERE concat(old_value, new_value) LIKE ?`, "%"+secret+"%")
	check(t, "in events and the audit log", told, 0)

	w.want(200, "wawan", "POST", ins+"/submit", "{}")
	check(t, "sent", at(w.want(200, "cika", "GET", ins+"/fill", ""), "answers.sebab"), secret)
	check(t, "and its photo", w.do("cika", "GET", first, "").Code, 200)

	// the next round is hidden again, the first one is not
	w.want(200, "cika", "POST", ins+"/revise", `{"note":"x"}`)
	doc := w.want(200, "wawan", "POST", ins+"/start", "")
	w.attach("wawan", ins, "ttd", picture(t, "png", 1), "image/png")
	second := strings.TrimPrefix(at(doc, "files.foto.0.url").(string), base)
	hidden("cika", ins+"/fill")
	hidden("cika", ins+"/fill?round=2")
	check(t, "the first round", at(w.want(200, "cika", "GET", ins+"/fill?round=1", ""), "answers.sebab"), secret)
	check(t, "its photo and the copy", []any{w.do("cika", "GET", first, "").Code, w.do("cika", "GET", second, "").Code, w.do("wawan", "GET", second, "").Code}, []any{200, 404, 200})
}

// The collections of answers, photos and signatures say no more than the document does.
func TestFillUnsentInLists(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.complete("wawan", ins)
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg")
	ids := []string{}
	for _, table := range []string{"inspection_answer", "inspection_photo", "inspection_signature"} {
		var id string
		if err := w.d.DB.Raw(`SELECT id FROM ` + table + ` LIMIT 1`).Scan(&id).Error; err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
	}
	seen := func(login string) (out []any) {
		for i, collection := range []string{"inspectionAnswer", "inspectionPhoto", "inspectionSignature"} {
			rec := w.do(login, "GET", "/"+collection, "")
			out = append(out, rec.Header().Get("X-Total-Count"), w.do(login, "GET", "/"+collection+"/"+ids[i], "").Code)
		}
		return out
	}
	nothing, everything := []any{0, 404, 0, 404, 0, 404}, []any{4, 200, 1, 200, 1, 200}
	check(t, "before it is sent", seen("cika"), nothing)
	w.exec(`UPDATE role SET reach = 'all' WHERE id = 'role-check'`)
	check(t, "for somebody who reaches everything", seen("cika"), nothing)
	check(t, "that it is being filled in is no secret", w.do("cika", "GET", "/inspectionRound", "").Header().Get("X-Total-Count"), 1)
	w.want(200, "wawan", "POST", ins+"/submit", "{}")
	check(t, "sent", w.count(`SELECT count(*) FROM inspection_answer`), 5) // and one that did not apply
	everything[0] = 5
	check(t, "after it was sent", seen("cika"), everything)
	w.exec(`UPDATE role SET reach = 'scoped' WHERE id = 'role-check'`)
	check(t, "for somebody of the region", seen("cika"), everything)
}

// Whoever got no answer sends the same once more, and nothing happens twice.
func TestFillSentAgain(t *testing.T) {
	w := people(t)
	again := func(what string, status int, send func() *httptest.ResponseRecorder) map[string]any {
		t.Helper()
		first, second := send(), send()
		if first.Code != status || second.Code != status || first.Body.String() != second.Body.String() {
			t.Fatalf("%s: %d %s\nand then %d %s", what, first.Code, first.Body, second.Code, second.Body)
		}
		return object(first)
	}
	post := func(login, path, body, key string) func() *httptest.ResponseRecorder {
		return func() *httptest.ResponseRecorder { return w.do(login, "POST", path, body, "Idempotency-Key", key) }
	}
	again("start", 200, post("wawan", ins+"/start", "", "a"))
	for _, x := range [][3]string{{"foto", "jpeg", "image/jpeg"}, {"ttd", "png", "image/png"}} {
		same := picture(t, x[1], 7)
		again(x[0], 201, func() *httptest.ResponseRecorder { return w.attach("wawan", ins, x[0], same, x[2]) })
	}
	check(t, "files", []any{w.count(`SELECT count(*) FROM inspection_photo`), w.count(`SELECT count(*) FROM inspection_signature`), w.count(`SELECT count(*) FROM stored_file`)}, []any{1, 1, 2})
	again("submit", 200, post("wawan", ins+"/submit", `{"answers":{"terbuka":"pass","jumlah":"3"}}`, "b"))
	w.want(422, "wawan", "POST", ins+"/submit", `{"answers":{"terbuka":"fail"}}`, "Idempotency-Key", "b")
	again("revise", 200, post("cika", ins+"/revise", `{"note":"Ulangi"}`, "c"))
	w.refused(409, "status", "cika", "POST", ins+"/revise", `{"note":"Ulangi"}`, "Idempotency-Key", "d") // this is somebody else's idea
	again("start 2", 200, post("wawan", ins+"/start", "", "d"))
	w.attach("wawan", ins, "ttd", picture(t, "png", 8), "image/png")
	again("submit 2", 200, post("wawan", ins+"/submit", `{"note":"Sudah"}`, "e"))
	again("approve", 200, post("cika", ins+"/approve", `{}`, "f"))
	check(t, "rounds, decisions, steps", []any{w.count(`SELECT count(*) FROM inspection_round`), w.count(`SELECT count(*) FROM inspection_decision`), w.count(`SELECT count(*) FROM inspection_history`)}, []any{2, 2, 6})

	// one that was on its way all the time finds everything done
	check(t, "late", at(object(post("wawan", ins+"/submit", `{"answers":{"terbuka":"pass","jumlah":"3"}}`, "b")()), "record.status"), "Completed")
}

// Nobody sends or decides about something else than what is on their screen (If-Match).
func TestFillOldScreen(t *testing.T) {
	w := people(t)
	seen := func() string { return at(w.want(200, "wawan", "GET", ins+"/fill", ""), "round.revision").(string) }
	old := []string{}
	for _, note := range []string{"first", "second", "third"} { // each has as many changes as the one before
		w.want(200, "wawan", "POST", ins+"/start", "")
		started := seen()
		w.complete("wawan", ins)
		w.want(412, "wawan", "POST", ins+"/submit", "{}", "If-Match", started) // a second device
		w.want(200, "wawan", "POST", ins+"/submit", `{"note":"`+note+`"}`, "If-Match", seen())
		sent := seen()
		for _, revision := range append(old, started) {
			w.want(412, "cika", "POST", ins+"/approve", "{}", "If-Match", revision)
			w.want(412, "cika", "POST", ins+"/revise", `{"note":"x"}`, "If-Match", revision)
		}
		old = append(old, started, sent)
		check(t, "in the header too", w.do("cika", "GET", ins+"/fill", "").Header().Get("ETag"), sent)
		w.want(200, "cika", "POST", ins+"/revise", `{"note":"Ulangi"}`, "If-Match", sent)
	}
	check(t, "one decision for each round", w.count(`SELECT count(*) FROM inspection_decision`), 3)
}

// The work is given to somebody else, and rights are taken away, while it is being done.
func TestFillGivenAway(t *testing.T) {
	w := people(t).checked()
	ctx := context.Background()
	assign := func(person string) {
		t.Helper()
		w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"`+person+`"}}`)
	}
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.complete("wawan", ins)
	photo := strings.TrimPrefix(object(w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg"))["url"].(string), base)
	files := w.count(`SELECT count(*) FROM stored_file`)
	late := w.slowly(ctx, "wawan", ins, "foto", picture(t, "jpeg", 2), func() error { assign("per-check"); return nil })
	check(t, "a photo that arrives after that", []any{late.Code, w.count(`SELECT count(*) FROM stored_file`)}, []any{404, files})
	w.want(404, "wawan", "PUT", ins+"/fill", `{"answers":{"jumlah":"5"}}`)
	w.want(404, "wawan", "POST", ins+"/submit", "{}")
	check(t, "whose photo it is", []any{w.do("wawan", "GET", photo, "").Code, w.do("cika", "GET", photo, "").Code}, []any{404, 200})

	// a signature counts for whoever has the work, also when it comes back
	w.attach("cika", ins, "ttd", picture(t, "png", 5), "image/png")
	assign("per-work")
	doc := w.want(200, "wawan", "GET", ins+"/fill", "")
	check(t, "back again", []any{at(doc, "files.ttd"), at(doc, "progress.done"), at(doc, "round.by.name")}, []any{nil, 3, "Cika Pemeriksa"})
	check(t, "nobody's signature", problems(w.refused(400, "answers", "wawan", "POST", ins+"/submit", "{}")), "ttd required")
	w.attach("wawan", ins, "ttd", picture(t, "png", 6), "image/png")
	check(t, "one signature", w.count(`SELECT count(*) FROM inspection_signature WHERE removed_at IS NULL AND signer_id = 'per-work'`), 1)

	// the right, the grant and the person
	w.exec(`UPDATE role_right SET can_update = false WHERE role_id = 'role-work'`)
	w.want(403, "wawan", "POST", ins+"/submit", "{}")
	check(t, "he can still look", texts(w.want(200, "wawan", "GET", ins+"/fill", "")["may"]), "")
	w.exec(`UPDATE role_right SET can_update = true WHERE role_id = 'role-work'`)
	w.exec(`UPDATE role_grant SET end_date = now() - interval '1 minute' WHERE id = 'grt-work'`)
	w.want(403, "wawan", "GET", ins+"/fill", "")
	w.exec(`UPDATE role_grant SET end_date = NULL WHERE id = 'grt-work'`)
	w.want(200, "ana", "POST", "/person/per-work/deactivate", `{"statusReason":"Cuti"}`)
	w.want(401, "wawan", "POST", ins+"/submit", "{}")
	assign("per-check")
	w.attach("cika", ins, "ttd", picture(t, "png", 9), "image/png")
	w.want(200, "cika", "POST", ins+"/submit", "{}")
}

// An upload that breaks off, a client that goes away, and a database that says no.
func TestFillBrokenOff(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	jpeg := picture(t, "jpeg", 1)
	left := func(what string, rec *httptest.ResponseRecorder, codes ...int) {
		t.Helper()
		if !slices.Contains(codes, rec.Code) {
			t.Errorf("%s: %d %s", what, rec.Code, rec.Body)
		}
		check(t, what, []any{w.count(`SELECT count(*) FROM stored_file`) + w.count(`SELECT count(*) FROM inspection_photo`), len(w.contents())}, []any{0, 0})
	}
	left("broken off", w.slowly(context.Background(), "wawan", ins, "foto", jpeg, func() error { return io.ErrUnexpectedEOF }), 400)
	ctx, leave := context.WithCancel(context.Background())
	left("gone", w.slowly(ctx, "wawan", ins, "foto", jpeg, func() error { leave(); return nil }), 499)

	// somebody who leaves while others are working on the record
	ctx, leave = context.WithCancel(context.Background())
	busy := w.d.DB.Begin()
	busy.Exec(`SELECT 1 FROM inspection WHERE id = 'ins-1' FOR UPDATE`)
	answer := make(chan int)
	go func() {
		req := httptest.NewRequest("PUT", base+ins+"/fill", strings.NewReader(`{"answers":{"jumlah":"4"}}`)).WithContext(ctx)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Login", "wawan")
		rec := httptest.NewRecorder()
		w.e.ServeHTTP(rec, req)
		answer <- rec.Code
	}()
	w.blocked(1)
	leave()
	check(t, "left while waiting", <-answer, 499)
	busy.Rollback()
	w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"pass"}}`)
	check(t, "what was kept", w.want(200, "wawan", "GET", ins+"/fill", "")["answers"], map[string]any{"terbuka": "pass"})

	// the file is in its folder already when the database refuses the rest
	w.exec(`ALTER TABLE inspection_photo ADD CONSTRAINT nothing CHECK (file_name IS NULL)`)
	check(t, "refused by the database", []any{w.attach("wawan", ins, "foto", jpeg, "image/jpeg").Code, w.count(`SELECT count(*) FROM stored_file`), len(w.contents())}, []any{400, 0, 1})
	w.exec(`ALTER TABLE inspection_photo DROP CONSTRAINT nothing`)
	photo := object(w.attach("wawan", ins, "foto", jpeg, "image/jpeg"))
	check(t, "and then taken", []any{w.do("wawan", "GET", strings.TrimPrefix(photo["url"].(string), base), "").Code, len(w.contents())}, []any{200, 1})
}

// failsOnce ends the first change of a table the way PostgreSQL ends a transaction for the
// sake of another one: the service has to do everything once more.
func (w *world) failsOnce(table string) {
	w.t.Helper()
	w.exec(`CREATE SEQUENCE lost`)
	w.exec(`CREATE FUNCTION lose() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF nextval('lost') = 1 THEN RAISE EXCEPTION 'lost' USING ERRCODE = '40P01'; END IF; RETURN NEW; END $$`)
	w.exec(`CREATE TRIGGER lose BEFORE INSERT OR UPDATE ON ` + table + ` FOR EACH ROW EXECUTE FUNCTION lose()`)
}

func (w *world) failed() {
	w.t.Helper()
	if n := w.count(`SELECT last_value FROM lost WHERE is_called`); n == 0 {
		w.t.Error("nothing has failed")
	}
	w.exec(`DROP FUNCTION lose CASCADE`)
	w.exec(`DROP SEQUENCE lost`)
}

// Nothing is left of a transaction that has to be done again.
func TestFillDoneAgain(t *testing.T) {
	w := people(t)
	jpeg, png := picture(t, "jpeg", 1), picture(t, "png", 1)
	for _, x := range []struct {
		table string
		step  func() *httptest.ResponseRecorder
	}{
		{"outbox", func() *httptest.ResponseRecorder { return w.do("wawan", "POST", ins+"/start", "") }},
		{"inspection_round", func() *httptest.ResponseRecorder {
			return w.do("wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"fail","sebab":"Patah","jumlah":"3"}}`)
		}},
		{"audit_entry", func() *httptest.ResponseRecorder { return w.attach("wawan", ins, "foto", jpeg, "image/jpeg") }},
		{"audit_entry", func() *httptest.ResponseRecorder { return w.attach("wawan", ins, "ttd", png, "image/png") }},
		{"idempotency_key", func() *httptest.ResponseRecorder {
			return w.do("wawan", "POST", ins+"/submit", `{"note":"Selesai"}`, "Idempotency-Key", "a")
		}},
		{"outbox", func() *httptest.ResponseRecorder {
			return w.do("cika", "POST", ins+"/revise", `{"note":"x","fields":[{"code":"foto"},{"code":"ttd"}]}`)
		}},
		{"inspection_history", func() *httptest.ResponseRecorder { return w.do("wawan", "POST", ins+"/start", "") }},
	} {
		w.failsOnce(x.table)
		rec := x.step()
		w.failed()
		if rec.Code >= 300 {
			t.Fatalf("%s: %d %s", x.table, rec.Code, rec.Body)
		}
	}
	for table, want := range map[string]int64{"inspection_round": 2, "inspection_answer": 9, "inspection_photo": 2, "inspection_signature": 1, "stored_file": 3, "inspection_decision": 1,
		"inspection_decision_flagged": 2, "inspection_history": 4, "outbox WHERE resource_id = 'ins-1' AND event_type <> 'InspectionCreateEvent'": 8, "audit_entry": 7} {
		check(t, table, w.count(`SELECT count(*) FROM `+table), want)
	}
	doc := w.want(200, "wawan", "GET", ins+"/fill", "")
	check(t, "the second round", []any{at(doc, "round.number"), doc["answers"], w.do("wawan", "GET", strings.TrimPrefix(at(doc, "files.foto.0.url").(string), base), "").Code},
		[]any{2, map[string]any{"terbuka": "fail", "sebab": "Patah", "jumlah": "3"}, 200})
}

// Of sending and calling off at the same moment, one happens.
func TestFillCalledOff(t *testing.T) {
	w := people(t)
	for i := range 6 {
		record := "/inspection/" + w.want(201, "cika", "POST", "/inspection", `{"dueAt":"2030-01-01T00:00:00Z","sheetVersion":{"id":"ver-door-1"},"site":{"id":"site-a"},"inspector":{"id":"per-work"}}`)["id"].(string)
		w.want(200, "wawan", "POST", record+"/start", "")
		w.complete("wawan", record)
		got := atOnce(2, func(i int) *httptest.ResponseRecorder {
			if i == 0 {
				return w.do("wawan", "POST", record+"/submit", "{}")
			}
			return w.do("ana", "POST", record+"/cancel", `{"cancelReason":"x"}`)
		})
		status := at(w.want(200, "ana", "GET", record, ""), "status")
		sent := w.count(`SELECT count(*) FROM inspection_round WHERE submitted_at IS NOT NULL AND inspection_id = ?`, strings.TrimPrefix(record, "/inspection/"))
		if won := []any{got[0].Code, got[1].Code, status, sent}; fmt.Sprint(won) != fmt.Sprint([]any{200, 409, "Pending Review", 1}) && fmt.Sprint(won) != fmt.Sprint([]any{409, 200, "Cancelled", 0}) {
			t.Errorf("%d: %v", i, won)
		}
	}
}

// Many devices and people at once: one after the other, and nobody is told that the
// service is broken.
func TestFillStorm(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.exec(`UPDATE sheet_version_field SET max_files = 100 WHERE code = 'foto'`)
	for _, rec := range atOnce(60, func(i int) *httptest.ResponseRecorder {
		switch i % 6 {
		case 0:
			return w.do("wawan", "PUT", ins+"/fill", fmt.Sprintf(`{"answers":{"jumlah":"%d","terbuka":"pass"}}`, 1+i%6))
		case 1:
			return w.attach("wawan", ins, "foto", picture(t, "jpeg", uint8(i)), "image/jpeg")
		case 2:
			return w.attach("wawan", ins, "ttd", picture(t, "png", uint8(i)), "image/png")
		case 3:
			return w.do("cika", "GET", ins+"/fill", "")
		case 4:
			return w.do("ana", "PATCH", ins, `{"dueAt":"2031-01-01T00:00:00Z"}`)
		}
		return w.do("wawan", "POST", ins+"/start", "")
	}) {
		if rec.Code >= 300 {
			t.Errorf("%d %s", rec.Code, rec.Body)
		}
	}
	check(t, "what is there", []any{w.count(`SELECT count(*) FROM inspection_round`), w.count(`SELECT count(*) FROM inspection_photo WHERE removed_at IS NULL`),
		w.count(`SELECT count(*) FROM inspection_signature WHERE removed_at IS NULL`), w.count(`SELECT count(*) FROM stored_file WHERE deleted_at IS NULL`)}, []any{1, 10, 1, 11})
	w.want(200, "wawan", "POST", ins+"/submit", "{}")
}

// A form with every kind of question gives back what was filled in.
func TestFillEveryKind(t *testing.T) {
	w := people(t)
	kinds := []string{"short_text", "long_text", "number", "decimal", "rating", "date", "time", "date_time", "single_select", "radio_button", "multi_select", "checkbox", "yes_no", "pass_fail", "instruction", "photo_upload", "file_attachment", "digital_signature"}
	fields, options := []string{}, []string{}
	for _, kind := range kinds {
		fields = append(fields, fmt.Sprintf(`{"code":"%s","sectionCode":"s","type":"%s","label":"%s","content":"x","required":true}`, kind, kind, kind))
	}
	for _, kind := range []string{"single_select", "radio_button", "multi_select"} {
		for _, v := range []string{"a", "b", "c"} {
			options = append(options, fmt.Sprintf(`{"fieldCode":"%s","value":"%s","label":"%s"}`, kind, v, v))
		}
	}
	record := w.with(`{"section":[{"code":"s","name":"S"}],"field":[` + strings.Join(fields, ",") + `],"option":[` + strings.Join(options, ",") + `],
		"fileType":[{"fieldCode":"photo_upload","mimeType":"image/jpeg"},{"fieldCode":"file_attachment","mimeType":"application/pdf"}],
		"rule":[{"code":"r","action":"hide","targetFieldCode":"multi_select"}],"condition":[{"ruleCode":"r","triggerFieldCode":"short_text","operator":"empty"}]}`)
	w.want(200, "wawan", "POST", record+"/start", "")
	answers := map[string]any{"short_text": "Pintu \"utara\" <1> & 2 😀", "long_text": "satu\ndua\n", "number": "-4", "decimal": "12.50", "rating": "5", "date": "2027-01-31", "time": "06:00", "date_time": "2027-01-31T06:00",
		"single_select": "a", "radio_button": "b", "multi_select": []any{"c", "a"}, "checkbox": "true", "yes_no": "no", "pass_fail": "pass"}
	keep := func(answers map[string]any) {
		t.Helper()
		body, _ := json.Marshal(map[string]any{"answers": answers})
		w.want(200, "wawan", "PUT", record+"/fill", string(body))
	}
	have := func(login string) any { return w.want(200, login, "GET", record+"/fill", "")["answers"] }
	keep(answers)
	check(t, "all of it", have("wawan"), answers)
	for _, x := range [][]any{{"b"}, {}, {"a", "b", "c"}} {
		keep(map[string]any{"multi_select": x})
		check(t, "choices", w.count(`SELECT count(*) FROM inspection_answer_chosen`), len(x))
	}
	keep(map[string]any{"multi_select": nil, "number": nil})
	check(t, "taken away", problems(w.refused(400, "answers", "wawan", "POST", record+"/submit", "{}")), "number required, multi_select required, photo_upload files-min, file_attachment files-min, digital_signature required")
	keep(answers)
	for field, content := range map[string]string{"photo_upload": picture(t, "jpeg", 1), "file_attachment": "%PDF-1.7 daftar", "digital_signature": picture(t, "png", 1)} {
		if rec := w.attach("wawan", record, field, content, "application/octet-stream"); rec.Code != 201 {
			t.Fatalf("%s: %d %s", field, rec.Code, rec.Body)
		}
	}
	w.want(200, "wawan", "POST", record+"/submit", "{}")
	check(t, "as it was sent", have("cika"), answers)

	// a list that a condition takes away goes as a whole
	w.want(200, "cika", "POST", record+"/revise", `{"note":"x"}`)
	w.want(200, "wawan", "POST", record+"/start", "")
	check(t, "copied", have("wawan"), answers)
	w.exec(`UPDATE sheet_version_field SET required = false WHERE code = 'short_text'`)
	w.attach("wawan", record, "digital_signature", picture(t, "png", 2), "image/png")
	doc := w.want(200, "wawan", "POST", record+"/submit", `{"answers":{"short_text":null}}`)
	check(t, "without the list", []any{at(doc, "answers.multi_select"), at(doc, "answers.short_text"), texts(doc["notApplicable"]), w.count(`SELECT count(*) FROM inspection_answer_chosen`)}, []any{nil, nil, "multi_select", 2})
}

// The hash of a round can be computed again from what is stored: the version of the form and,
// for each question in the order of the form, the answer and the contents of the files.
func TestFillHash(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"fail","sebab":"Engsel <atas> & bawah","jumlah":"3"}}`)
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg")
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 2), "image/jpeg")
	w.attach("wawan", ins, "ttd", picture(t, "png", 1), "image/png")
	w.want(200, "wawan", "POST", ins+"/submit", "{}")
	type part struct {
		Code   string
		Answer any
		Files  []string
	}
	var parts []part
	for _, code := range []string{"terbuka", "sebab", "foto", "jumlah", "ttd"} {
		var answer *string
		w.d.DB.Raw(`SELECT value FROM inspection_answer WHERE field_code = ?`, code).Scan(&answer)
		p := part{Code: code, Files: []string{}}
		if answer != nil {
			p.Answer = *answer
		}
		w.d.DB.Raw(`SELECT sha256 FROM stored_file WHERE record_id = 'ins-1' AND field = ? AND deleted_at IS NULL ORDER BY sha256`, code).Scan(&p.Files)
		parts = append(parts, p)
	}
	data, _ := json.Marshal([]any{"ver-door-1", parts})
	check(t, "computed again", w.count(`SELECT count(*) FROM inspection_round WHERE content_hash = ?`, fmt.Sprintf("%x", sha256.Sum256(data))), 1)

	// the same photos taken once more, the other way round, are nothing new
	w.want(200, "cika", "POST", ins+"/revise", `{"note":"x"}`)
	doc := w.want(200, "wawan", "POST", ins+"/start", "")
	w.want(204, "wawan", "DELETE", ins+"/fill/foto/file/"+at(doc, "files.foto.0.id").(string), "")
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg")
	w.attach("wawan", ins, "ttd", picture(t, "png", 2), "image/png")
	w.refused(409, "unchanged", "wawan", "POST", ins+"/submit", `{"note":"  "}`)
}

// What a whole life leaves behind: for whoever looks at the record, at the audit log, and
// for other services.
func TestFillStory(t *testing.T) {
	w := people(t)
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.want(200, "wawan", "POST", ins+"/start", "") // once more is no step
	w.want(200, "wawan", "PUT", ins+"/fill", `{"answers":{"terbuka":"fail","sebab":"Engsel atas","jumlah":"3"}}`)
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg")
	w.attach("wawan", ins, "ttd", picture(t, "png", 1), "image/png")
	w.attach("wawan", ins, "ttd", picture(t, "png", 2), "image/png")
	w.want(200, "wawan", "POST", ins+"/submit", "{}")
	w.want(200, "cika", "POST", ins+"/revise", `{"note":"Foto kabur","fields":[{"code":"foto","note":"Ulangi"}]}`)
	doc := w.want(200, "wawan", "POST", ins+"/start", "")
	w.want(204, "wawan", "DELETE", ins+"/fill/foto/file/"+at(doc, "files.foto.0.id").(string), "")
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 2), "image/jpeg")
	w.attach("wawan", ins, "ttd", picture(t, "png", 3), "image/png")
	w.want(200, "wawan", "POST", ins+"/submit", `{"note":"Foto baru"}`)
	w.want(200, "cika", "POST", ins+"/approve", "{}")

	lines := func(sql string) string {
		t.Helper()
		var out []string
		if err := w.d.DB.Raw(sql).Scan(&out).Error; err != nil {
			t.Fatal(err)
		}
		return "\n" + strings.Join(out, "\n")
	}
	check(t, "history", lines(`SELECT concat_ws(' | ', h.from_status || ' > ' || h.to_status, p.login, h.reason) FROM inspection_history h JOIN person p ON p.id = h.actor_id ORDER BY h.occurred_at`), `
Not Started > In Progress | wawan
In Progress > Pending Review | wawan
Pending Review > Changes Needed | cika | Foto kabur
Changes Needed > In Progress | wawan
In Progress > Pending Review | wawan | Foto baru
Pending Review > Completed | cika`)
	check(t, "audit", lines(`SELECT concat_ws(' | ', e.object_type, e.object_name, e.action, p.login, e.reason, (SELECT c.attribute || ': ' || concat_ws(' > ', c.old_value, c.new_value) FROM audit_entry_change c WHERE c.owner_id = e.id AND e.action IN ('attach', 'detach')))
		FROM audit_entry e JOIN person p ON p.id = e.actor_id ORDER BY e.occurred_at`), `
inspection | CONTOH-1 | start | wawan
inspection | CONTOH-1 | attach | wawan | Foto pintu: foto.jpg
inspection | CONTOH-1 | attach | wawan | Tanda tangan: signature.png
inspection | CONTOH-1 | detach | wawan | Tanda tangan: signature.png
inspection | CONTOH-1 | attach | wawan | Tanda tangan: signature.png
inspection | CONTOH-1 | submit | wawan
inspectionDecision | CONTOH-1 | create | cika
inspection | CONTOH-1 | revise | cika | Foto kabur
inspection | CONTOH-1 | start | wawan
inspection | CONTOH-1 | detach | wawan | Foto pintu: foto.jpg
inspection | CONTOH-1 | attach | wawan | Foto pintu: foto.jpg
inspection | CONTOH-1 | attach | wawan | Tanda tangan: signature.png
inspection | CONTOH-1 | submit | wawan | Foto baru
inspectionDecision | CONTOH-1 | create | cika
inspection | CONTOH-1 | approve | cika`)
	check(t, "events", lines(`SELECT concat_ws(' | ', event_type, payload->'event'->'inspection'->>'status', payload->'event'->'inspectionDecision'->>'decision') FROM outbox WHERE resource_id = 'ins-1' AND event_type <> 'InspectionCreateEvent' OR event_type LIKE 'InspectionD%' ORDER BY seq`), `
InspectionAttributeValueChangeEvent | In Progress
InspectionStateChangeEvent | In Progress
InspectionAttributeValueChangeEvent | Pending Review
InspectionStateChangeEvent | Pending Review
InspectionDecisionCreateEvent | request_changes
InspectionAttributeValueChangeEvent | Changes Needed
InspectionStateChangeEvent | Changes Needed
InspectionAttributeValueChangeEvent | In Progress
InspectionStateChangeEvent | In Progress
InspectionAttributeValueChangeEvent | Pending Review
InspectionStateChangeEvent | Pending Review
InspectionDecisionCreateEvent | approve
InspectionAttributeValueChangeEvent | Completed
InspectionStateChangeEvent | Completed`)
	check(t, "what is told about the round", lines(`SELECT concat_ws(' | ', name, note, (submitted_at = saved_at OR submitted_at < saved_at)::text) FROM inspection_round ORDER BY number`), `
CONTOH-1-1 | true
CONTOH-1-2 | Foto baru | true`)
}
