//go:build integration

package app

import (
	"context"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"example.com/tmf/inspection/internal/insp/leftover"
)

// No work is left with somebody who can no longer do it, or planned where nobody could check it.

// has says whose an inspection is and its status: "per-work Not Started", "nobody In Progress".
func (w *world) has(inspection string) string {
	w.t.Helper()
	m := w.want(200, "ana", "GET", inspection, "")
	who, _ := at(m, "inspector.id").(string)
	return cmpOr(who, "nobody") + " " + m["status"].(string)
}

// asks gives wawan another inspection at site a and returns its address.
func (w *world) asks() string {
	w.t.Helper()
	return "/inspection/" + w.make("ana", "/inspection", inspect("site-a", "per-work"))
}

// everything is what wawan has when somebody finds out that he cannot do it any more: work he has
// not begun, has begun, has to repeat, has sent, and has done.
func (w *world) everything() (undone, others []string) {
	w.t.Helper()
	begun, again, sent, done := w.asks(), w.asks(), w.asks(), w.asks()
	w.want(200, "wawan", "POST", begun+"/start", "")
	w.want(200, "wawan", "PUT", begun+"/fill", `{"answers":{"jumlah":"3"}}`)
	for _, x := range []string{again, sent, done} {
		w.want(200, "wawan", "POST", x+"/start", "")
		w.complete("wawan", x)
		w.want(200, "wawan", "POST", x+"/submit", "{}")
	}
	w.want(200, "cika", "POST", again+"/revise", `{"note":"Ulangi"}`)
	w.want(200, "cika", "POST", done+"/approve", "{}")
	return []string{ins, begun, again}, []string{sent, done}
}

func (w *world) all(list []string) string {
	w.t.Helper()
	var out []string
	for _, x := range list {
		out = append(out, w.has(x))
	}
	return strings.Join(out, ", ")
}

func TestLeftoverDeactivated(t *testing.T) {
	w := people(t)
	undone, others := w.everything()
	w.want(200, "ana", "POST", "/person/per-work/deactivate", `{"statusReason":"Keluar"}`)
	check(t, "what he had to do", w.all(undone), "nobody Not Started, nobody In Progress, nobody Changes Needed")
	check(t, "what he has done", w.all(others), "per-work Pending Review, per-work Completed")

	// by whom and why, in the history and in the log
	const why = "Petugasnya tidak bisa mengerjakannya lagi."
	check(t, "in the history", w.count(`SELECT count(*) FROM inspection_history WHERE inspector_id IS NULL AND from_status = to_status AND actor_id = 'per-admin' AND reason = ?`, why), 3)
	check(t, "in the log", w.logged("ins-1"), "release CONTOH-1 by per-admin\ninspector: Wawan Petugas → <nil>")
	check(t, "why", w.count(`SELECT count(*) FROM audit_entry WHERE action = 'release' AND reason = ?`, why), 3)

	// whoever gives out the work finds it, and somebody else goes on with it
	w.sees("cika", `/inspection?sort=name&filter=$[?(@.inspector.id==null%20%26%26%20@.status=='In%20Progress')]`, strings.TrimPrefix(undone[1], "/inspection/"))
	check(t, "what can be done with it", w.can("cika", undone[1]), "update assign cancel")
	w.grant("per-other", "role-work", `"one_site","site":{"id":"site-a"}`)
	w.want(200, "cika", "POST", undone[1]+"/assign", `{"inspector":{"id":"per-other"},"reason":"Pengganti"}`)
	check(t, "with the answers there are", at(w.want(200, "oki", "GET", undone[1]+"/fill", ""), "answers.jumlah"), "3")

	// it does not come back with him
	w.want(200, "ana", "POST", "/person/per-work/activate", "")
	check(t, "active again", w.all(undone), "nobody Not Started, per-other In Progress, nobody Changes Needed")
	w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-work"}}`)
}

// Either all of it happens, or nothing.
func TestLeftoverTogether(t *testing.T) {
	w := people(t)
	w.exec(`ALTER TABLE inspection_history ADD CONSTRAINT nothing CHECK (reason IS NULL)`)
	w.want(400, "ana", "POST", "/person/per-work/deactivate", `{"statusReason":"Keluar"}`)
	check(t, "still there, with his work", []any{at(w.want(200, "ana", "GET", "/person/per-work", ""), "status"), w.has(ins)}, []any{"active", "per-work Not Started"})
	w.exec(`ALTER TABLE inspection_history DROP CONSTRAINT nothing`)

	w.failsOnce("inspection_history")
	w.want(200, "ana", "POST", "/person/per-work/deactivate", `{"statusReason":"Keluar"}`)
	w.failed()
	check(t, "once, although it was done twice", []any{w.has(ins), w.count(`SELECT count(*) FROM inspection_history WHERE inspection_id = 'ins-1'`)}, []any{"nobody Not Started", 1})
	check(t, "others keep theirs", w.has("/inspection/ins-3"), "per-other Not Started")
}

// A grant that ends, goes somewhere else, or is only for something else from now on.
func TestLeftoverGrant(t *testing.T) {
	const grant = "/roleGrant/grt-work"
	yesterday, tomorrow := time.Now().Add(-24*time.Hour).UTC().Format(time.RFC3339), time.Now().Add(24*time.Hour).UTC().Format(time.RFC3339)
	for _, x := range []struct{ what, method, path, body, want string }{
		{"it has ended", "PATCH", grant, `{"endDate":"` + yesterday + `"}`, "nobody"},
		{"it ends later", "PATCH", grant, `{"endDate":"` + tomorrow + `"}`, "per-work"},
		{"it has not begun", "PATCH", grant, `{"startDate":"` + tomorrow + `"}`, "nobody"},
		{"another place", "PATCH", grant, `{"site":{"id":"site-b"}}`, "nobody"},
		{"the region around it", "PATCH", grant, `{"reaches":"one_region","region":{"id":"reg-west"}}`, "per-work"},
		{"another person", "PATCH", grant, `{"person":{"id":"per-other"}}`, "nobody"},
		{"another role", "PATCH", grant, `{"role":{"id":"role-check"}}`, "nobody"},
		{"another reason", "PATCH", grant, `{"reason":"Tetap"}`, "per-work"},
		{"only for cleaning", "POST", "/roleGrantTopic", `{"roleGrant":{"id":"grt-work"},"topic":{"id":"top-clean"}}`, "nobody"},
		{"only for safety", "POST", "/roleGrantTopic", `{"roleGrant":{"id":"grt-work"},"topic":{"id":"top-safety"}}`, "per-work"},
	} {
		w := people(t)
		w.want(map[string]int{"PATCH": 200, "POST": 201}[x.method], "ana", x.method, x.path, x.body)
		check(t, x.what, w.has(ins), x.want+" Not Started")
	}

	w := people(t)
	w.grant("per-work", "role-work", `"one_region","region":{"id":"reg-west"}`)
	w.want(200, "ana", "PATCH", grant, `{"endDate":"`+yesterday+`"}`)
	check(t, "another grant reaches it", w.has(ins), "per-work Not Started")

	// a limit that moves to another grant leaves the one it was on, and narrows the other
	w = people(t)
	limit := w.make("ana", "/roleGrantTopic", `{"roleGrant":{"id":"grt-other"},"topic":{"id":"top-clean"}}`)
	check(t, "oki, in the east", w.has("/inspection/ins-3"), "nobody Not Started")
	w.want(200, "ana", "POST", "/roleGrantTopic/"+limit+"/move", `{"roleGrant":{"id":"grt-work"}}`)
	check(t, "wawan", w.has(ins), "nobody Not Started")
	w = people(t)
	w.exec(`DELETE FROM placement`) // oki no longer works in the east: that is for TestLeftoverMoved
	limit = w.make("ana", "/roleGrantTopic", `{"roleGrant":{"id":"grt-work"},"topic":{"id":"top-safety"}}`)
	w.want(201, "ana", "POST", "/roleGrantTopic/"+limit+"/repeat", `{"roleGrant":{"id":"grt-other"}}`)
	check(t, "oki has what he can do", w.has("/inspection/ins-3"), "per-other Not Started")
}

// Somebody works somewhere else now, although their grant still says that they may do it here.
func TestLeftoverMoved(t *testing.T) {
	zone, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		t.Fatal(err)
	}
	day := func(n int) string { return time.Now().In(zone).AddDate(0, 0, n).Format(time.DateOnly) }
	const place = "/placement/plc-work"
	for _, x := range []struct{ what, method, path, body, want string }{
		{"until yesterday", "PATCH", place, `{"endDate":"` + day(-1) + `"}`, "nobody"},
		{"until today", "PATCH", place, `{"endDate":"` + day(0) + `"}`, "per-work"},
		{"not yet", "PATCH", place, `{"startDate":"` + day(1) + `"}`, "per-work"},
		{"moved", "POST", place + "/move", `{"site":{"id":"site-b"}}`, "nobody"},
		{"somebody else moved", "POST", place + "/move", `{"person":{"id":"per-other"}}`, "nobody"},
	} {
		w := people(t)
		w.want(200, "ana", x.method, x.path, x.body)
		check(t, x.what, w.has(ins), x.want+" Not Started")
	}

	w := people(t)
	w.make("ana", "/placement", `{"startDate":"2026-01-01","person":{"id":"per-work"},"site":{"id":"site-a"}}`)
	w.want(200, "ana", "PATCH", place, `{"endDate":"`+day(-1)+`"}`)
	check(t, "still there by another one", w.has(ins), "per-work Not Started")

	// nobody gives them work there again, until they work there again
	w = people(t)
	w.want(200, "ana", "PATCH", place, `{"endDate":"`+day(-1)+`"}`)
	check(t, "asked again", problems(w.want(422, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-work"}}`)), "inspector able")
	w.make("ana", "/placement", `{"startDate":"`+day(0)+`","person":{"id":"per-work"},"site":{"id":"site-a"}}`)
	w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-work"}}`)
	// somebody of whom nothing is said about where they work can do what their grant says
	w.checked()
	w.exec(`DELETE FROM placement`)
	w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-check"}}`)
}

// However giving out work and taking the right to do it away meet, nobody has work they cannot do.
func TestLeftoverAtOnce(t *testing.T) {
	w := people(t)
	w.exec(`INSERT INTO role_grant (id, reaches, start_date, person_id, role_id, site_id) VALUES ('second', 'one_site', '2026-01-01', 'per-other', 'role-work', 'site-a')`)
	took := 0
	for round := range 12 {
		w.exec(`UPDATE person SET status = 'active'`)
		w.exec(`UPDATE role_grant SET end_date = NULL WHERE id = 'second'`)
		end := func() *httptest.ResponseRecorder {
			if round%2 == 0 {
				return w.do("ana", "POST", "/person/per-other/deactivate", `{"statusReason":"x"}`)
			}
			return w.do("ana", "PATCH", "/roleGrant/second", `{"endDate":"2026-02-01T00:00:00Z"}`)
		}
		answers := atOnce(8, func(i int) *httptest.ResponseRecorder {
			switch {
			case i == 0:
				time.Sleep(time.Duration(round) * time.Millisecond)
				return end()
			case i%2 == 0:
				return w.do("ana", "POST", "/inspection", inspect("site-a", "per-other"))
			}
			return w.do("ana", "POST", ins+"/assign", `{"inspector":{"id":"per-other"},"reason":"`+fmt.Sprint(i)+`"}`)
		})
		for i, rec := range answers {
			if want := map[bool]string{true: "200", false: "200 201 422"}[i == 0]; !strings.Contains(want, fmt.Sprint(rec.Code)) {
				t.Errorf("round %d, request %d: %d %s", round, i, rec.Code, rec.Body)
			}
			if i > 0 && rec.Code < 300 {
				took++
			}
		}
		if n := w.count(`SELECT count(*) FROM inspection WHERE inspector_id = 'per-other' AND site_id = 'site-a'`); n != 0 {
			t.Fatalf("round %d: %d are left with somebody who cannot do them", round, n)
		}
	}
	if took == 0 {
		t.Error("nobody was ever asked: this shows nothing")
	}
}

// tidy is what the service does by itself every few minutes.
func (w *world) tidy() {
	w.t.Helper()
	if err := leftover.Tidy(context.Background(), w.d.DB, w.d.Logger); err != nil {
		w.t.Fatal(err)
	}
}

// Work that was never sent is closed when its time is over, by nobody.
func TestLeftoverExpired(t *testing.T) {
	w := people(t)
	undone, others := w.everything()
	begun, again := undone[1], undone[2]
	repaired, later, open := w.asks(), w.asks(), w.asks()
	w.want(200, "wawan", "POST", repaired+"/start", "")
	w.complete("wawan", repaired)
	w.want(200, "wawan", "POST", repaired+"/submit", "{}")
	w.want(200, "cika", "POST", repaired+"/revise", `{"note":"Ulangi"}`)
	w.want(200, "wawan", "POST", repaired+"/start", "")
	w.exec(`UPDATE inspection SET closes_at = now() - interval '1 minute'`)
	w.exec(`UPDATE inspection SET closes_at = now() + interval '1 hour' WHERE id = ?`, strings.TrimPrefix(later, "/inspection/"))
	w.exec(`UPDATE inspection SET closes_at = NULL WHERE id = ?`, strings.TrimPrefix(open, "/inspection/"))

	const why = "Batas akhirnya lewat dan belum dikirim."
	for range 2 { // the second time there is nothing left to do
		w.tidy()
		check(t, "never sent", w.all([]string{ins, "/inspection/ins-2", begun}), "per-work Expired, nobody Expired, per-work Expired")
		check(t, "sent once, and being corrected", w.all([]string{again, repaired}), "per-work Changes Needed, per-work In Progress")
		check(t, "sent", w.all(others), "per-work Pending Review, per-work Completed")
		check(t, "with time left, or without an end", w.all([]string{later, open}), "per-work Not Started, per-work Not Started")
		check(t, "in the history, by nobody", w.count(`SELECT count(*) FROM inspection_history WHERE to_status = 'Expired' AND actor_id IS NULL AND reason = ?`, why), 4)
	}
	check(t, "in the log", w.logged("ins-1"), "expire CONTOH-1 by <nil>\nstatus: Not Started → Expired")

	// that is the end of it, and what there was can still be read
	w.refused(409, "status", "wawan", "POST", ins+"/start", "")
	w.refused(409, "status", "wawan", "PUT", begun+"/fill", `{"answers":{"jumlah":"4"}}`)
	w.refused(409, "status", "cika", "POST", ins+"/assign", `{"inspector":{"id":"per-work"}}`)
	w.refused(409, "status", "cika", "POST", ins+"/cancel", `{"cancelReason":"x"}`)
	w.refused(409, "status", "ana", "PATCH", ins, `{"closesAt":"2031-01-01T00:00:00Z"}`)
	check(t, "nothing is offered", w.can("cika", ins)+w.can("wawan", ins), "")
	doc := w.want(200, "wawan", "GET", begun+"/fill", "")
	check(t, "his answers", []any{at(doc, "answers.jumlah"), doc["why"]}, []any{"3", "status"})
}

// What no request brings about: a grant or a placement comes to its end, a role changes.
func TestLeftoverTime(t *testing.T) {
	const right = `{"rows":[{"feature":"ftr-work","rights":{"update":%v}}]}`
	for _, x := range []struct {
		what string
		do   func(w *world)
	}{
		{"a grant", func(w *world) { w.exec(`UPDATE role_grant SET end_date = now() WHERE id = 'grt-work'`) }},
		{"a placement", func(w *world) { w.exec(`UPDATE placement SET end_date = '2026-01-31' WHERE id = 'plc-work'`) }},
		{"a role that is not in use", func(w *world) { w.want(200, "ana", "PATCH", "/role/role-work", `{"status":"inactive"}`) }},
		{"a right that is gone", func(w *world) { w.want(200, "ana", "PUT", "/role/role-work/matrix", fmt.Sprintf(right, false)) }},
		{"a place in another region", func(w *world) {
			w.exec(`UPDATE role_grant SET reaches = 'one_region', region_id = 'reg-west' WHERE id = 'grt-work'`)
			w.want(200, "ana", "PATCH", "/site/site-a", `{"region":{"id":"reg-east"}}`)
		}},
	} {
		w := people(t)
		x.do(w)
		check(t, x.what+", at first", w.has(ins), "per-work Not Started")
		w.tidy()
		check(t, x.what, w.has(ins), "nobody Not Started")
		check(t, x.what+": by nobody", w.count(`SELECT count(*) FROM inspection_history WHERE inspection_id = 'ins-1' AND actor_id IS NULL AND inspector_id IS NULL`), 1)
	}

	// a right that was taken by mistake and is given back in time costs nobody their work
	w := people(t)
	w.want(200, "ana", "PUT", "/role/role-work/matrix", fmt.Sprintf(right, false))
	w.want(200, "ana", "PUT", "/role/role-work/matrix", fmt.Sprintf(right, true))
	w.tidy()
	check(t, "given back", w.has(ins), "per-work Not Started")
}

// One record that cannot be written keeps nobody else's from being closed; and the service goes
// on looking until it is stopped.
func TestLeftoverRun(t *testing.T) {
	w := people(t)
	w.exec(`UPDATE inspection SET closes_at = now() - interval '1 minute'`)
	w.exec(`ALTER TABLE inspection_history ADD CONSTRAINT nothing CHECK (inspection_id <> 'ins-1')`)
	w.tidy()
	check(t, "the others", w.all([]string{ins, "/inspection/ins-2", "/inspection/ins-3"}), "per-work Not Started, nobody Expired, per-other Expired")
	w.exec(`ALTER TABLE inspection_history DROP CONSTRAINT nothing`)

	if err := leftover.Run(context.Background(), w.d.DB, 0, w.d.Logger); err != nil || w.has(ins) != "per-work Not Started" {
		t.Errorf("0 = never: %v %s", err, w.has(ins))
	}
	ctx, stop := context.WithCancel(context.Background())
	ended := make(chan error, 1)
	go func() { ended <- leftover.Run(ctx, w.d.DB, 10*time.Millisecond, w.d.Logger) }()
	for range 200 {
		if w.has(ins) == "per-work Expired" {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	check(t, "sooner or later", w.has(ins), "per-work Expired")
	stop()
	select {
	case err := <-ended:
		check(t, "stopped", err, nil)
	case <-time.After(5 * time.Second):
		t.Error("it does not stop")
	}
}

// Sending at the last moment, and several services that look at the same time: it is sent or it
// is closed, and once.
func TestLeftoverLastMoment(t *testing.T) {
	w := people(t)
	sent, closed := 0, 0
	for round := range 10 {
		x := w.asks()
		id := strings.TrimPrefix(x, "/inspection/")
		w.want(200, "wawan", "POST", x+"/start", "")
		w.complete("wawan", x)
		w.exec(`UPDATE inspection SET closes_at = clock_timestamp() + ? * interval '3 milliseconds' WHERE id = ?`, round, id)
		answers := atOnce(6, func(i int) *httptest.ResponseRecorder {
			if i == 0 {
				return w.do("wawan", "POST", x+"/submit", "{}")
			}
			time.Sleep(time.Duration(i*5) * time.Millisecond)
			if err := leftover.Tidy(context.Background(), w.d.DB, w.d.Logger); err != nil {
				t.Error(err)
			}
			return nil
		})
		time.Sleep(30 * time.Millisecond)
		w.tidy()
		switch answers[0].Code {
		case 200:
			sent++
			check(t, "sent", w.has(x), "per-work Pending Review")
		case 409:
			closed++
			check(t, "closed", w.has(x), "per-work Expired")
		default:
			t.Errorf("round %d: %d %s", round, answers[0].Code, answers[0].Body)
		}
		check(t, "once", w.count(`SELECT count(*) FROM inspection_history WHERE inspection_id = ? AND to_status IN ('Expired', 'Pending Review')`, id), 1)
	}
	t.Logf("%d sent, %d closed", sent, closed)
}

// Work that has to be checked is only planned where somebody else can do that.
func TestLeftoverCheckers(t *testing.T) {
	w := people(t)
	refused := func(what, want, login, method, path, body string) {
		t.Helper()
		check(t, what, problems(w.want(422, login, method, path, body)), want)
	}
	// cika is the only one: in the west, about safety
	refused("in the east", "site checker", "ana", "POST", "/inspection", inspect("site-c", ""))
	refused("moved there", "site checker", "ana", "PATCH", "/inspection/ins-2", `{"site":{"id":"site-c"}}`)
	refused("asked herself", "inspector checker", "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-check"}}`)
	refused("asked herself from the start", "site checker", "ana", "POST", "/inspection", inspect("site-a", "per-check"))
	check(t, "nothing is left of that", w.count(`SELECT count(*) FROM inspection`), 3)
	w.want(200, "ana", "PATCH", "/inspection/ins-3", `{"dueAt":"2031-01-01T00:00:00Z"}`) // it was there before
	w.want(200, "ana", "POST", "/inspection/ins-3/cancel", `{"cancelReason":"x"}`)
	east := strings.Replace(inspect("site-c", ""), "ver-door-1", w.cleaning(), 1)
	w.make("ana", "/inspection", east) // nobody has to check that one

	// a plan for more of it, and one that has come to its end
	plan := func(site, more string) string {
		return `{"sheet":{"id":"sht-door"},"site":{"id":"` + site + `"}` + more + `}`
	}
	refused("a plan", "site checker", "ana", "POST", "/inspectionPlan", plan("site-c", ""))
	w.make("ana", "/inspectionPlan", plan("site-c", `,"endDate":"2026-01-01"`))
	west := "/inspectionPlan/" + w.make("ana", "/inspectionPlan", plan("site-a", ""))
	refused("a plan that moves", "site checker", "ana", "PATCH", west, `{"site":{"id":"site-c"}}`)

	// who counts: somebody active, with a grant in force that reaches it
	for _, x := range []struct{ what, away, back string }{
		{"not active", `UPDATE person SET status = 'inactive' WHERE id = 'per-check'`, `UPDATE person SET status = 'active'`},
		{"a grant that has ended", `UPDATE role_grant SET end_date = '2026-02-01' WHERE id = 'grt-check'`, `UPDATE role_grant SET end_date = NULL WHERE id = 'grt-check'`},
		{"a role that is not in use", `UPDATE role SET status = 'inactive' WHERE id = 'role-check'`, `UPDATE role SET status = 'active'`},
		{"about something else", `UPDATE role_grant_topic SET topic_id = 'top-clean'`, `UPDATE role_grant_topic SET topic_id = 'top-safety'`},
		{"without the right", `UPDATE role_right SET can_approve = false`, `UPDATE role_right SET can_approve = true WHERE feature_id = 'ftr-check'`},
		{"only one's own", `UPDATE role SET reach = 'own' WHERE id = 'role-check'`, `UPDATE role SET reach = 'scoped' WHERE id = 'role-check'`},
	} {
		w.exec(x.away)
		refused(x.what, "site checker", "ana", "POST", "/inspection", inspect("site-a", ""))
		w.want(200, "ana", "PATCH", west, `{"endDate":"2030-01-01"}`) // what is planned can still be ended
		w.exec(x.back)
		w.make("ana", "/inspection", inspect("site-a", ""))
	}

	// a form that has to be checked from now on, where it is planned already
	next := w.draft()
	w.exec(`UPDATE site SET region_id = 'reg-east' WHERE id = 'site-a'`)
	e := w.refused(409, "no-checker", "ana", "POST", next+"/publish", `{"changeNote":"x"}`)
	check(t, "where", strings.HasSuffix(e["message"].(string), "at Gedung A"), true)
	check(t, "still a draft", at(w.want(200, "ana", "GET", next, ""), "status"), "Draft")
	w.want(200, "ana", "PATCH", next, `{"reviewMode":"none"}`)
	w.want(200, "ana", "POST", next+"/publish", `{"changeNote":"x"}`)

	// with somebody for everything there is no such place
	w.exec(`UPDATE role SET reach = 'all' WHERE id = 'role-check'`)
	w.make("ana", "/inspectionPlan", plan("site-c", ""))
}
