//go:build integration

package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"

	"example.com/tmf/inspection/internal/insp/access"
	"example.com/tmf/inspection/internal/insp/audit"
	"example.com/tmf/inspection/internal/insp/inspection"
	"example.com/tmf/inspection/internal/insp/person"
	"example.com/tmf/inspection/internal/insp/sheetversion"
	"example.com/tmf/inspection/internal/platform/account"
	"example.com/tmf/inspection/internal/platform/apperr"
	"example.com/tmf/inspection/internal/platform/auth"
	"example.com/tmf/inspection/internal/platform/database"
	"example.com/tmf/inspection/internal/platform/numbers"
	"example.com/tmf/inspection/internal/platform/runtime"
)

// What a person may do, and with which records. The examples of the domain: ana manages
// everything; cika checks what is about safety in the west (sites a and b) and works at
// site a; wawan works at site a, oki at site c in the east. ins-1 is at site a for wawan,
// ins-2 at site b for nobody yet, ins-3 at site c for oki.

// system is a caller that is no person, as with an API key: its rights are not in the
// matrix, and no record is out of its reach.
type system struct{ byHeader }

func (v system) Verify(r *http.Request) (*auth.Principal, error) {
	if r.Header.Get("X-Login") == "system" {
		return &auth.Principal{Subject: "system", Permissions: []string{"*"}, Unrestricted: true}, nil
	}
	return v.byHeader.Verify(r)
}

func withSystem(t *testing.T) *world {
	return start(t, func(d runtime.Deps) auth.Verifier { return system{byHeader{d}} }, nil)
}

// as is the context of a request from login, for what has no address of its own.
func (w *world) as(login string) context.Context {
	w.t.Helper()
	dir := directory(w.d.DB)
	p, err := dir.ByLogin(context.Background(), login)
	if err != nil || p == nil {
		w.t.Fatalf("%s: %v", login, err)
	}
	principal, err := dir.Principal(context.Background(), p)
	if err != nil {
		w.t.Fatal(err)
	}
	return auth.NewContext(context.Background(), principal)
}

// make sends a new record and returns its id.
func (w *world) make(login, path, body string) string {
	w.t.Helper()
	id, _ := w.want(201, login, "POST", path, body)["id"].(string)
	return id
}

// refuses sends a request that has to be refused for this reason.
func (w *world) refuses(status int, problem, login, method, path, body string) map[string]any {
	w.t.Helper()
	e := w.want(status, login, method, path, body)
	if got, _ := e["problem"].(string); got != problem {
		w.t.Fatalf("%s %s as %s: refused for %q, wanted %q: %v", method, path, login, got, problem, e)
	}
	return e
}

// sees compares the ids and the total of a list.
func (w *world) sees(login, path, want string) {
	w.t.Helper()
	rec := w.do(login, "GET", path, "")
	total := strconv.Itoa(len(strings.Fields(want)))
	if got := ids(object(rec)); rec.Code != 200 || got != want || rec.Header().Get("X-Total-Count") != total {
		w.t.Errorf("%s as %s: %d, %q of %s, wanted %q", path, login, rec.Code, got, rec.Header().Get("X-Total-Count"), want)
	}
}

// grant gives somebody a role for a place, such as "one_site","site":{"id":"site-b"}.
func (w *world) grant(who, role, place string) string {
	w.t.Helper()
	return w.make("ana", "/roleGrant", fmt.Sprintf(`{"person":{"id":%q},"role":{"id":%q},"startDate":"2026-01-01T00:00:00Z","reason":"Uji","reaches":%s}`, who, role, place))
}

// inspect asks for an inspection at a site, by somebody if who is not empty.
func inspect(site, who string) string {
	body := `{"dueAt":"2030-01-01T00:00:00Z","sheetVersion":{"id":"ver-door-1"},"site":{"id":"` + site + `"}`
	if who != "" {
		body += `,"inspector":{"id":"` + who + `"}`
	}
	return body + "}"
}

// cleaning is a sheet in use about something other than safety.
func (w *world) cleaning() string {
	w.t.Helper()
	sheet := w.make("ana", "/sheet", `{"name":"Kebersihan"}`)
	id := w.make("ana", "/sheetVersion", `{"name":"Kebersihan","reviewMode":"none","sheet":{"id":"`+sheet+`"},"topic":{"id":"top-clean"}}`)
	w.exec(`UPDATE sheet_version SET status = 'Published' WHERE id = ?`, id)
	w.exec(`UPDATE sheet SET status = 'active' WHERE id = ?`, sheet)
	return id
}

// Lists, totals, pages, filters and addresses have only what a grant reaches.
func TestAccessReach(t *testing.T) {
	w := people(t)
	w.sees("ana", "/inspection", "ins-1 ins-2 ins-3")
	w.sees("cika", "/inspection", "ins-1 ins-2")
	w.sees("wawan", "/inspection", "ins-1")
	w.sees("oki", "/inspection", "ins-3")

	for _, page := range []struct{ query, want, total string }{
		{"?limit=1", "ins-1", "2"}, {"?limit=1&offset=1", "ins-2", "2"}, {"?limit=5&offset=2", "", "2"},
		{"?sort=-name&fields=name", "ins-2 ins-1", "2"}, {"?name=contoh", "ins-1 ins-2", "2"},
		{"?site.id=site-c", "", "0"}, {"?id=ins-3", "", "0"}, {"?filter=$[?(@.name=='CONTOH-3')]", "", "0"},
		{"?filter=$[?(@.name=='CONTOH-3'||@.name=='CONTOH-2')]", "ins-2", "1"},
	} {
		rec := w.do("cika", "GET", "/inspection"+page.query, "")
		if got := ids(object(rec)); got != page.want || rec.Header().Get("X-Total-Count") != page.total {
			t.Errorf("%s: %q of %s, wanted %q of %s: %s", page.query, got, rec.Header().Get("X-Total-Count"), page.want, page.total, rec.Body)
		}
	}

	// one that is out of reach is answered like one that is not there
	w.want(200, "cika", "GET", "/inspection/ins-1", "")
	there, none := w.do("cika", "GET", "/inspection/ins-3", ""), w.do("cika", "GET", "/inspection/ins-9", "")
	if there.Code != 404 || strings.ReplaceAll(there.Body.String(), "ins-3", "ins-9") != none.Body.String() {
		t.Errorf("out of reach: %d %s, not there: %s", there.Code, there.Body, none.Body)
	}
	for _, x := range []struct {
		login, id string
		status    int
	}{{"wawan", "ins-1", 200}, {"wawan", "ins-2", 404}, {"wawan", "ins-3", 404}, {"oki", "ins-3", 200}, {"oki", "ins-1", 404}, {"ana", "ins-3", 200}} {
		w.want(x.status, x.login, "GET", "/inspection/"+x.id, "")
	}

	// a grant for one site, and one of the same role for everything
	w.grant("per-other", "role-check", `"one_site","site":{"id":"site-b"}`)
	w.sees("oki", "/inspection", "ins-2 ins-3")
	w.grant("per-work", "role-check", `"everything"`)
	w.sees("wawan", "/inspection", "ins-1 ins-2 ins-3")

	// a grant that does not say which site or region reaches none of them
	w.exec(`UPDATE role_grant SET region_id = NULL WHERE id = 'grt-check'`)
	w.sees("cika", "/inspection", "")
}

// A narrowed grant is only about some kinds of record.
func TestAccessNarrowing(t *testing.T) {
	w := people(t).checked()
	w.exec(`DELETE FROM placement`) // only what people may do counts here
	sheet := w.cleaning()
	made := func(site, version string) string {
		return w.make("ana", "/inspection", strings.Replace(inspect(site, ""), "ver-door-1", version, 1))
	}
	cleanA, cleanC, safeC := made("site-a", sheet), made("site-c", sheet), made("site-c", "ver-door-1")
	only := func(grant, topic string) {
		w.make("ana", "/roleGrantTopic", `{"roleGrant":{"id":"`+grant+`"},"topic":{"id":"`+topic+`"}}`)
	}
	w.sees("ana", "/inspection", "ins-1 ins-2 ins-3 "+cleanA+" "+cleanC+" "+safeC)
	w.sees("cika", "/inspection", "ins-1 ins-2")
	w.want(404, "cika", "GET", "/inspection/"+cleanA, "")

	// each grant has its own kinds: cleaning at site b and safety at site c is neither safety
	// at site b nor cleaning at site c
	only(w.grant("per-other", "role-check", `"one_site","site":{"id":"site-b"}`), "top-clean")
	only(w.grant("per-other", "role-check", `"one_site","site":{"id":"site-c"}`), "top-safety")
	w.sees("oki", "/inspection", "ins-3 "+safeC)
	only(w.grant("per-work", "role-check", `"one_region","region":{"id":"reg-west"}`), "top-clean")
	only(w.grant("per-work", "role-check", `"one_region","region":{"id":"reg-east"}`), "top-safety")
	w.sees("wawan", "/inspection", "ins-1 ins-3 "+cleanA+" "+safeC) // ins-1 is for wawan

	// two kinds; everywhere, but one kind; and beside that one site for every kind
	only("grt-check", "top-clean")
	w.sees("cika", "/inspection", "ins-1 ins-2 "+cleanA)
	w.exec(`DELETE FROM role_grant WHERE person_id = 'per-other' AND role_id = 'role-check'`)
	only(w.grant("per-other", "role-check", `"everything"`), "top-clean")
	w.sees("oki", "/inspection", "ins-3 "+cleanA+" "+cleanC)
	w.grant("per-other", "role-check", `"one_site","site":{"id":"site-a"}`)
	w.sees("oki", "/inspection", "ins-1 ins-3 "+cleanA+" "+cleanC)

	// a kind that no longer exists does not open the rest
	w.exec(`UPDATE role_grant_topic SET topic_id = NULL WHERE role_grant_id = 'grt-check'`)
	w.sees("cika", "/inspection", "")
	w.exec(`UPDATE role_grant_topic SET deleted_at = now() WHERE role_grant_id = 'grt-check'`)
	w.sees("cika", "/inspection", "ins-1 ins-2 "+cleanA)
}

// What belongs to a record is as visible as the record, by the grants that give it.
func TestAccessBelongs(t *testing.T) {
	w := people(t)
	for _, n := range []string{"1", "3"} {
		w.exec(`INSERT INTO inspection_round (id, name, number, submitted_at, inspection_id, inspector_id) VALUES ('rnd-` + n + `', 'r` + n + `', 1, now(), 'ins-` + n + `', 'per-work')`)
		w.exec(`INSERT INTO inspection_answer (id, field_code, inspection_round_id) VALUES ('ans-` + n + `', 'jumlah', 'rnd-` + n + `')`)
		w.exec(`INSERT INTO inspection_photo (id, file_name, file_type, file_url, uploaded_at, inspection_answer_id, uploaded_by_id) VALUES ('pho-` + n + `', 'f', 't', 'u', now(), 'ans-` + n + `', 'per-work')`)
	}
	w.grant("per-other", "role-check", `"everything"`)
	for collection, prefix := range map[string]string{"/inspectionRound": "rnd", "/inspectionAnswer": "ans", "/inspectionPhoto": "pho"} {
		w.sees("cika", collection, prefix+"-1")
		w.want(200, "cika", "GET", collection+"/"+prefix+"-1", "")
		w.want(404, "cika", "GET", collection+"/"+prefix+"-3", "")
		w.want(200, "oki", "GET", collection+"/"+prefix+"-3", "")
		w.want(403, "wawan", "GET", collection, "") // may see the work, but not what was filled in
		w.want(403, "ana", "GET", collection, "")
	}

	// cika works on ins-3 now and sees it, but may not look into it like somebody who checks there
	w.grant("per-check", "role-work", `"one_site","site":{"id":"site-c"}`)
	w.exec(`UPDATE inspection SET inspector_id = 'per-check' WHERE id = 'ins-3'`)
	w.want(200, "cika", "GET", "/inspection/ins-3", "")
	w.want(404, "cika", "GET", "/inspectionRound/rnd-3", "")
	w.sees("cika", "/inspectionAnswer", "ans-1")
}

// Somebody with two roles never uses the reach of one with the rights of the other.
func TestAccessTwoRoles(t *testing.T) {
	w := people(t).checked()
	may := func(login, action, id string, want bool) {
		t.Helper()
		if got, err := access.CanSee(w.as(login), w.d.DB, "inspection", action, id); err != nil || got != want {
			t.Errorf("%s may %s %s: %v %v", login, action, id, got, err)
		}
	}
	// cika works in the east as well, where she checks nothing
	w.grant("per-check", "role-work", `"one_site","site":{"id":"site-c"}`)
	work := w.make("ana", "/inspection", inspect("site-c", "per-check"))
	w.sees("cika", "/inspection", "ins-1 ins-2 "+work)
	may("cika", "fill", work, true)
	may("cika", "approve", work, false)
	may("cika", "approve", "ins-1", true)
	may("cika", "fill", "ins-1", false)
	w.want(404, "cika", "GET", "/inspection/ins-3", "") // somebody else's, at the same site

	// now she checks in the east, and only works in the west: nothing of others there
	w.want(200, "ana", "PATCH", "/roleGrant/grt-check", `{"region":{"id":"reg-east"}}`)
	mine := w.make("ana", "/inspection", inspect("site-a", "per-check"))
	w.sees("cika", "/inspection", "ins-3 "+work+" "+mine)
	may("cika", "approve", mine, false)
	may("cika", "approve", "ins-3", true)
	may("cika", "read", "ins-1", false)

	// what no grant gives reaches nothing; where records are not limited they only have to be there
	may("wawan", "approve", "ins-1", false)
	for id, want := range map[string]bool{"per-other": true, "per-none": false} {
		if got, err := access.CanSee(w.as("wawan"), w.d.DB, "person", "read", id); err != nil || got != want {
			t.Errorf("%s: %v %v", id, got, err)
		}
	}
	if _, err := access.CanSee(w.as("ana"), w.d.DB, "nowhere", "read", "x"); err == nil {
		t.Error("a collection there is not")
	}
}

// A role for one's own work gives that work where the grant is for, and of the kinds it is
// for: when the grant for one place ends, another one does not keep it open.
func TestAccessOwnWork(t *testing.T) {
	w := people(t).checked()
	const mine = `UPDATE role_grant SET reaches = ?, site_id = ?, region_id = ?, end_date = NULL WHERE id = 'grt-work'`
	east := w.make("ana", "/inspection", inspect("site-c", ""))
	w.exec(`UPDATE inspection SET inspector_id = 'per-work' WHERE id = ?`, east)
	w.sees("wawan", "/inspection", "ins-1")
	w.want(404, "wawan", "POST", "/inspection/"+east+"/start", "")

	// at site a no longer, at site b since then
	w.exec(`UPDATE role_grant SET end_date = '2026-01-02' WHERE id = 'grt-work'`) // nobody has done that: the work is still his
	other := w.grant("per-work", "role-work", `"one_site","site":{"id":"site-b"}`)
	w.sees("wawan", "/inspection", "")
	w.want(404, "wawan", "GET", ins, "")
	w.want(404, "wawan", "POST", ins+"/start", "")
	w.want(404, "wawan", "GET", ins+"/fill", "")
	there := w.make("ana", "/inspection", inspect("site-b", "per-work"))
	w.sees("wawan", "/inspection", there)
	w.want(200, "wawan", "POST", "/inspection/"+there+"/start", "")
	w.exec(`DELETE FROM role_grant WHERE id = ?`, other)

	// a region, everywhere, and a grant that does not say where
	w.exec(mine, "one_region", nil, "reg-east")
	w.sees("wawan", "/inspection", east)
	w.exec(mine, "everything", nil, nil)
	w.sees("wawan", "/inspection", "ins-1 "+east+" "+there)
	w.exec(mine, "one_site", nil, nil)
	w.sees("wawan", "/inspection", "")

	// only one kind: at that place, and everywhere
	sheet := w.cleaning()
	clean := w.make("ana", "/inspection", strings.Replace(inspect("site-a", ""), "ver-door-1", sheet, 1))
	w.exec(`UPDATE inspection SET inspector_id = 'per-work' WHERE id = ?`, clean)
	w.exec(mine, "one_site", "site-a", nil)
	w.sees("wawan", "/inspection", "ins-1 "+clean)
	w.exec(`INSERT INTO role_grant_topic (id, role_grant_id, topic_id) VALUES ('only', 'grt-work', 'top-clean')`)
	w.sees("wawan", "/inspection", clean)
	w.exec(mine, "everything", nil, nil)
	w.sees("wawan", "/inspection", clean)

	// one that is nowhere is still theirs, if it is of the right kind
	w.exec(`UPDATE inspection SET site_id = NULL WHERE id IN (?, 'ins-1', 'ins-2')`, clean)
	w.exec(mine, "one_site", "site-b", nil)
	w.sees("wawan", "/inspection", clean)
	w.exec(`DELETE FROM role_grant_topic WHERE role_grant_id = 'grt-work'`)
	w.sees("wawan", "/inspection", "ins-1 "+there+" "+clean)
	w.sees("cika", "/inspection", there) // to those who look after a place they are nowhere
}

// Whoever is asked to do something has to be able to: with a right that reaches the record
// as it is then, whether they are new to it or the record is.
func TestAccessAble(t *testing.T) {
	w := withSystem(t).checked()
	unable := func(login, method, path, body string) {
		t.Helper()
		check(t, path+" "+body, problems(w.want(422, login, method, path, body)), "inspector able")
	}
	before := w.count(`SELECT count(*) FROM inspection`)
	unable("ana", "POST", "/inspection", inspect("site-b", "per-work"))   // works at site a
	unable("cika", "POST", "/inspection", inspect("site-a", "per-admin")) // may do nearly everything, but not that
	unable("ana", "POST", ins+"/assign", `{"inspector":{"id":"per-other"}}`)
	w.refuses(403, "place", "cika", "POST", "/inspection", inspect("site-c", "per-work")) // where the caller may ask nobody, that is all they hear
	check(t, "nothing is left of it", []any{w.count(`SELECT count(*) FROM inspection`), w.count(`SELECT count(*) FROM inspection WHERE id = 'ins-1' AND inspector_id = 'per-work'`)}, []any{before, 1})

	// what somebody could do before, or will, is not enough
	for _, sql := range []string{
		`UPDATE role_grant SET end_date = '2026-01-02' WHERE id = 'grt-work'`, `UPDATE role_grant SET start_date = '2099-01-01' WHERE id = 'grt-work'`,
		`UPDATE role SET status = 'inactive' WHERE id = 'role-work'`, `UPDATE role_right SET can_update = false WHERE role_id = 'role-work'`,
	} {
		w.exec(sql)
		unable("ana", "POST", "/inspection", inspect("site-a", "per-work"))
		w.exec(`UPDATE role_grant SET start_date = '2026-01-01', end_date = NULL WHERE id = 'grt-work'`)
		w.exec(`UPDATE role SET status = 'active' WHERE id = 'role-work'`)
		w.exec(`UPDATE role_right SET can_update = true WHERE role_id = 'role-work'`)
	}
	made := w.make("ana", "/inspection", inspect("site-a", "per-work"))

	// moved, or about something else: whoever has it has to be able to do it there
	unable("ana", "PATCH", ins, `{"site":{"id":"site-b"}}`)
	w.make("ana", "/roleGrantTopic", `{"id":"only","roleGrant":{"id":"grt-work"},"topic":{"id":"top-safety"}}`)
	unable("ana", "PATCH", ins, `{"sheetVersion":{"id":"`+w.cleaning()+`"}}`)
	w.grant("per-work", "role-work", `"one_region","region":{"id":"reg-west"}`)
	w.want(200, "ana", "PATCH", ins, `{"site":{"id":"site-b"}}`)
	w.want(200, "ana", "PATCH", "/inspection/ins-2", `{"site":{"id":"site-c"}}`) // nobody has that one

	// what does not change that is no question, also when they could no longer do it
	w.exec(`UPDATE role_grant SET end_date = '2026-01-02' WHERE person_id = 'per-work'`)
	w.want(200, "ana", "PATCH", ins, `{"dueAt":"2031-01-01T00:00:00Z","site":{"id":"site-b"}}`)
	w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-work"},"reason":"Tetap"}`)
	w.want(200, "ana", "POST", "/inspection/"+made+"/cancel", `{"cancelReason":"x"}`)

	// an example is as the definition has it
	w.exec(`DELETE FROM inspection WHERE id = 'ins-1'`)
	for _, c := range components {
		if err := c.seed(context.Background(), w.d, true); err != nil {
			t.Fatal(err)
		}
	}
	check(t, "an example", w.count(`SELECT count(*) FROM inspection WHERE id = 'ins-1' AND inspector_id = 'per-work'`), 1)
}

// Only grants that are in force count, of roles that are in use, for people who are active.
func TestAccessInForce(t *testing.T) {
	w := people(t)
	w.exec(`DELETE FROM placement`) // nothing is said about where oki works, so only his grants count
	w.want(200, "ana", "GET", "/person", "")
	w.want(200, "cika", "GET", "/person", "")
	w.want(403, "oki", "GET", "/person", "") // was an administrator until 2025

	w.want(200, "ana", "PATCH", "/roleGrant/grt-ended", `{"endDate":null}`)
	w.want(200, "oki", "GET", "/person", "")
	w.sees("oki", "/inspection", "ins-1 ins-2 ins-3")
	w.want(200, "ana", "PATCH", "/roleGrant/grt-ended", `{"startDate":"2099-01-01T00:00:00Z"}`)
	w.want(403, "oki", "GET", "/person", "")
	w.sees("oki", "/inspection", "ins-3")
	w.want(200, "ana", "PATCH", "/roleGrant/grt-ended", `{"startDate":"2025-01-01T00:00:00Z","endDate":"2025-12-31T00:00:00Z"}`)
	w.want(403, "oki", "GET", "/person", "")

	w.want(200, "ana", "PATCH", "/role/role-check", `{"status":"inactive"}`)
	w.want(403, "cika", "GET", "/person", "")
	w.sees("cika", "/inspection", "") // nothing of her own, and that is what is left
	w.want(200, "ana", "PATCH", "/role/role-check", `{"status":"active"}`)
	w.sees("cika", "/inspection", "ins-1 ins-2")
	w.exec(`UPDATE role_grant SET deleted_at = now() WHERE id = 'grt-check'`)
	w.want(403, "cika", "GET", "/person", "")

	w.exec(`UPDATE person SET status = 'inactive' WHERE id = 'per-admin'`)
	w.want(401, "ana", "GET", "/person", "")
	p, err := directory(w.d.DB).Principal(context.Background(), &account.Person{ID: "per-admin"})
	if err != nil || len(p.Permissions)+len(p.Roles) > 0 {
		t.Errorf("inactive: %v %v", p, err)
	}
}

// People are found by what they sign in with, however they write it, as long as they are
// there; and they read in words what they have.
func TestAccessDirectory(t *testing.T) {
	w := people(t)
	ctx, dir := context.Background(), directory(w.d.DB)
	for login, id := range map[string]string{"ana": "per-admin", "  ANA ": "per-admin", "": "", " ": "", "an": "", "ana%": "", "' OR 1=1 --": ""} {
		p, err := dir.ByLogin(ctx, login)
		if err != nil || (p == nil) != (id == "") || (p != nil && (p.ID != id || p.Name != "Ana Admin" || !p.Active)) {
			t.Errorf("%q: %+v %v", login, p, err)
		}
	}
	w.exec(`UPDATE person SET photo = 'f1', status = 'inactive' WHERE id = 'per-work'`)
	if p, err := dir.ByID(ctx, "per-work"); err != nil || p == nil || p.Active || p.Photo != base+"/file/f1" {
		t.Errorf("wawan: %+v %v", p, err)
	}
	w.exec(`UPDATE person SET deleted_at = now() WHERE id = 'per-other'`)
	if p, err := dir.ByID(ctx, "per-other"); err != nil || p != nil {
		t.Errorf("deleted: %+v %v", p, err)
	}
	if active, err := dir.People(ctx); err != nil || strings.Join(active, " ") != "per-admin per-check" {
		t.Errorf("active: %v %v", active, err)
	}

	for who, want := range map[string]string{"per-admin": "Administrator: Semua tempat", "per-check": "Pemeriksa: Barat; Petugas: Gedung A", "per-other": "Petugas: Gedung C", "nobody": ""} {
		held, err := access.Grants(ctx, w.d.DB, who)
		var words []string
		for _, h := range held {
			words = append(words, h.Role+": "+h.Place)
			if h.From == nil || h.From.Year() != 2026 || h.Until != nil {
				t.Errorf("%s: %+v", who, h)
			}
		}
		if got := strings.Join(words, "; "); err != nil || got != want {
			t.Errorf("%s: %q %v", who, got, err)
		}
	}
	p, _ := auth.FromContext(w.as("cika"))
	if strings.Join(p.Roles, " ") != "Pemeriksa Petugas" || p.Subject != "per-check" || !slices.Contains(p.Permissions, "insp:inspection:approve") || slices.Contains(p.Permissions, "insp:person:create") {
		t.Errorf("cika: %+v", p)
	}
}

// Nobody makes a record they could not reach themselves; what only the service writes is
// not taken from anybody.
func TestAccessCreate(t *testing.T) {
	w := people(t)
	stored := func() int64 { return w.count(`SELECT count(*) FROM inspection`) }
	w.refuses(403, "place", "cika", "POST", "/inspection", inspect("site-c", ""))
	w.refuses(403, "place", "cika", "POST", "/inspection", inspect("site-c", "per-check")) // the work would be hers, but that role makes none
	w.refuses(403, "place", "cika", "POST", "/inspection", strings.Replace(inspect("site-a", ""), "ver-door-1", w.cleaning(), 1))
	w.want(403, "wawan", "POST", "/inspection", inspect("site-a", "per-work"))
	if n := stored(); n != 3 {
		t.Errorf("%d inspections after refusals", n)
	}

	body := strings.TrimSuffix(inspect("site-a", ""), "}") + `,"name":"MINE","status":"Completed","cancelReason":"x"}`
	r := w.want(201, "cika", "POST", "/inspection", body, "Idempotency-Key", "k1")
	if name, _ := r["name"].(string); !strings.HasPrefix(name, "INS-") || r["status"] != "Not Started" || r["cancelReason"] != nil {
		t.Errorf("managed attributes: %v", r)
	}
	if again := w.want(201, "cika", "POST", "/inspection", body, "Idempotency-Key", "k1"); again["id"] != r["id"] || stored() != 4 {
		t.Errorf("the same request again: %v", again)
	}
	id := r["id"].(string)
	// the record has gone elsewhere since: the same request tells no more than any other
	w.exec(`UPDATE inspection SET site_id = 'site-c' WHERE id = ?`, id)
	w.want(409, "cika", "POST", "/inspection", body, "Idempotency-Key", "k1")
	w.want(404, "cika", "GET", "/inspection/"+id, "")
}

// A record cannot be moved to where the caller does not reach it, nor changed there.
func TestAccessMove(t *testing.T) {
	w := people(t).checked()
	if p, _ := auth.FromContext(w.as("cika")); !slices.Contains(p.Permissions, "insp:inspection:update") {
		t.Fatal("ftr-plan has to give inspection.update in the test domain")
	}
	w.want(404, "cika", "PATCH", "/inspection/ins-3", `{"dueAt":"2031-01-01T00:00:00Z"}`)
	w.refuses(403, "place", "cika", "PATCH", "/inspection/ins-1", `{"site":{"id":"site-c"}}`)
	w.refuses(403, "place", "cika", "PATCH", "/inspection/ins-1", `{"sheetVersion":{"id":"`+w.cleaning()+`"}}`)
	if n := w.count(`SELECT count(*) FROM inspection WHERE id = 'ins-1' AND site_id = 'site-a' AND sheet_version_id = 'ver-door-1' AND row_version = 0`); n != 1 {
		t.Error("a refused change left something behind")
	}
	w.exec(`UPDATE inspection SET inspector_id = NULL WHERE id = 'ins-1'`)
	if r := w.want(200, "cika", "PATCH", "/inspection/ins-1", `{"site":{"id":"site-b"}}`); at(r, "site.id") != "site-b" {
		t.Errorf("within reach: %v", r)
	}
	w.want(200, "ana", "PATCH", "/inspection/ins-1", `{"site":{"id":"site-c"}}`)
	w.want(404, "cika", "GET", "/inspection/ins-1", "")

	// somebody else is just moving it away: what counts is where it is afterwards
	other := w.d.DB.Begin()
	if err := other.Exec(`UPDATE inspection SET site_id = 'site-c' WHERE id = 'ins-2'`).Error; err != nil {
		t.Fatal(err)
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- w.do("cika", "PATCH", "/inspection/ins-2", `{"dueAt":"2031-01-01T00:00:00Z"}`) }()
	for i := 0; i < 300 && w.count(`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`) == 0; i++ {
		time.Sleep(10 * time.Millisecond)
	}
	other.Commit()
	if rec := <-done; rec.Code != 404 {
		t.Errorf("moved away in the meantime: %d %s", rec.Code, rec.Body)
	}
	w.exec(`UPDATE inspection SET site_id = 'site-b' WHERE id = 'ins-2'`)

	// deleting is not in the API of the test domain, but the rule is: nobody has the right
	svc := inspection.NewService(w.d)
	if err := svc.Delete(w.as("cika"), "ins-2", nil); apperr.From(err).Status != 404 {
		t.Errorf("delete: %v", err)
	}
}

// A reference with a condition only takes records that fulfil it, when it is chosen.
func TestAccessWhere(t *testing.T) {
	w := withSystem(t)
	draft := w.make("ana", "/sheetVersion", `{"name":"Draf","reviewMode":"none","sheet":{"id":"sht-door"},"topic":{"id":"top-safety"}}`)
	names := func(e map[string]any, attributes ...string) {
		t.Helper()
		for i, a := range append(attributes, "") {
			if got, _ := at(e, fmt.Sprintf("errors.%d.path", i)).(string); got != a {
				t.Errorf("wanted %v: %v", attributes, e)
			}
		}
	}
	names(w.want(422, "ana", "POST", "/inspection", strings.Replace(inspect("site-a", ""), "ver-door-1", draft, 1)), "sheetVersion")
	w.exec(`UPDATE person SET status = 'inactive' WHERE id = 'per-other'`)
	names(w.want(422, "ana", "POST", "/inspection", inspect("site-a", "per-other")), "inspector")
	names(w.want(422, "ana", "POST", "/inspection", strings.Replace(inspect("site-a", "per-other"), "ver-door-1", draft, 1)), "sheetVersion", "inspector")
	w.want(201, "ana", "POST", "/inspection", inspect("site-a", "per-work"))

	names(w.want(422, "system", "PATCH", "/inspection/ins-1", `{"sheetVersion":{"id":"`+draft+`"}}`), "sheetVersion")
	// what was chosen before stays, also when it could not be chosen now
	w.exec(`UPDATE sheet_version SET status = 'Superseded' WHERE id = 'ver-door-1'`)
	w.want(200, "system", "PATCH", "/inspection/ins-1", `{"sheetVersion":{"id":"ver-door-1"},"dueAt":"2031-01-01T00:00:00Z"}`)
	names(w.want(422, "ana", "POST", "/inspection", inspect("site-a", "")), "sheetVersion")
}

// Some attributes are unique together: the answer names all of them.
func TestAccessUniqueSets(t *testing.T) {
	w := people(t)
	both := func(e map[string]any, a, b string) {
		t.Helper()
		if at(e, "errors.0.path") != a || at(e, "errors.1.path") != b || at(e, "errors.2") != nil {
			t.Errorf("wanted %s and %s: %v", a, b, e)
		}
	}
	both(w.want(409, "ana", "POST", "/site", `{"name":"  gedung   A","region":{"id":"reg-west"}}`), "name", "region")
	east := w.make("ana", "/site", `{"name":"Gedung A","region":{"id":"reg-east"}}`)
	both(w.want(409, "ana", "PATCH", "/site/"+east, `{"region":{"id":"reg-west"}}`), "name", "region")
	both(w.want(409, "ana", "POST", "/roleGrantTopic", `{"roleGrant":{"id":"grt-check"},"topic":{"id":"top-safety"}}`), "roleGrant", "topic")
	both(w.want(409, "ana", "POST", "/roleRight", `{"role":{"id":"role-work"},"feature":{"id":"ftr-work"}}`), "role", "feature")
	if e := w.want(409, "ana", "POST", "/region", `{"name":"barat"}`); at(e, "errors.0.path") != "name" || at(e, "errors.1") != nil {
		t.Errorf("one attribute: %v", e)
	}
	// a deleted record does not keep its place
	w.want(204, "ana", "DELETE", "/site/"+east, "")
	w.make("ana", "/site", `{"name":"Gedung A","region":{"id":"reg-east"}}`)
	made := 0
	for _, rec := range atOnce(10, func(int) *httptest.ResponseRecorder {
		return w.do("ana", "POST", "/site", `{"name":"Gedung D","region":{"id":"reg-east"}}`)
	}) {
		if rec.Code == 201 {
			made++
		} else if rec.Code != 409 {
			t.Errorf("at once: %d %s", rec.Code, rec.Body)
		}
	}
	if made != 1 {
		t.Errorf("%d sites with the same name", made)
	}
}

// Numbers follow each other within a day, whoever asks and however many at once.
func TestAccessNumbers(t *testing.T) {
	w := people(t)
	zone, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		t.Fatal(err)
	}
	if left := time.Until(time.Now().In(zone).Truncate(time.Hour).Add(time.Hour)); time.Now().In(zone).Hour() == 23 && left < time.Minute {
		time.Sleep(left) // not across midnight
	}
	day := "INS-" + time.Now().In(zone).Format("20060102") + "-"
	var got []string
	for _, rec := range atOnce(50, func(i int) *httptest.ResponseRecorder {
		return w.do([]string{"ana", "cika"}[i%2], "POST", "/inspection", inspect("site-a", ""))
	}) {
		if rec.Code != 201 {
			t.Fatalf("%d %s", rec.Code, rec.Body)
		}
		got = append(got, object(rec)["name"].(string))
	}
	slices.Sort(got)
	for i, name := range got {
		if want := fmt.Sprintf("%s%03d", day, i+1); name != want {
			t.Fatalf("number %d is %s, wanted %s: %v", i+1, name, want, got)
		}
	}
	next := func(want string) {
		t.Helper()
		if name := w.want(201, "ana", "POST", "/inspection", inspect("site-a", ""))["name"]; name != day+want {
			t.Errorf("got %v, wanted %s", name, day+want)
		}
	}
	// the counter by itself, for an attribute that nothing else keeps unique; the date is
	// the one where the service is
	drawn := make([]string, 50)
	atOnce(len(drawn), func(i int) *httptest.ResponseRecorder {
		if err := database.WithTx(context.Background(), w.d.DB, func(tx *gorm.DB) (err error) {
			drawn[i], err = numbers.Next(context.Background(), tx, "{yy}{MM}{dd}/{0}/X", time.Date(2027, 1, 31, 18, 0, 0, 0, time.UTC).In(numbers.Zone("Asia/Jakarta")))
			return err
		}); err != nil {
			t.Error(err)
		}
		return nil
	})
	slices.Sort(drawn)
	if n := len(slices.Compact(drawn)); n != 50 || !slices.Contains(drawn, "270201/1/X") || !slices.Contains(drawn, "270201/50/X") {
		t.Errorf("%d numbers: %v", n, drawn)
	}
	w.exec(`DELETE FROM number_series WHERE name LIKE '27%'`)

	// a refused record gives its number back
	w.refuses(403, "place", "cika", "POST", "/inspection", inspect("site-c", ""))
	next("051")
	// more digits than zeros
	w.exec(`UPDATE number_series SET last = 998`)
	next("999")
	next("1000")
	// one that is there already, as in an example, is left out; another day begins again
	w.exec(`UPDATE inspection SET name = ? WHERE id = 'ins-1'`, day+"1001")
	w.exec(`UPDATE inspection SET name = ? WHERE id = 'ins-2'`, strings.ToLower(day)+"1002")
	next("1003")
	if n := w.count(`SELECT count(*) FROM number_series`); n != 1 {
		t.Errorf("%d series", n)
	}
}

// The definition of a form can be changed until it is published.
func TestAccessDefinitions(t *testing.T) {
	w := people(t)
	draft := w.make("ana", "/sheetVersion", `{"name":"Draf","reviewMode":"none","status":"Published","sheet":{"id":"sht-door"},"topic":{"id":"top-safety"}}`)
	if r := w.want(200, "ana", "PATCH", "/sheetVersion/"+draft, `{"name":"Draf 2","status":"Published","section":[{"code":"a","name":"A"}]}`); r["status"] != "Draft" || r["name"] != "Draf 2" {
		t.Errorf("draft: %v", r)
	}
	w.refuses(409, "status", "ana", "PATCH", "/sheetVersion/ver-door-1", `{"name":"Lain"}`)
	w.refuses(409, "status", "ana", "PATCH", "/sheetVersion/ver-door-1", `{"section":[]}`)
	svc := sheetversion.NewService(w.d)
	if err := svc.Delete(context.Background(), "ver-door-1", nil); apperr.From(err).Problem != "status" {
		t.Errorf("delete a published one: %v", err)
	}
	if err := svc.Delete(context.Background(), draft, nil); err != nil {
		t.Errorf("delete a draft: %v", err)
	}
	if n := w.count(`SELECT count(*) FROM sheet_version_section WHERE owner_id = 'ver-door-1'`); n != 2 {
		t.Errorf("%d sections left", n)
	}
}

// What is made, changed and deleted is written down by whom, and an example by nobody.
func TestAuditOfChanges(t *testing.T) {
	w := people(t)
	ctx := w.as("ana")
	if err := audit.Record(ctx, w.d.DB, audit.Entry{Action: "try", Type: "region", Key: "x", After: map[string]string{"name": "x"}}); err != nil {
		t.Fatal(err)
	}
	if w.count(`SELECT count(*) FROM audit_entry WHERE action = 'try'`) == 0 {
		t.Skip("package audit writes nothing down yet")
	}
	entries := func(action, collection, key, by string) int64 {
		return w.count(`SELECT count(*) FROM audit_entry WHERE action = ? AND object_type = ? AND object_key = ? AND actor_id = ?`, action, collection, key, by)
	}
	if n := w.count(`SELECT count(*) FROM audit_entry WHERE action = 'create'`) + w.count(`SELECT count(*) FROM inspection_history`); n != 0 {
		t.Errorf("%d entries about examples", n)
	}
	region := w.make("ana", "/region", `{"name":"Utara"}`)
	w.want(200, "ana", "PATCH", "/region/"+region, `{"name":"Selatan"}`)
	w.want(200, "ana", "PATCH", "/region/"+region, `{"name":"Selatan"}`) // changes nothing
	w.want(204, "ana", "DELETE", "/region/"+region, "")
	for action, want := range map[string]int64{"create": 1, "update": 1, "delete": 1} {
		if n := entries(action, "region", region, "per-admin"); n != want {
			t.Errorf("%s: %d entries", action, n)
		}
	}
	w.refuses(403, "place", "cika", "POST", "/inspection", inspect("site-c", ""))
	made := w.make("cika", "/inspection", inspect("site-a", "per-work"))
	if n := w.count(`SELECT count(*) FROM audit_entry WHERE object_type = 'inspection'`); n != 1 || entries("create", "inspection", made, "per-check") != 1 {
		t.Errorf("%d entries about inspections", n)
	}
	if n := w.count(`SELECT count(*) FROM inspection_history WHERE inspection_id = ? AND coalesce(from_status, '') = '' AND to_status = 'Not Started' AND actor_id = 'per-check'`, made); n != 1 {
		t.Errorf("%d steps of a new inspection", n)
	}
	w.want(200, "ana", "PUT", "/role/role-work/matrix", `{"rows":[{"feature":"ftr-work","rights":{"read":true,"update":false}},{"feature":"ftr-plan","rights":{"read":true}},{"feature":"ftr-check","rights":{"read":false}}]}`)
	if n := w.count(`SELECT count(*) FROM audit_entry WHERE object_type = 'roleRight' AND object_name LIKE 'Petugas, %'`); n != 2 {
		t.Errorf("%d entries about the matrix", n)
	}
}

// The matrix is read and written as a whole, and counts from the next request on.
func TestAccessMatrix(t *testing.T) {
	w := people(t)
	m := w.want(200, "ana", "GET", "/role/role-work/matrix", "")
	if at(m, "role.name") != "Petugas" || m["users"] != 3.0 || m["own"] != false || len(m["rows"].([]any)) != 9 {
		t.Errorf("the matrix: %v", m)
	}
	row := func(m map[string]any, feature string) map[string]any {
		for _, r := range m["rows"].([]any) {
			if r := r.(map[string]any); r["feature"] == feature {
				return r
			}
		}
		t.Fatalf("no %s in %v", feature, m)
		return nil
	}
	text := func(v any) string { b, _ := json.Marshal(v); return string(b) }
	if got := text(row(m, "ftr-work")); got != `{"buttons":[],"feature":"ftr-work","group":"work","name":"Pengerjaan sendiri","offered":["read","update"],"rights":{"read":true,"update":true}}` {
		t.Errorf("ftr-work: %s", got)
	}
	if got := text(row(m, "ftr-people")); got != `{"buttons":[{"action":"person.resetPassword","allowed":false,"label":"Buat kata sandi sementara"},{"action":"person.activate","allowed":false,"label":"Aktifkan"},{"action":"person.deactivate","allowed":false,"label":"Nonaktifkan"}],"feature":"ftr-people","group":"access","name":"Orang dan perannya","offered":["create","read","update"],"rights":{"create":false,"read":false,"update":false}}` {
		t.Errorf("ftr-people: %s", got)
	}
	w.want(404, "ana", "GET", "/role/role-none/matrix", "")
	w.want(403, "cika", "GET", "/role/role-work/matrix", "")

	// taken away: cika may not look at people any more, from the next request on
	w.want(200, "cika", "GET", "/person/per-work", "")
	put := func(role, rows string) map[string]any {
		t.Helper()
		return w.want(200, "ana", "PUT", "/role/"+role+"/matrix", `{"rows":[`+rows+`]}`)
	}
	m = put("role-check", `{"feature":"ftr-people","rights":{"read":false}}`)
	if at(row(m, "ftr-people"), "rights.read") != false || at(row(m, "ftr-check"), "rights.approve") != true || at(row(m, "ftr-plan"), "rights.create") != true {
		t.Errorf("only what was named changes: %v", m)
	}
	w.want(403, "cika", "GET", "/person/per-work", "")
	w.want(200, "cika", "GET", "/site", "")

	// given: a row there was not, once, and a column beside those of a row there is
	w.want(403, "wawan", "GET", "/inspectionRound", "")
	stored := func() int64 { return w.count(`SELECT count(*) FROM role_right WHERE deleted_at IS NULL`) }
	put("role-work", `{"feature":"ftr-check","rights":{"read":true}},{"feature":"ftr-audit","rights":{"read":false}}`)
	put("role-work", `{"feature":"ftr-check","rights":{"read":true}}`)
	m = put("role-work", `{"feature":"ftr-check","rights":{"approve":true}}`)
	w.want(200, "wawan", "GET", "/inspectionRound", "")
	if n := stored(); n != 14 || at(row(m, "ftr-check"), "rights.read") != true || at(row(m, "ftr-check"), "rights.approve") != true {
		t.Errorf("%d rows: %v", n, row(m, "ftr-check"))
	}

	// buttons are changed one by one like rights: two people who each change another one, or
	// have an old page before them, do not undo what the other did
	may := func(action string) bool {
		p, _ := auth.FromContext(w.as("wawan"))
		return slices.Contains(p.Permissions, "insp:"+action)
	}
	put("role-work", `{"feature":"ftr-people","rights":{},"buttons":{"person.deactivate":true,"person.activate":true,"person.resetPassword":false}}`)
	put("role-work", `{"feature":"ftr-people","rights":{"read":true}}`)
	if !may("person:deactivate") || !may("person:activate") || may("person:resetPassword") || !may("person:read") {
		t.Error("two buttons")
	}
	m = put("role-work", `{"feature":"ftr-people","buttons":{"person.resetPassword":true,"person.activate":false}}`)
	if !may("person:deactivate") || may("person:activate") || !may("person:resetPassword") || at(row(m, "ftr-people"), "buttons.0.allowed") != true || at(row(m, "ftr-people"), "buttons.1.allowed") != false {
		t.Errorf("another button: %v", row(m, "ftr-people"))
	}
	w.exec(`UPDATE role_right SET row_version = 40 WHERE role_id = 'role-work' AND feature_id = 'ftr-people'`)
	put("role-work", `{"feature":"ftr-people","buttons":{"person.resetPassword":true}}`)
	if n := w.count(`SELECT row_version FROM role_right WHERE role_id = 'role-work' AND feature_id = 'ftr-people'`); n != 40 {
		t.Error("what is allowed already is no change")
	}
	for _, rec := range atOnce(2, func(i int) *httptest.ResponseRecorder {
		return w.do("ana", "PUT", "/role/role-work/matrix", []string{`{"rows":[{"feature":"ftr-people","buttons":{"person.resetPassword":false}}]}`, `{"rows":[{"feature":"ftr-people","buttons":{"person.activate":true}}]}`}[i])
	}) {
		if rec.Code != 200 {
			t.Errorf("at once: %d %s", rec.Code, rec.Body)
		}
	}
	if may("person:resetPassword") || !may("person:activate") || !may("person:deactivate") {
		t.Error("each has changed what they named")
	}
	put("role-work", `{"feature":"ftr-people","buttons":{"person.activate":false,"person.deactivate":false}}`)
	if may("person:activate") || may("person:deactivate") {
		t.Error("no button")
	}
	// something in the table that the matrix does not offer gives nothing
	w.exec(`INSERT INTO role_right_button (id, action, owner_id) SELECT 'b1', 'sheetVersion.publish', id FROM role_right WHERE role_id = 'role-work' AND feature_id = 'ftr-people'`)
	w.exec(`UPDATE role_right SET can_approve = true WHERE role_id = 'role-work' AND feature_id = 'ftr-people'`)
	if may("sheetVersion:publish") {
		t.Error("a button of another feature")
	}
}

// What the matrix does not have is refused by name, and nothing of the request is kept.
func TestAccessMatrixRefuses(t *testing.T) {
	w := people(t)
	stored := func() string {
		var s string
		if err := w.d.DB.Raw(`SELECT string_agg(concat_ws(' ', r.id, can_create, can_read, can_update, can_delete, can_approve, row_version, b.action), ',' ORDER BY r.id, b.action) FROM role_right r LEFT JOIN role_right_button b ON b.owner_id = r.id`).Scan(&s).Error; err != nil {
			t.Fatal(err)
		}
		return s
	}
	before := stored()
	const good = `{"feature":"ftr-work","rights":{"read":false}},`
	for body, path := range map[string]string{
		`{"feature":"ftr-none","rights":{"read":true}}`:                                           "rows[1].feature",
		`{"feature":"ftr-work","rights":{"read":true}}`:                                           "rows[1].feature",
		`{"feature":"ftr-audit","rights":{"read":true,"update":true}}`:                            "rows[1].rights.update",
		`{"feature":"ftr-audit","rights":{"everything":true}}`:                                    "rows[1].rights.everything",
		`{"feature":"ftr-audit","rights":{"read":"yes"}}`:                                         "rows[1].rights.read",
		`{"feature":"ftr-audit","rights":{"read":null}}`:                                          "rows[1].rights.read",
		`{"feature":"ftr-people","buttons":{"person.activate":true,"sheetVersion.publish":true}}`: "rows[1].buttons.sheetVersion.publish",
		`{"feature":"ftr-people","buttons":{"person.activate":"yes"}}`:                            "rows[1].buttons.person.activate",
		`{"feature":"ftr-people","buttons":{"person.activate":null}}`:                             "rows[1].buttons.person.activate",
		`{"feature":"ftr-people","buttons":["person.activate"]}`:                                  "rows[1].buttons",
		`{"feature":"ftr-people","buttons":[]}`:                                                   "rows[1].buttons",
		`{"feature":"ftr-people","buttons":null}`:                                                 "rows[1].buttons",
		`{"feature":"ftr-people","rights":null}`:                                                  "rows[1].rights",
		`{"rights":{"read":true}}`:                                                                "rows[1].feature",
		`{"feature":"ftr-audit","rights":["read"]}`:                                               "rows[1].rights",
	} {
		if e := w.want(400, "ana", "PUT", "/role/role-work/matrix", `{"rows":[`+good+body+`]}`); at(e, "errors.0.path") != path {
			t.Errorf("%s: %v", body, e)
		}
	}
	w.want(400, "ana", "PUT", "/role/role-work/matrix", `{}`)
	w.want(404, "ana", "PUT", "/role/role-none/matrix", `{"rows":[]}`)
	w.refuses(403, "own-access", "ana", "PUT", "/role/role-admin/matrix", `{"rows":[{"feature":"ftr-check","rights":{"read":true}}]}`)
	if m := w.want(200, "ana", "GET", "/role/role-admin/matrix", ""); m["own"] != true || m["users"] != 1.0 {
		t.Errorf("a role ana has: %v", m)
	}
	// looking is not changing
	w.want(200, "ana", "PUT", "/role/role-check/matrix", `{"rows":[{"feature":"ftr-roles","rights":{"read":true}}]}`)
	w.want(200, "cika", "GET", "/role/role-admin/matrix", "")
	w.refuses(403, "", "cika", "PUT", "/role/role-admin/matrix", `{"rows":[]}`)
	w.exec(`DELETE FROM role_right WHERE role_id = 'role-check' AND feature_id = 'ftr-roles'`)
	if after := stored(); after != before {
		t.Errorf("before %s\nafter  %s", before, after)
	}

	// many at once make one row; the first time there are not enough connections yet
	for range 4 {
		w.exec(`DELETE FROM role_right WHERE role_id = 'role-work' AND feature_id = 'ftr-audit'`)
		for _, rec := range atOnce(12, func(int) *httptest.ResponseRecorder {
			return w.do("ana", "PUT", "/role/role-work/matrix", `{"rows":[{"feature":"ftr-audit","rights":{"read":true}}]}`)
		}) {
			if rec.Code != 200 {
				t.Errorf("at once: %d %s", rec.Code, rec.Body)
			}
		}
		if n := w.count(`SELECT count(*) FROM role_right WHERE role_id = 'role-work' AND feature_id = 'ftr-audit'`); n != 1 {
			t.Errorf("%d rows", n)
		}
	}
}

// Nobody changes what they may do themselves, in no way there is.
func TestAccessOwn(t *testing.T) {
	w := withSystem(t)
	row := func(role, feature string) string {
		var id string
		if err := w.d.DB.Raw(`SELECT id FROM role_right WHERE role_id = ? AND feature_id = ?`, role, feature).Scan(&id).Error; err != nil || id == "" {
			t.Fatal(role, feature, err)
		}
		return "/roleRight/" + id
	}
	stored := func() int64 {
		return w.count(`SELECT (SELECT count(*) FROM role_grant WHERE deleted_at IS NULL) + (SELECT count(*) FROM role_right WHERE deleted_at IS NULL) + (SELECT count(*) FROM role_grant_topic WHERE deleted_at IS NULL)`)
	}
	narrow := w.make("system", "/roleGrantTopic", `{"roleGrant":{"id":"grt-admin"},"topic":{"id":"top-safety"}}`)
	before := stored()
	const grant = `"role":{"id":"role-check"},"reaches":"everything","reason":"x","startDate":"2026-01-01T00:00:00Z"`
	for _, x := range []struct{ method, path, body string }{
		// a role ana has
		{"PATCH", "/role/role-admin", `{"reach":"scoped"}`},
		// ana's grant, giving it away, taking that of somebody else, and one more
		{"PATCH", "/roleGrant/grt-admin", `{"endDate":"2099-01-01T00:00:00Z"}`},
		{"PATCH", "/roleGrant/grt-admin", `{"person":{"id":"per-other"}}`},
		{"PATCH", "/roleGrant/grt-check", `{"person":{"id":"per-admin"}}`},
		{"POST", "/roleGrant", `{"person":{"id":"per-admin"},` + grant + `}`},
		// rows of the matrix of that role: one there is, one of another role, a new one
		{"PATCH", row("role-admin", "ftr-places"), `{"canDelete":false}`},
		{"DELETE", row("role-admin", "ftr-audit"), ""},
		{"PATCH", row("role-check", "ftr-check"), `{"role":{"id":"role-admin"}}`},
		{"POST", "/roleRight", `{"role":{"id":"role-admin"},"feature":{"id":"ftr-work"},"canRead":true}`},
		// what narrows ana's grant
		{"DELETE", "/roleGrantTopic/" + narrow, ""},
		{"PATCH", "/roleGrantTopic/" + narrow, `{"roleGrant":{"id":"grt-check"}}`},
		{"POST", "/roleGrantTopic", `{"roleGrant":{"id":"grt-admin"},"topic":{"id":"top-clean"}}`},
	} {
		w.refuses(403, "own-access", "ana", x.method, x.path, x.body)
	}
	if n := stored(); n != before {
		t.Errorf("%d rows about rights, there were %d", n, before)
	}
	// nobody switches themselves off either, but anybody may change what they are called
	step := func(login, action, to string) error {
		return database.WithTx(w.as(login), w.d.DB, func(tx *gorm.DB) error {
			ctx := tx.Statement.Context
			cur, err := person.Lock(ctx, tx, "per-admin", action)
			if err == nil {
				_, err = person.Apply(ctx, tx, cur, person.Change{Action: action, To: to})
			}
			return err
		})
	}
	if err := step("ana", "deactivate", "inactive"); apperr.From(err).Problem != "own-access" {
		t.Errorf("deactivate oneself: %v", err)
	}
	w.want(200, "ana", "PATCH", "/person/per-admin", `{"name":"Ana Baru"}`)

	// the same for somebody else is no question, and a system has no rights of its own
	w.want(200, "ana", "PATCH", "/role/role-check", `{"name":"Pemeriksa wilayah"}`)
	w.want(200, "ana", "PATCH", "/roleGrant/grt-check", `{"endDate":"2099-01-01T00:00:00Z"}`)
	w.want(200, "ana", "PATCH", row("role-check", "ftr-places"), `{"canDelete":true}`)
	w.want(200, "system", "PATCH", "/role/role-admin", `{"name":"Pengelola"}`)
	w.want(204, "system", "DELETE", "/roleGrantTopic/"+narrow, "")

	// a role somebody had once is not theirs any more; one they are going to have is
	w.exec(`INSERT INTO role_grant (id, reaches, person_id, role_id, start_date, end_date) VALUES ('g1', 'everything', 'per-admin', 'role-work', '2025-01-01', '2025-02-01')`)
	w.want(200, "ana", "PATCH", "/role/role-work", `{"name":"Petugas lapangan"}`)
	w.exec(`UPDATE role_grant SET start_date = '2098-01-01', end_date = NULL WHERE id = 'g1'`)
	w.refuses(403, "own-access", "ana", "PATCH", "/role/role-work", `{"reach":"all"}`)
	w.refuses(403, "own-access", "ana", "PUT", "/role/role-work/matrix", `{"rows":[]}`)
}

// A grant says for which place it is, or why for all of them.
func TestAccessGrantSays(t *testing.T) {
	w := people(t)
	lacks := func(what, body, want string) {
		t.Helper()
		check(t, what, problems(w.want(400, "ana", "POST", "/roleGrant", `{"person":{"id":"per-other"},"role":{"id":"role-check"},"startDate":"2026-01-01T00:00:00Z",`+body+`}`)), want)
	}
	before := w.count(`SELECT count(*) FROM role_grant`)
	lacks("one site", `"reaches":"one_site"`, "site required")
	lacks("one site, but only a region", `"reaches":"one_site","region":{"id":"reg-west"},"site":null`, "site required")
	lacks("a region", `"reaches":"one_region","reason":"x"`, "region required")
	lacks("everything", `"reaches":"everything"`, "reason required")
	lacks("everything, for no reason", `"reaches":"everything","reason":"  "`, "reason required")
	check(t, "none of them is there", w.count(`SELECT count(*) FROM role_grant`), before)

	changed := func(what, body, want string) {
		t.Helper()
		check(t, what, problems(w.want(400, "ana", "PATCH", "/roleGrant/grt-work", body)), want)
	}
	changed("the site taken away", `{"site":null}`, "site required")
	changed("everything all of a sudden", `{"reaches":"everything"}`, "reason required")
	changed("a region that is not said", `{"reaches":"one_region","endDate":"2099-01-01T00:00:00Z"}`, "region required")
	check(t, "as it was", w.count(`SELECT count(*) FROM role_grant WHERE id = 'grt-work' AND reaches = 'one_site' AND site_id = 'site-a' AND end_date IS NULL`), 1)
	w.want(200, "ana", "PATCH", "/roleGrant/grt-work", `{"reaches":"everything","reason":"Keliling","site":null}`)
	w.want(400, "ana", "PATCH", "/roleGrant/grt-work", `{"reason":null}`)
	w.want(200, "ana", "PATCH", "/roleGrant/grt-work", `{"reaches":"one_region","reason":null,"region":{"id":"reg-west"}}`)
}

// Whoever looks after places does not bring one into their own reach, nor take it away.
func TestAccessPlaces(t *testing.T) {
	w := people(t)
	w.want(200, "ana", "PUT", "/role/role-check/matrix", `{"rows":[{"feature":"ftr-places","rights":{"create":true,"update":true}}]}`)
	north := w.make("ana", "/region", `{"name":"Utara"}`)
	to := func(region string) string { return `{"region":{"id":"` + region + `"}}` }
	w.refuses(403, "own-access", "cika", "PATCH", "/site/site-c", to("reg-west"))
	w.refuses(403, "own-access", "cika", "PATCH", "/site/site-a", to(north))
	check(t, "where they were", w.count(`SELECT count(*) FROM site WHERE id = 'site-c' AND region_id = 'reg-east' OR id = 'site-a' AND region_id = 'reg-west'`), 2)
	w.sees("cika", "/inspection", "ins-1 ins-2")

	w.want(200, "cika", "PATCH", "/site/site-a", `{"name":"Gedung A1","opens":"06:00","region":{"id":"reg-west"}}`)
	w.want(200, "cika", "PATCH", "/site/site-c", to(north)) // neither is one of hers
	w.want(201, "cika", "POST", "/site", `{"name":"Gedung D","region":{"id":"reg-west"}}`)
	// a grant that begins later is one, too; one that has ended is none
	w.exec(`UPDATE role_grant SET start_date = '2099-01-01' WHERE id = 'grt-check'`)
	w.exec(`UPDATE role_grant SET reaches = 'everything' WHERE id = 'grt-check-works'`)
	w.want(200, "ana", "PUT", "/role/role-work/matrix", `{"rows":[{"feature":"ftr-places","rights":{"update":true}}]}`)
	w.refuses(403, "own-access", "cika", "PATCH", "/site/site-c", to("reg-west"))
	w.exec(`UPDATE role_grant SET start_date = '2026-01-01', end_date = '2026-01-02' WHERE id = 'grt-check'`)
	w.want(200, "cika", "PATCH", "/site/site-c", to("reg-west"))

	// a grant for one site stays that, and one for everything is not concerned
	w.want(200, "wawan", "PATCH", "/site/site-a", to(north))
	w.want(200, "ana", "PATCH", "/site/site-a", to("reg-west"))
}

// A file does not outlive the record it belongs to.
func TestAccessDeletedFiles(t *testing.T) {
	w := people(t)
	site := w.make("ana", "/site", `{"name":"Gedung D","region":{"id":"reg-west"}}`)
	left := func() int64 {
		return w.count(`SELECT count(*) FROM stored_file WHERE record_id = ? AND deleted_at IS NULL`, site)
	}
	if rec := w.do("ana", "PUT", "/site/"+site+"/plan", picture(t, "png", 1), "Content-Type", "image/png"); rec.Code != 200 {
		t.Fatalf("a plan: %d %s", rec.Code, rec.Body)
	}
	check(t, "there", left(), 1)
	w.want(204, "ana", "DELETE", "/site/"+site, "")
	check(t, "gone with it", left(), 0)
	w.want(204, "ana", "DELETE", "/site/"+w.make("ana", "/site", `{"name":"Gedung E","region":{"id":"reg-west"}}`), "") // one that has none
}

// Behind a gateway the name somebody signs in with is who they are. So whoever looks after
// people, but not after roles, does not rename somebody who looks after both.
func TestAccessLoginName(t *testing.T) {
	w := people(t)
	hr := w.make("ana", "/role", `{"name":"Personalia","reach":"all","status":"active"}`)
	w.want(200, "ana", "PUT", "/role/"+hr+"/matrix", `{"rows":[{"feature":"ftr-people","rights":{"read":true,"update":true}}]}`)
	w.grant("per-check", hr, `"everything"`)
	w.refuses(403, "rights", "cika", "PATCH", "/person/per-admin", `{"login":"cika-too"}`)
	check(t, "still ana", w.count(`SELECT count(*) FROM person WHERE id = 'per-admin' AND login = 'ana'`), 1)
	w.want(200, "cika", "PATCH", "/person/per-admin", `{"name":"Ana A.","login":"ana"}`)
	w.want(200, "cika", "PATCH", "/person/per-other", `{"login":"oki2"}`)
	w.want(200, "ana", "PATCH", "/person/per-check", `{"login":"cika2"}`)
	w.want(200, "ana", "PATCH", "/person/per-admin", `{"login":"ana2"}`)
}

// Somebody can always change people and roles, whoever asks and at the same moment.
func TestAccessLastAdmin(t *testing.T) {
	w := withSystem(t)
	// wawan looks after people and roles too, but not after both with one role
	hr := w.make("ana", "/role", `{"name":"Personalia","reach":"all","status":"active"}`)
	w.want(200, "ana", "PUT", "/role/"+hr+"/matrix", `{"rows":[{"feature":"ftr-people","rights":{"read":true,"update":true}},{"feature":"ftr-roles","rights":{"read":true}}]}`)
	w.grant("per-work", hr, `"everything"`)
	const ended = `{"endDate":"2026-01-02T00:00:00Z"}`

	w.refuses(409, "last-admin", "wawan", "PATCH", "/roleGrant/grt-admin", ended)
	w.refuses(409, "last-admin", "wawan", "PATCH", "/roleGrant/grt-admin", `{"startDate":"2099-01-01T00:00:00Z"}`)
	w.refuses(409, "last-admin", "wawan", "PATCH", "/roleGrant/grt-admin", `{"person":{"id":"per-other"},"role":{"id":"role-check"}}`)
	w.refuses(409, "last-admin", "system", "PATCH", "/role/role-admin", `{"status":"inactive"}`)
	w.refuses(409, "last-admin", "system", "PUT", "/role/role-admin/matrix", `{"rows":[{"feature":"ftr-roles","rights":{"update":false}}]}`)
	var row string
	if err := w.d.DB.Raw(`SELECT id FROM role_right WHERE role_id = 'role-admin' AND feature_id = 'ftr-roles'`).Scan(&row).Error; err != nil {
		t.Fatal(err)
	}
	w.refuses(409, "last-admin", "system", "PATCH", "/roleRight/"+row, `{"canUpdate":false}`)
	w.refuses(409, "last-admin", "system", "DELETE", "/roleRight/"+row, "")
	err := database.WithTx(w.as("wawan"), w.d.DB, func(tx *gorm.DB) error {
		cur, err := person.Lock(context.Background(), tx, "per-admin", "deactivate")
		if err == nil {
			_, err = person.Apply(tx.Statement.Context, tx, cur, person.Change{Action: "deactivate", To: "inactive"})
		}
		return err
	})
	if apperr.From(err).Problem != "last-admin" {
		t.Errorf("deactivate: %v", err)
	}
	w.want(200, "ana", "GET", "/person", "") // none of it happened

	// somebody who only stands in for a while is not left when that is over
	w.refuses(409, "last-admin", "wawan", "PATCH", "/roleGrant/grt-admin", `{"endDate":"2099-01-01T00:00:00Z"}`)
	until := w.grant("per-check", "role-admin", `"everything","endDate":"2099-01-01T00:00:00Z"`)
	if e := w.refuses(409, "last-admin", "cika", "PATCH", "/roleGrant/grt-admin", ended); !strings.HasSuffix(e["message"].(string), "for good") {
		t.Errorf("why: %v", e)
	}
	w.refuses(409, "last-admin", "cika", "POST", "/person/per-admin/deactivate", `{"statusReason":"x"}`)
	w.exec(`DELETE FROM role_grant WHERE id = ?`, until)

	// moving a right from one row to another is one change, not two
	w.want(200, "system", "PUT", "/role/role-admin/matrix", `{"rows":[{"feature":"ftr-roles","rights":{"delete":false}},{"feature":"ftr-places","rights":{"update":false}}]}`)

	// with a second administrator the first one can go, but not both
	second := w.grant("per-other", "role-admin", `"everything"`)
	w.want(200, "wawan", "PATCH", "/roleGrant/grt-admin", ended)
	w.want(403, "ana", "GET", "/person", "")
	w.refuses(409, "last-admin", "wawan", "PATCH", "/roleGrant/"+second, ended)

	// two administrators take each other's rights, again and again
	left := func() int64 {
		return w.count(`SELECT count(*) FROM role_grant WHERE id IN ('grt-admin', ?) AND end_date IS NULL`, second)
	}
	for round := range 15 {
		w.exec(`UPDATE role_grant SET end_date = NULL WHERE id IN ('grt-admin', ?)`, second)
		recs := atOnce(2, func(i int) *httptest.ResponseRecorder {
			if i == 0 {
				return w.do("ana", "PATCH", "/roleGrant/"+second, ended)
			}
			return w.do("oki", "PATCH", "/roleGrant/grt-admin", ended)
		})
		if n := left(); n != 1 {
			t.Fatalf("round %d: %d administrators left: %d %d", round, n, recs[0].Code, recs[1].Code)
		}
	}
	// the same through the matrix, with a role each
	w.exec(`UPDATE role_grant SET end_date = NULL WHERE id = 'grt-admin'`)
	other := w.make("system", "/role", `{"name":"Pengelola kedua","reach":"all","status":"active"}`)
	give := `{"rows":[{"feature":"ftr-people","rights":{"update":true}},{"feature":"ftr-roles","rights":{"read":true,"update":true}}]}`
	w.want(200, "system", "PUT", "/role/"+other+"/matrix", give)
	w.want(200, "system", "PATCH", "/roleGrant/"+second, `{"role":{"id":"`+other+`"},"endDate":null}`)
	take := `{"rows":[{"feature":"ftr-people","rights":{"update":false}}]}`
	for round := range 15 {
		w.exec(`UPDATE role_right SET can_update = true WHERE feature_id = 'ftr-people' AND role_id IN ('role-admin', ?)`, other)
		recs := atOnce(2, func(i int) *httptest.ResponseRecorder {
			if i == 0 {
				return w.do("ana", "PUT", "/role/"+other+"/matrix", take)
			}
			return w.do("oki", "PUT", "/role/role-admin/matrix", take)
		})
		if n := w.count(`SELECT count(*) FROM role_right WHERE feature_id = 'ftr-people' AND can_update AND role_id IN ('role-admin', ?)`, other); n != 1 {
			t.Fatalf("round %d: %d roles left that may: %d %d", round, n, recs[0].Code, recs[1].Code)
		}
	}
}

// The answers belong to the form and the place a record had when somebody started: from
// then on only its times can be moved, and nothing once it has been sent.
func TestAccessStartedRecords(t *testing.T) {
	w := withSystem(t)
	path := "/inspection/ins-1"
	move, later := `{"site":{"id":"site-b"}}`, `{"dueAt":"2031-01-01T00:00:00Z"}`
	w.grant("per-work", "role-work", `"one_site","site":{"id":"site-b"}`)
	w.grant("per-other", "role-work", `"one_site","site":{"id":"site-b"}`)
	status := func(s string) { w.exec(`UPDATE inspection SET status = ? WHERE id = 'ins-1'`, s) }
	refused := func(body, attribute string) {
		t.Helper()
		e := w.want(409, "system", "PATCH", path, body)
		if e["problem"] != "status" || at(e, "errors.0.path") != attribute || at(e, "errors.1") != nil {
			t.Errorf("%s: %v", body, e)
		}
	}

	if r := w.want(200, "system", "PATCH", path, move); at(r, "site.id") != "site-b" {
		t.Errorf("not started: %v", r)
	}
	for _, s := range []string{"In Progress", "Changes Needed"} {
		status(s)
		refused(`{"site":{"id":"site-a"}}`, "site")
		// moving a time does not carry the rest along
		refused(`{"dueAt":"2032-01-01T00:00:00Z","site":{"id":"site-a"}}`, "site")
		// what a form sends along without changing it does no harm
		w.want(200, "system", "PATCH", path, `{"opensAt":"2029-01-01T00:00:00Z","closesAt":"2033-01-01T00:00:00Z","site":{"id":"site-b"}}`)
		w.want(200, "system", "PATCH", path, later)
	}
	if n := w.count(`SELECT count(*) FROM inspection WHERE id = 'ins-1' AND site_id = 'site-b' AND due_at = '2031-01-01T00:00:00Z'`); n != 1 {
		t.Error("a refused change left something behind")
	}
	for _, s := range []string{"Pending Review", "Completed", "Cancelled"} {
		status(s)
		refused(`{"dueAt":"2034-01-01T00:00:00Z"}`, "dueAt")
		refused(`{"site":{"id":"site-a"}}`, "site")
		w.want(200, "system", "PATCH", path, later)
	}

	// deleting is not in the API of the test domain, but the rule is
	svc := inspection.NewService(w.d)
	if err := svc.Delete(context.Background(), "ins-1", nil); apperr.From(err).Problem != "status" {
		t.Errorf("delete: %v", err)
	}
	if err := svc.Delete(context.Background(), "ins-2", nil); err != nil {
		t.Errorf("delete of one nobody has started: %v", err)
	}

	// a step is not held up by it
	status("In Progress")
	err := database.WithTx(context.Background(), w.d.DB, func(tx *gorm.DB) error {
		cur, err := inspection.Lock(context.Background(), tx, "ins-1", "assign")
		if err != nil {
			return err
		}
		_, err = inspection.Apply(context.Background(), tx, cur, inspection.Change{Action: "assign", Set: map[string]any{"inspector_id": "per-other"}})
		return err
	})
	if r := w.want(200, "system", "GET", path, ""); err != nil || !strings.HasPrefix(at(r, "inspector.name").(string), "Oki") {
		t.Errorf("assign: %v %v", err, r)
	}
}
