//go:build integration

package app

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"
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
	check(t, "the first round is as it was", []any{at(first1, "round.number"), at(first1, "files.foto.0.id")}, []any{1, at(object(photo), "id")})
	w.want(404, "cika", "GET", ins+"/fill?round=3", "")
	w.refused(409, "status", "wawan", "POST", ins+"/start", "")
	w.refused(409, "status", "cika", "POST", ins+"/approve", "{}")
	check(t, "nothing is lost", w.count(`SELECT count(*) FROM inspection_photo WHERE removed_at IS NOT NULL`), 1)
}

func TestFillWho(t *testing.T) {
	w := people(t)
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

	w.want(200, "ana", "POST", "/inspection/ins-2/assign", `{"inspector":{"id":"per-work"}}`)
	if err := w.d.DB.Exec(`UPDATE inspection SET inspector_id = NULL WHERE id = 'ins-1'`).Error; err != nil {
		t.Fatal(err)
	}
	w.want(404, "wawan", "POST", ins+"/start", "") // nobody's: it is not his any more
	w.want(200, "wawan", "POST", "/inspection/ins-2/start", "")
}

// Whoever gets the work of somebody else goes on with it, and signs it themselves.
func TestFillTakenOver(t *testing.T) {
	w := people(t)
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
	w.attach("wawan", ins, "ttd", picture(t, "png", 1), "image/png")
	w.want(200, "wawan", "POST", ins+"/submit", `{"answers":{"terbuka":"pass","jumlah":"3"}}`)
}

// How long opening and keeping a large form takes.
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
	body := fmt.Sprintf(`{"name":"Besar","reviewMode":"none","draftAllowed":true,"sheet":{"id":"sht-door"},"topic":{"id":"top-safety"},"section":[%s],"field":[%s],"rule":[%s],"condition":[%s]}`,
		strings.Join(sections, ","), strings.Join(fields, ","), strings.Join(rules, ","), strings.Join(conditions, ","))
	draft := strings.TrimPrefix(w.draft(), "/sheetVersion/")
	w.want(200, "ana", "PATCH", "/sheetVersion/"+draft, body)
	w.want(200, "ana", "POST", "/sheetVersion/"+draft+"/publish", `{"changeNote":"Besar"}`)
	made := w.want(201, "cika", "POST", "/inspection", `{"dueAt":"2030-01-01T00:00:00Z","sheetVersion":{"id":"`+draft+`"},"site":{"id":"site-a"},"inspector":{"id":"per-work"}}`)
	record := "/inspection/" + made["id"].(string)
	w.want(200, "wawan", "POST", record+"/start", "")
	answers := []string{}
	for i := range 100 {
		answers = append(answers, fmt.Sprintf(`"f%d":"Jawaban %d"`, i, i))
	}
	w.want(200, "wawan", "PUT", record+"/fill", `{"answers":{`+strings.Join(answers, ",")+`}}`)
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

var _ = http.StatusOK
