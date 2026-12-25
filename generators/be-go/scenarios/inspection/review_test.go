//go:build integration

package app

import (
	"fmt"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"example.com/tmf/inspection/internal/insp/accessreviewitem"
	"example.com/tmf/inspection/internal/insp/review"
)

// Everybody's access is looked at from time to time. ana opens the reviews and decides;
// about ana's own grant somebody else does, who has to have the right to.

// decides gives a role the right to decide in reviews.
func (w *world) decides(role string) {
	w.t.Helper()
	w.want(200, "ana", "PUT", "/role/"+role+"/matrix", `{"rows":[{"feature":"ftr-review","rights":{"read":true,"update":true}}]}`)
}

// period is the body for a new review of ana's, with cika for what ana cannot decide.
func period(more string) string {
	return `{"name":"Q1","dueDate":"2030-01-01T00:00:00Z","reviewer":{"id":"per-admin"},"secondReviewer":{"id":"per-check"}` + more + `}`
}

// open starts a review and returns its id.
func (w *world) open(more string) string {
	w.t.Helper()
	return w.make("ana", "/accessReview", period(more))
}

// items are those of a review, in their order.
func (w *world) items(review string) []map[string]any {
	w.t.Helper()
	list, _ := w.want(200, "ana", "GET", "/accessReviewItem?limit=100&accessReview.id="+review, "")["list"].([]any)
	out := make([]map[string]any, len(list))
	for i := range list {
		out[i] = list[i].(map[string]any)
	}
	return out
}

// about is the item of a review about one grant; nil when there is none.
func (w *world) about(review, grant string) map[string]any {
	w.t.Helper()
	all := w.items(review)
	if i := slices.IndexFunc(all, func(x map[string]any) bool { return at(x, "roleGrant.id") == grant }); i >= 0 {
		return all[i]
	}
	return nil
}

// grants are the grants the items of a review are about.
func (w *world) grants(review string) string {
	w.t.Helper()
	var out []string
	for _, x := range w.items(review) {
		out = append(out, at(x, "roleGrant.id").(string))
	}
	slices.Sort(out)
	return strings.Join(out, " ")
}

func indicators(item map[string]any) string {
	var out []string
	list, _ := item["indicator"].([]any)
	for _, x := range list {
		out = append(out, x.(map[string]any)["code"].(string))
	}
	return strings.Join(out, " ")
}

// decide is an answer to an item as its reviewer gives it.
func (w *world) decide(login, item, body string) *httptest.ResponseRecorder {
	return w.do(login, "POST", "/accessReviewItem/"+item+"/decide", body)
}

func TestReviewOpen(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	r := w.want(201, "ana", "POST", "/accessReview", period(""))
	check(t, "open", []any{r["status"], r["closedAt"]}, []any{"open", nil})
	id := r["id"].(string)

	var got []string
	for _, x := range w.items(id) {
		got = append(got, strings.Join([]string{at(x, "roleGrant.id").(string), x["personSnapshot"].(string), x["roleSnapshot"].(string), x["placeSnapshot"].(string),
			x["workSnapshot"].(string), at(x, "reviewer.id").(string), x["decision"].(string), indicators(x)}, " | "))
	}
	check(t, "items", strings.Join(got, "\n"), strings.Join([]string{ // by the names of the people
		"grt-admin | Ana Admin | Administrator | Semua lokasi | Tidak ada | per-check | not_reviewed | all_data_scope",
		"grt-check | Cika Pemeriksa | Pemeriksa | Semua lokasi di satu wilayah: Barat (hanya Keselamatan) | Tidak ada | per-admin | not_reviewed | executor_and_verifier",
		"grt-check-works | Cika Pemeriksa | Petugas | Gedung A | Tidak ada | per-admin | not_reviewed | no_active_assignment executor_and_verifier",
		"grt-other | Oki Petugas | Petugas | Gedung C | Tidak ada | per-admin | not_reviewed | no_active_assignment",
		"grt-work | Wawan Petugas | Petugas | Gedung A | Gedung A | per-admin | not_reviewed | ",
	}, "\n"))
	for grant, want := range map[string]string{
		"grt-check": "Orang dan perannya: Lihat\nTinjauan akses: Lihat, Ubah\nLokasi dan topik: Lihat\nLembar periksa: Lihat\nPenugasan: Buat, Lihat, Ubah\nPemeriksaan hasil: Lihat, Setujui",
		"grt-work":  "Pengerjaan sendiri: Lihat, Ubah",
	} {
		check(t, "rights of "+grant, w.about(id, grant)["rightsSnapshot"], want)
	}
	if all, _ := w.about(id, "grt-admin")["rightsSnapshot"].(string); !strings.HasPrefix(all, "Orang dan perannya: Buat, Lihat, Ubah, Buat kata sandi sementara, Aktifkan, Nonaktifkan\nPeran dan matriks: ") ||
		!strings.Contains(all, "\nLembar periksa: Buat, Lihat, Ubah, Publikasikan, Buat versi baru\n") {
		t.Errorf("rights of the administrator: %s", all)
	}

	// what an item says stays, whatever is called or allowed otherwise later
	before := fmt.Sprint(w.items(id))
	w.want(200, "ana", "PATCH", "/person/per-work", `{"name":"Wawan Baru"}`)
	w.want(200, "ana", "PATCH", "/role/role-work", `{"name":"Pelaksana"}`)
	w.want(200, "ana", "PATCH", "/region/reg-west", `{"name":"Sumatra"}`)
	w.want(200, "ana", "PUT", "/role/role-work/matrix", `{"rows":[{"feature":"ftr-work","rights":{"update":false}}]}`)
	w.exec(`DELETE FROM placement; DELETE FROM role_grant_topic`)
	check(t, "later", fmt.Sprint(w.items(id)), before)
	// a request that is sent twice opens one review
	for range 2 {
		w.want(201, "ana", "POST", "/accessReview", period(`,"id":"again"`), "Idempotency-Key", "once")
	}
	check(t, "once", len(w.items("again")), 5)
	w.want(403, "cika", "POST", "/accessReview", period("")) // decides, but opens none
}

// Which grants are looked at: those that count now, of people who can sign in.
func TestReviewGrants(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	w.exec(`INSERT INTO role_grant (id, reaches, person_id, role_id, site_id, start_date, end_date) VALUES
		('later', 'one_site', 'per-work', 'role-work', 'site-b', now() + interval '1 day', NULL), ('over', 'one_site', 'per-work', 'role-work', 'site-b', '2026-01-01', now() - interval '1 minute'),
		('soon', 'one_site', 'per-work', 'role-work', 'site-b', '2026-01-01', now() + interval '1 day')`)
	check(t, "in force", w.grants(w.open("")), "grt-admin grt-check grt-check-works grt-other grt-work soon")
	w.exec(`UPDATE role_grant SET deleted_at = now() WHERE id = 'soon'`)
	w.want(200, "ana", "POST", "/person/per-other/deactivate", `{"statusReason":"Pindah"}`)
	check(t, "of active people", w.grants(w.open("")), "grt-admin grt-check grt-check-works grt-work")

	// a role that is not in use gives nothing; the grant is there all the same
	w.want(200, "ana", "PATCH", "/role/role-work", `{"status":"inactive"}`)
	x := w.about(w.open(""), "grt-work")
	check(t, "a role that is not in use", []any{x["roleSnapshot"], x["rightsSnapshot"], indicators(x)}, []any{"Petugas", "Pengerjaan sendiri: Lihat, Ubah", "role_not_relevant"})
	w.want(200, "ana", "PATCH", "/role/role-work", `{"status":"active"}`)
	w.exec(`UPDATE role SET deleted_at = now() WHERE id = 'role-work'`)
	check(t, "a role there is no longer", indicators(w.about(w.open(""), "grt-work")), "role_not_relevant")
	w.exec(`UPDATE role SET deleted_at = NULL`)
	w.exec(`UPDATE role_right SET can_read = false, can_update = false WHERE role_id = 'role-work'`)
	x = w.about(w.open(""), "grt-work")
	check(t, "a role without rights", []any{x["rightsSnapshot"], indicators(x)}, []any{"Tidak ada", "role_not_relevant"})
	// one that does not say where
	w.exec(`UPDATE role_grant SET region_id = NULL WHERE id = 'grt-check'`)
	check(t, "a grant for no place", w.about(w.open(""), "grt-check")["placeSnapshot"], "Tidak ada")
}

// What a period names narrows it: a role, or a place the grant covers.
func TestReviewNarrow(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	for more, want := range map[string]string{
		`,"role":{"id":"role-work"}`:                             "grt-check-works grt-other grt-work",
		`,"region":{"id":"reg-west"}`:                            "grt-admin grt-check grt-check-works grt-work",
		`,"region":{"id":"reg-east"}`:                            "grt-admin grt-other",
		`,"site":{"id":"site-b"}`:                                "grt-admin grt-check",
		`,"site":{"id":"site-a"},"role":{"id":"role-work"}`:      "grt-check-works grt-work",
		`,"region":{"id":"reg-east"},"site":{"id":"site-a"}`:     "", // there is no such place
		`,"region":{"id":"reg-east"},"role":{"id":"role-check"}`: "",
		`,"region":{"id":"reg-west"},"site":{"id":"site-a"}`:     "grt-admin grt-check grt-check-works grt-work",
		`,"region":null,"site":null,"role":{"id":"role-admin"}`:  "grt-admin",
	} {
		check(t, more, w.grants(w.open(more)), want)
	}
	// a role that reaches everything does, whatever the grant says
	w.exec(`UPDATE role_grant SET reaches = 'one_site', site_id = 'site-a' WHERE id = 'grt-admin'`)
	x := w.about(w.open(`,"region":{"id":"reg-east"}`), "grt-admin")
	check(t, "everywhere by the role", []any{x["placeSnapshot"], indicators(x)}, []any{"Semua lokasi", "all_data_scope"})
	// an indicator looks at everything somebody has, also when the period does not
	check(t, "with a grant the period leaves out", indicators(w.about(w.open(`,"role":{"id":"role-check"}`), "grt-check")), "executor_and_verifier")
}

// Whoever is asked has to be able to decide, and nobody decides about themselves.
func TestReviewReviewers(t *testing.T) {
	w := people(t)
	by := func(reviewer, second string) string {
		body := `{"name":"Q1","dueDate":"2030-01-01T00:00:00Z","reviewer":{"id":"` + reviewer + `"}`
		if second != "" {
			body += `,"secondReviewer":{"id":"` + second + `"}`
		}
		return body + "}"
	}
	for _, x := range []struct{ reviewer, second, want string }{
		{"per-check", "per-admin", "reviewer choice"},
		{"per-admin", "per-check", "secondReviewer choice"}, // may look, but not decide
		{"per-work", "per-check", "reviewer choice, secondReviewer choice"},
		{"nobody", "", "reviewer reference"},
	} {
		check(t, x.reviewer+", "+x.second, problems(w.want(422, "ana", "POST", "/accessReview", by(x.reviewer, x.second))), x.want)
	}
	w.decides("role-check")
	w.exec(`UPDATE person SET status = 'inactive' WHERE id = 'per-check'`)
	check(t, "somebody who is not active", problems(w.want(422, "ana", "POST", "/accessReview", by("per-admin", "per-check"))), "secondReviewer choice")
	w.exec(`UPDATE person SET status = 'active' WHERE id = 'per-check'`)

	// their own grant is named
	for second, want := range map[string]string{"": "secondReviewer required", "per-admin": "secondReviewer choice"} {
		e := w.refused(409, "own-access", "ana", "POST", "/accessReview", by("per-admin", second))
		check(t, "second: "+second, problems(e), want)
		if message, _ := e["message"].(string); !strings.Contains(message, "grt-admin (Administrator, Semua lokasi)") {
			t.Errorf("which grant: %s", message)
		}
	}
	check(t, "nothing is left of what was refused", w.count(`SELECT (SELECT count(*) FROM access_review) + (SELECT count(*) FROM access_review_item)`), 0)

	// nobody is needed when it is not about them, and each decides about the other
	w.make("ana", "/accessReview", strings.TrimSuffix(by("per-admin", ""), "}")+`,"role":{"id":"role-work"}}`)
	id := w.make("ana", "/accessReview", by("per-check", "per-admin"))
	check(t, "for ana", []any{at(w.about(id, "grt-check"), "reviewer.id"), at(w.about(id, "grt-check-works"), "reviewer.id")}, []any{"per-admin", "per-admin"})
	check(t, "for cika", at(w.about(id, "grt-admin"), "reviewer.id"), "per-check")
}

func TestReviewIndicators(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	says := func(what, grant, want string) {
		t.Helper()
		check(t, what, indicators(w.about(w.open(""), grant)), want)
	}
	zone, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		t.Fatal(err)
	}
	if left := time.Until(time.Now().In(zone).Truncate(time.Hour).Add(time.Hour)); time.Now().In(zone).Hour() == 23 && left < time.Minute {
		time.Sleep(left) // not across midnight
	}
	day := func(n int) string { return time.Now().In(zone).AddDate(0, 0, n).Format(time.DateOnly) }

	// where wawan works: on the days it says, the first and the last one too
	for _, x := range []struct {
		from, until any
		flagged     bool
	}{{day(0), nil, false}, {day(1), nil, true}, {day(-9), day(0), false}, {day(-9), day(-1), true}} {
		w.exec(`UPDATE placement SET start_date = ?, end_date = ? WHERE id = 'plc-work'`, x.from, x.until)
		item := w.about(w.open(""), "grt-work")
		want := map[bool]string{true: "no_active_assignment Tidak ada", false: " Gedung A"}[x.flagged]
		check(t, fmt.Sprint(x.from, " to ", x.until), indicators(item)+" "+item["workSnapshot"].(string), want)
	}
	w.exec(`UPDATE placement SET start_date = '2026-01-01', end_date = NULL WHERE id = 'plc-work'`)
	w.exec(`INSERT INTO placement (id, start_date, person_id, site_id) VALUES ('p2', '2026-01-01', 'per-work', 'site-c')`)
	check(t, "at two places", w.about(w.open(""), "grt-work")["workSnapshot"], "Gedung A\nGedung C")
	w.exec(`UPDATE placement SET deleted_at = now() WHERE id = 'plc-work'`)
	says("at another place", "grt-work", "no_active_assignment")
	w.exec(`UPDATE role_grant SET reaches = 'one_region', region_id = 'reg-east' WHERE id = 'grt-work'`)
	says("at one of those it covers", "grt-work", "")

	// everything: for more than one's own work, and not only one kind of record
	w.exec(`UPDATE role_grant SET reaches = 'everything' WHERE id IN ('grt-check', 'grt-work')`)
	says("everywhere, but one topic", "grt-check", "executor_and_verifier")
	says("everywhere, but one's own work", "grt-work", "")
	w.exec(`DELETE FROM role_grant_topic`)
	says("everywhere", "grt-check", "all_data_scope executor_and_verifier")

	// doing and checking: at the same place, in force, and of a role in use
	w.exec(`UPDATE role_grant SET reaches = 'one_region', region_id = 'reg-east' WHERE id = 'grt-check'`)
	says("in the east, and working in the west", "grt-check", "")
	w.exec(`UPDATE role_grant SET region_id = 'reg-west' WHERE id = 'grt-check'`)
	says("at one of the places", "grt-check", "executor_and_verifier")
	w.exec(`UPDATE role_grant SET end_date = now() WHERE id = 'grt-check-works'`)
	says("no longer", "grt-check", "")
	w.want(200, "ana", "PUT", "/role/role-check/matrix", `{"rows":[{"feature":"ftr-work","rights":{"update":true}}]}`)
	says("both by one role", "grt-check", "executor_and_verifier")
}

func TestReviewDecide(t *testing.T) {
	w := withSystem(t)
	w.decides("role-check")
	id := w.open("")
	own, work, other := w.about(id, "grt-admin")["id"].(string), w.about(id, "grt-work")["id"].(string), w.about(id, "grt-other")["id"].(string)
	const revoke = `{"decision":"needs_revoke","note":"Sudah pindah"}`
	path := func(item string) string { return "/accessReviewItem/" + item + "/decide" }

	w.refused(403, "own-access", "ana", "POST", path(own), revoke)
	w.refused(403, "not-yours", "cika", "POST", path(work), revoke)
	w.refused(403, "not-yours", "system", "POST", path(work), revoke)
	w.refused(403, "not-yours", "cika", "POST", "/accessReviewItem/"+work+"/followUp", `{"followUpStatus":"done"}`)
	w.want(403, "wawan", "POST", path(work), revoke)
	check(t, "what each can do", []any{w.can("ana", "/accessReviewItem/"+work), w.can("ana", "/accessReviewItem/"+own), w.can("cika", "/accessReviewItem/"+own), w.can("cika", "/accessReviewItem/"+work)},
		[]any{"decide followUp", "", "decide followUp", ""})

	// anything but "fine" says why
	for body, want := range map[string]string{
		`{"decision":"needs_change"}`: "note required", `{"decision":"needs_revoke","note":"  "}`: "note required", `{"note":"x"}`: "decision required",
		`{"decision":"not_reviewed","note":"x"}`: "decision option", `{"decision":"maybe","note":"x"}`: "decision option",
	} {
		check(t, body, problems(w.want(400, "ana", "POST", path(work), body)), want)
	}
	check(t, "nothing has been said", w.count(`SELECT count(*) FROM access_review_item WHERE decision <> 'not_reviewed' OR note IS NOT NULL OR decided_at IS NOT NULL OR follow_up_status IS NOT NULL`), 0)

	says := func(x map[string]any) []any {
		return []any{x["decision"], x["note"], x["decidedAt"] != nil, x["followUpStatus"], x["followUpNote"]}
	}
	check(t, "to be revoked", says(w.want(200, "ana", "POST", path(work), revoke)), []any{"needs_revoke", "Sudah pindah", true, "pending", nil})
	check(t, "in the log", w.logged(work), "decide Wawan Petugas, Petugas by per-admin\ndecision: not_reviewed → needs_revoke\nnote: <nil> → Sudah pindah\ndecidedAt: <nil> → "+w.want(200, "ana", "GET", "/accessReviewItem/"+work, "")["decidedAt"].(string)+"\nfollowUpStatus: <nil> → pending")
	check(t, "followed up", says(w.want(200, "ana", "POST", "/accessReviewItem/"+work+"/followUp", `{"followUpStatus":"done","followUpNote":"Dicabut"}`)), []any{"needs_revoke", "Sudah pindah", true, "done", "Dicabut"})
	check(t, "another decision", says(w.want(200, "ana", "POST", path(work), `{"decision":"needs_change","note":"Cukup Gedung B"}`)), []any{"needs_change", "Cukup Gedung B", true, "done", "Dicabut"})
	// a decision takes the note of the one before away, and what was to be done about it
	check(t, "fine after all", says(w.want(200, "ana", "POST", path(work), `{"decision":"appropriate"}`)), []any{"appropriate", nil, true, nil, nil})
	check(t, "fine, with a note", says(w.want(200, "ana", "POST", path(work), `{"decision":"appropriate","note":"Sudah ditanyakan"}`)), []any{"appropriate", "Sudah ditanyakan", true, nil, nil})
	check(t, "cika about ana", says(w.want(200, "cika", "POST", path(own), `{"decision":"appropriate"}`)), []any{"appropriate", nil, true, nil, nil})
	check(t, "access itself does not change", w.count(`SELECT count(*) FROM role_grant WHERE id = 'grt-work' AND end_date IS NULL AND deleted_at IS NULL`), 1)

	// the grant has become ana's own since
	w.exec(`UPDATE role_grant SET person_id = 'per-admin' WHERE id = 'grt-other'`)
	w.refused(403, "own-access", "ana", "POST", path(other), revoke)
	check(t, "nor does it offer that", w.can("ana", "/accessReviewItem/"+other), "")
}

func TestReviewClose(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	id := w.open("")
	path := "/accessReview/" + id
	for left := 5; left > 0; left-- {
		check(t, "offered while something is left", w.can("ana", path), "handOver")
		e := w.refused(409, "open-items", "ana", "POST", path+"/close", "")
		if message, _ := e["message"].(string); !strings.HasPrefix(message, fmt.Sprint(left)+" ") {
			t.Errorf("%d are left: %s", left, message)
		}
		x := w.items(id)[5-left]
		if rec := w.decide(map[string]string{"per-admin": "ana", "per-check": "cika"}[at(x, "reviewer.id").(string)], x["id"].(string), `{"decision":"needs_change","note":"x"}`); rec.Code != 200 {
			t.Fatalf("%d %s", rec.Code, rec.Body)
		}
	}
	check(t, "before", w.can("ana", path), "close handOver")
	r := w.want(200, "ana", "POST", path+"/close", "")
	check(t, "closed", []any{r["status"], r["closedAt"] != nil}, []any{"closed", true})
	w.refused(409, "status", "ana", "POST", path+"/close", "")

	// the decisions stay; what became of them is still written down (BR-023)
	item := "/accessReviewItem/" + w.about(id, "grt-work")["id"].(string)
	w.refused(409, "status", "ana", "POST", item+"/decide", `{"decision":"appropriate"}`)
	check(t, "what is left to do", w.can("ana", item), "followUp")
	check(t, "followed up", w.want(200, "ana", "POST", item+"/followUp", `{"followUpStatus":"done"}`)["followUpStatus"], "done")
	check(t, "unchanged", w.about(id, "grt-work")["decision"], "needs_change")
	// another review does not mind
	next := w.open("")
	w.want(200, "ana", "POST", "/accessReviewItem/"+w.about(next, "grt-work")["id"].(string)+"/decide", `{"decision":"appropriate"}`)
}

// Nobody makes, changes or deletes items by hand.
func TestReviewItemsAreOnlyDecided(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	item := w.items(w.open(""))[1]["id"].(string)
	for method, path := range map[string]string{"POST": "/accessReviewItem", "PATCH": "/accessReviewItem/" + item, "DELETE": "/accessReviewItem/" + item} {
		if rec := w.do("ana", method, path, `{"decision":"appropriate"}`); rec.Code != 404 && rec.Code != 405 {
			t.Errorf("%s %s: %d", method, path, rec.Code)
		}
	}
}

// waiting waits until somebody waits for a row, and reports whether that happened.
func (w *world) waiting() bool {
	for range 200 {
		if w.count(`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`) > 0 {
			return true
		}
		time.Sleep(10 * time.Millisecond)
	}
	return false
}

// A decision and closing the period never pass each other.
func TestReviewDecideWhileClosing(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	id := w.open(`,"role":{"id":"role-work"}`)
	for _, x := range w.items(id) {
		w.want(200, "ana", "POST", "/accessReviewItem/"+x["id"].(string)+"/decide", `{"decision":"appropriate"}`)
	}
	item := w.about(id, "grt-work")["id"].(string)

	// the period is just being closed: the decision waits, and comes too late
	closing := w.d.DB.Begin()
	if err := closing.Exec(`UPDATE access_review SET status = 'closed' WHERE id = ?`, id).Error; err != nil {
		t.Fatal(err)
	}
	late := make(chan *httptest.ResponseRecorder, 1)
	go func() { late <- w.decide("ana", item, `{"decision":"needs_revoke","note":"x"}`) }()
	waited := w.waiting()
	closing.Commit()
	rec := <-late
	check(t, "too late", []any{waited, rec.Code, at(object(rec), "problem")}, []any{true, 409, "status"})

	// somebody is just deciding: closing waits for them
	w.exec(`UPDATE access_review SET status = 'open' WHERE id = ?`, id)
	ctx := w.as("ana")
	deciding := w.d.DB.Begin()
	cur, err := accessreviewitem.Lock(ctx, deciding, item, "decide")
	if err == nil {
		err = review.Decide(ctx, deciding, cur, map[string]any{"decision": "needs_revoke", "note": "x"})
	}
	if err != nil {
		t.Fatal(err)
	}
	closed := make(chan int, 1)
	go func() { closed <- w.do("ana", "POST", "/accessReview/"+id+"/close", "").Code }()
	waited = w.waiting()
	deciding.Commit()
	check(t, "one after the other", []any{waited, <-closed}, []any{true, 200})
}

// However opening, deciding and closing meet: a closed review has no item that is
// undecided, and none that was decided afterwards.
func TestReviewAtOnce(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	closed := 0
	for round := range 8 {
		id := fmt.Sprint("rev-", round)
		body := strings.TrimSuffix(period(`,"role":{"id":"role-work"}`), "}") + `,"id":"` + id + `"}`
		atOnce(6, func(i int) *httptest.ResponseRecorder {
			if i < 2 {
				return w.do("ana", "POST", "/accessReview", body)
			}
			return w.do("ana", "POST", "/accessReview/"+id+"/close", "")
		})
		items := w.items(id)
		if len(items) != 3 {
			t.Fatalf("round %d: %d items", round, len(items))
		}
		answers := atOnce(18, func(i int) *httptest.ResponseRecorder {
			if i%3 == 2 {
				time.Sleep(time.Duration(i) * time.Millisecond)
				return w.do("ana", "POST", "/accessReview/"+id+"/close", "")
			}
			return w.decide("ana", items[i%3+i%2]["id"].(string), []string{`{"decision":"appropriate"}`, `{"decision":"needs_change","note":"x"}`}[i%2])
		})
		for i, rec := range answers {
			if rec.Code != 200 && rec.Code != 409 {
				t.Errorf("round %d, request %d: %d %s", round, i, rec.Code, rec.Body)
			}
			if i%3 == 2 && rec.Code == 200 {
				closed++
			}
		}
		if n := w.count(`SELECT count(*) FROM access_review r JOIN access_review_item i ON i.access_review_id = r.id WHERE r.status = 'closed' AND (i.decision = 'not_reviewed' OR i.decided_at > r.closed_at)`); n != 0 {
			t.Fatalf("round %d: %d items were undecided, or decided after closing", round, n)
		}
	}
	if closed == 0 {
		t.Error("no review was closed: this shows nothing")
	}
}

// Opening a review of many grants does not take long.
func TestReviewLarge(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	w.exec(`INSERT INTO site (id, name, region_id) SELECT 's' || n, 'Lokasi ' || n, CASE n % 2 WHEN 0 THEN 'reg-west' ELSE 'reg-east' END FROM generate_series(1, 300) n`)
	w.exec(`INSERT INTO person (id, name, login, status) SELECT 'p' || n, 'Orang ' || n, 'orang' || n, 'active' FROM generate_series(1, 2000) n`)
	w.exec(`INSERT INTO role_grant (id, reaches, start_date, person_id, role_id, site_id, region_id) SELECT 'g' || n || r, CASE r WHEN 'role-work' THEN 'one_site' ELSE 'one_region' END, '2026-01-01', 'p' || n, r, 's' || (n % 300 + 1), 'reg-west'
		FROM generate_series(1, 2000) n, unnest(ARRAY['role-work', 'role-check']) r`)
	w.exec(`INSERT INTO placement (id, start_date, person_id, site_id) SELECT 'w' || n, '2026-01-01', 'p' || n, 's' || (n % 300 + 1) FROM generate_series(1, 2000) n`)
	begin := time.Now()
	id := w.open("")
	took := time.Since(begin)
	t.Logf("4005 grants: %v", took)
	check(t, "items", w.count(`SELECT count(*) FROM access_review_item WHERE access_review_id = ?`, id), 4005)
	check(t, "both at one place", w.count(`SELECT count(*) FROM access_review_item_indicator WHERE code = 'executor_and_verifier'`), 2+2*1000)
	if took > 10*time.Second {
		t.Errorf("it took %v", took)
	}
}

// Whoever reviews can be somebody else from now on: what nobody has decided about goes to them.
func TestReviewHandOver(t *testing.T) {
	w := people(t)
	w.decides("role-check")
	id := w.open("")
	path := "/accessReview/" + id
	who := func() string {
		t.Helper()
		var out []string
		for _, x := range w.items(id) {
			out = append(out, strings.TrimPrefix(at(x, "roleGrant.id").(string), "grt-")+" "+strings.TrimPrefix(at(x, "reviewer.id").(string), "per-"))
		}
		return strings.Join(out, ", ")
	}
	to := func(reviewer, second, more string) string {
		return `{"reviewer":{"id":"` + reviewer + `"},"secondReviewer":{"id":"` + second + `"}` + more + `}`
	}
	const why = `,"reason":"Cuti panjang"`
	check(t, "at first", who(), "admin check, check admin, check-works admin, other admin, work admin")
	w.want(200, "ana", "POST", "/accessReviewItem/"+w.about(id, "grt-work")["id"].(string)+"/decide", `{"decision":"needs_revoke","note":"x"}`)

	check(t, "what can be done", w.can("ana", path), "handOver")
	w.want(403, "wawan", "POST", path+"/handOver", to("per-check", "per-admin", why))
	check(t, "says why", problems(w.want(400, "ana", "POST", path+"/handOver", to("per-check", "per-admin", ""))), "reason required")
	check(t, "to somebody who may not decide", problems(w.want(422, "ana", "POST", path+"/handOver", to("per-work", "per-admin", why))), "reviewer choice")
	check(t, "nobody about themselves", problems(w.refused(409, "own-access", "ana", "POST", path+"/handOver", to("per-check", "per-check", why))), "secondReviewer choice")
	check(t, "as it was", who(), "admin check, check admin, check-works admin, other admin, work admin")

	r := w.want(200, "ana", "POST", path+"/handOver", to("per-check", "per-admin", why))
	check(t, "who reviews now", []any{at(r, "reviewer.id"), at(r, "secondReviewer.id"), r["status"]}, []any{"per-check", "per-admin", "open"})
	check(t, "what was decided stays with who did", who(), "admin check, check admin, check-works admin, other check, work admin")
	check(t, "in the log", w.logged(w.about(id, "grt-other")["id"].(string)), "handOver Oki Petugas, Petugas by per-admin\nreviewer: Ana Admin → Cika Pemeriksa")
	check(t, "they decide", w.decide("cika", w.about(id, "grt-other")["id"].(string), `{"decision":"needs_change","note":"x"}`).Code, 200)
	check(t, "the other one no longer", at(object(w.decide("ana", w.about(id, "grt-other")["id"].(string), `{"decision":"appropriate"}`)), "problem"), "not-yours")

	// what became of a decision can be said by somebody else once its reviewer is gone
	follow := "/accessReviewItem/" + w.about(id, "grt-other")["id"].(string)
	w.refused(403, "not-yours", "ana", "POST", follow+"/followUp", `{"followUpStatus":"done"}`)
	check(t, "while she is there", w.can("ana", follow), "")
	w.want(200, "ana", "POST", "/person/per-check/deactivate", `{"statusReason":"Keluar"}`)
	check(t, "once she is gone", w.can("ana", follow), "followUp")
	w.refused(403, "not-yours", "ana", "POST", follow+"/decide", `{"decision":"appropriate"}`)
	check(t, "followed up", w.want(200, "ana", "POST", follow+"/followUp", `{"followUpStatus":"done"}`)["followUpStatus"], "done")
	own := "/accessReviewItem/" + w.about(id, "grt-admin")["id"].(string)
	w.refused(403, "own-access", "ana", "POST", own+"/followUp", `{"followUpStatus":"done"}`)

	// somebody new takes the rest, and it can be closed
	w.grant("per-other", "role-check", `"one_region","region":{"id":"reg-east"}`)
	w.want(200, "ana", "POST", path+"/handOver", to("per-admin", "per-other", why))
	check(t, "to somebody new", who(), "admin other, check admin, check-works admin, other check, work admin")
	for grant, login := range map[string]string{"grt-admin": "oki", "grt-check": "ana", "grt-check-works": "ana"} {
		check(t, login+" decides", w.decide(login, w.about(id, grant)["id"].(string), `{"decision":"appropriate"}`).Code, 200)
	}
	w.want(200, "ana", "POST", path+"/close", "")
	w.refused(409, "status", "ana", "POST", path+"/handOver", to("per-admin", "per-other", why))
	check(t, "closed", w.can("ana", path), "")
}
