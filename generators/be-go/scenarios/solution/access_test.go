//go:build integration

package app

import (
	"context"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"example.com/golden/demo/internal/platform/config"
	"example.com/golden/demo/internal/platform/entry"
)

// Rights over every component, in the one matrix of the component that keeps the people (04-portal-induk.md, T6):
// check has the people and share is an API of TM Forum. ana is the only administrator, cika has the role that
// identity.grants gives something, and wawan has one that it says nothing about.

const (
	shares    = sharesPath + "/partyRevSharingAlgorithm"
	sharePage = "share-partyRevSharingAlgorithm"
	aShare    = `{"@type":"PartyRevSharingAlgorithm","name":"Rights","status":"Active"}`
)

// remembered is how long the front door goes on with what it knows about somebody, where it is a process of its own.
const remembered = 5 * time.Second

// may gives what the matrix has for a role, as an administrator sets it.
func (v *visitor) may(role, rights string) map[string]any {
	v.h.t.Helper()
	return v.want(200, "PUT", peoplesPath+"/role/"+role+"/matrix", `{"rows":[{"feature":"`+sharePage+`","rights":`+rights+`}]}`)
}

// soon asks until the answer is the one that is wanted: at once in one process, else when the door has forgotten.
func (v *visitor) soon(status int, method, path, body string) {
	v.h.t.Helper()
	apart := len(v.h.procs) > 1
	for end := time.Now().Add(remembered + 2*time.Second); ; time.Sleep(200 * time.Millisecond) {
		got, out, _ := v.ask(method, path, body)
		if got == status {
			return
		}
		if !apart || time.Now().After(end) {
			v.h.t.Fatalf("%s %s: got %d %v, want %d", method, path, got, out, status)
		}
	}
}

func rowOf(t *testing.T, matrix map[string]any, feature string) map[string]any {
	t.Helper()
	list, _ := matrix["rows"].([]any)
	for _, r := range list {
		if row, _ := r.(map[string]any); row["feature"] == feature {
			return row
		}
	}
	t.Fatalf("%s is not in %v", feature, matrix)
	return nil
}

func allowed(answer map[string]any, component, collection string) string {
	components, _ := answer["components"].(map[string]any)
	collections, _ := components[component].(map[string]any)
	list, ok := collections[collection].([]any)
	if !ok {
		return "not said"
	}
	var out []string
	for _, a := range list {
		out = append(out, a.(string))
	}
	return strings.Join(out, " ")
}

func TestRightsOverEveryComponent(t *testing.T) {
	inBothShapes(t, nil, func(t *testing.T, h *house) {
		db := people(t)
		ana, cika, wawan := h.visitor().signIn("ana"), h.visitor().signIn("cika"), h.visitor().signIn("wawan")

		// what they may do everywhere is with who they are, also where that is nothing
		const collection = "partyRevSharingAlgorithm"
		access := ana.want(200, "GET", peoplesPath+"/access", "")
		if got := allowed(access, "share", collection); got != "list read create update delete" {
			t.Errorf("the only administrator may %q", got)
		}
		if a, b := allowed(access, "check", "person"), access["permissions"].(map[string]any)["person"].([]any); a == "" || len(strings.Fields(a)) != len(b) {
			t.Errorf("her rights over people: %q and %v", a, b)
		}
		access = cika.want(200, "GET", peoplesPath+"/access", "")
		if got := allowed(access, "share", collection) + "|" + allowed(access, "note", "note") + "|" + allowed(access, "split", collection); got != "list read create|list|" {
			t.Errorf("identity.grants gives %q", got)
		}
		if ids, _ := access["roleIds"].([]any); len(ids) != 2 {
			t.Errorf("got %v", access["roleIds"])
		}
		access = wawan.want(200, "GET", peoplesPath+"/access", "")
		if got := allowed(access, "share", collection) + "|" + allowed(access, "note", "note"); got != "|" {
			t.Errorf("somebody without rights: %q", got)
		}

		// each component decides by them
		if got := wawan.want(403, "GET", shares, ""); got["@type"] != "Error" {
			t.Errorf("got %v", got)
		}
		wawan.want(403, "POST", shares, aShare)
		cika.want(200, "GET", shares, "")
		cika.want(403, "GET", "/api/split/v1/partyRevSharingAlgorithm", "")
		made := cika.want(201, "POST", shares, aShare)
		cika.want(403, "DELETE", shares+"/"+made["id"].(string), "")
		ana.want(204, "DELETE", shares+"/"+made["id"].(string), "")

		// given and taken away
		matrix := ana.want(200, "GET", peoplesPath+"/role/role-work/matrix", "")
		row := rowOf(t, matrix, sharePage)
		if rights := row["rights"].(map[string]any); row["group"] != "Bagi hasil" || len(rights) != 4 || rights["read"] != false {
			t.Errorf("got %v", row)
		}
		ana.may("role-work", `{"read":true}`)
		wawan.soon(200, "GET", shares, "")
		wawan.want(403, "POST", shares, aShare)
		ana.may("role-work", `{"read":false}`)
		wawan.soon(403, "GET", shares, "")
		ana.may("role-check", `{"read":false,"create":false}`)
		cika.soon(403, "GET", shares, "")
		if got := ana.want(403, "PUT", peoplesPath+"/role/role-admin/matrix", `{"rows":[{"feature":"`+sharePage+`","rights":{"read":false}}]}`); got["problem"] != "own-access" {
			t.Errorf("nobody changes their own rights: got %v", got)
		}
		wawan.want(403, "PUT", peoplesPath+"/role/role-work/matrix", `{"rows":[{"feature":"`+sharePage+`","rights":{"read":true}}]}`)

		// what an administrator has done stays, however often the application starts
		before := rows(t, db, `SELECT role_id || ' ' || feature_id || ' ' || coalesce(can_read::text, '-') FROM check_role_right ORDER BY 1`)
		starts(t, 1)
		if after := rows(t, db, `SELECT role_id || ' ' || feature_id || ' ' || coalesce(can_read::text, '-') FROM check_role_right ORDER BY 1`); !slices.Equal(before, after) {
			t.Errorf("starting again changed\n%v\ninto\n%v", before, after)
		}
		cika.want(403, "GET", shares, "")
		if n := rows(t, db, `SELECT count(*)::text FROM check_audit_entry WHERE object_key = ? AND action = 'create'`, sharePage); n[0] != "1" {
			t.Errorf("the audit log tells %s times of the new page", n[0])
		}
	})
}

// starts does what comes before the first request, in so many processes at once.
func starts(t *testing.T, processes int) {
	t.Helper()
	cfg := processOf(t, "again", "", 4000, map[string]string{"AUTH_MODE": "password", "DB_MAX_OPEN": "2", "DB_MAX_IDLE": "1"})
	var all sync.WaitGroup
	for range processes {
		all.Go(func() {
			if err := prepared(cfg); err != nil {
				t.Error(err)
			}
		})
	}
	all.Wait()
}

func prepared(cfg *config.Config) error {
	quiet := slog.New(slog.DiscardHandler)
	db, err := openDB(context.Background(), cfg, quiet)
	if err != nil {
		return err
	}
	defer closeDB(db)
	return prepare(context.Background(), cfg, deps(cfg, db, quiet, nil))
}

func TestNewPages(t *testing.T) {
	empty(t)
	cfg := processOf(t, "all", "", 4000, map[string]string{"AUTH_MODE": "password", "SEED_PASSWORD": password, "DB_MAX_OPEN": "4", "DB_MAX_IDLE": "1"})
	if err := migrateUp(cfg); err != nil {
		t.Fatal(err)
	}
	db := people(t)
	const pagesThere = `SELECT id FROM check_feature WHERE id NOT LIKE 'ftr-%' ORDER BY created_date, id`
	const given = `SELECT role_id || ' ' || feature_id FROM check_role_right WHERE feature_id NOT LIKE 'ftr-%' ORDER BY 1`
	want := []string{sharePage, "split-partyRevSharingAlgorithm", "buy-supplier", "buy-purchaseOrder", "depot-item", "depot-delivery", "depot-pick", "depot-movement", "note-note"}
	keeper := []string{"role-admin buy-purchaseOrder", "role-admin buy-supplier", "role-admin depot-delivery", "role-admin depot-item", "role-admin depot-movement", "role-admin depot-pick", "role-admin note-note", "role-admin " + sharePage, "role-admin split-partyRevSharingAlgorithm"}

	// without anybody to give them to they wait, so that the examples can still come
	starts(t, 1)
	if got := rows(t, db, pagesThere); len(got) != 0 {
		t.Errorf("before there are roles: %v", got)
	}
	if err := runSeed(context.Background(), cfg, slog.New(slog.DiscardHandler), false); err != nil {
		t.Fatal(err)
	}
	everything := append(slices.Clone(keeper), "role-check note-note", "role-check "+sharePage)
	if got := rows(t, db, pagesThere); !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
	if got := rows(t, db, given); !slices.Equal(got, everything) {
		t.Errorf("got %v, want %v", got, everything)
	}

	// several processes that start at once
	forget := func() {
		run(t, db, `DELETE FROM check_role_right WHERE feature_id NOT LIKE 'ftr-%'`)
		run(t, db, `DELETE FROM check_feature WHERE id NOT LIKE 'ftr-%'`)
		run(t, db, `DELETE FROM check_audit_entry`)
	}
	forget()
	starts(t, 6)
	if got := rows(t, db, given); !slices.Equal(got, everything) {
		t.Errorf("six at once: got %v, want %v", got, everything)
	}
	if n := rows(t, db, `SELECT count(*)::text FROM check_audit_entry WHERE object_type = 'feature'`); n[0] != strconv.Itoa(len(want)) {
		t.Errorf("six at once: the audit log tells of %s new pages", n[0])
	}

	// a component that comes later: the only administrator gets it, nobody else gets again what was taken away
	run(t, db, `DELETE FROM check_role_right WHERE role_id = 'role-check' AND feature_id = ?`, sharePage)
	run(t, db, `DELETE FROM check_role_right WHERE feature_id = 'note-note'`)
	run(t, db, `DELETE FROM check_feature WHERE id = 'note-note'`)
	starts(t, 1)
	if got, want := rows(t, db, given), append(slices.Clone(keeper), "role-check note-note"); !slices.Equal(got, want) {
		t.Errorf("a new component: got %v, want %v", got, want)
	}

	// no role has all of it: the pages are there, and who gets them is for people to decide
	forget()
	run(t, db, `UPDATE check_role_right SET role_id = 'role-check' WHERE role_id = 'role-admin' AND feature_id = 'ftr-roles'`)
	starts(t, 1)
	if got := rows(t, db, given); !slices.Equal(got, []string{"role-check note-note", "role-check " + sharePage}) {
		t.Errorf("two halves of an administrator: got %v", got)
	}

	// a role that is not in use gets nothing
	forget()
	run(t, db, `UPDATE check_role_right SET role_id = 'role-admin' WHERE role_id = 'role-check' AND feature_id = 'ftr-roles'`)
	run(t, db, `UPDATE check_role SET status = 'inactive' WHERE id = 'role-admin'`)
	starts(t, 1)
	if got := rows(t, db, pagesThere); len(got) != 0 {
		t.Errorf("an administrator who is not in use: got %v", got)
	}
}

// Who there is: kontrak/access.example.json.
func TestWhoThereIs(t *testing.T) {
	inBothShapes(t, nil, func(t *testing.T, h *house) {
		db := people(t)
		run(t, db, `INSERT INTO check_person (id, name, login, status) VALUES ('per-gone', 'Cika Lama', 'cika2', 'inactive'), ('per-odd', '100%_Cik', 'odd', 'active')`)
		wawan := h.visitor().signIn("wawan")
		at := peoplesPath + "/access/person"
		names := func(got map[string]any) string {
			var out []string
			for _, p := range got["list"].([]any) {
				person := p.(map[string]any)
				detail, _ := person["detail"].(string)
				out = append(out, person["id"].(string)+"/"+person["name"].(string)+"/"+detail)
			}
			return strings.Join(out, ", ")
		}
		if got := names(wawan.want(200, "GET", at+"?q=CIK", "")); got != "per-odd/100%_Cik/, per-check/Cika Pemeriksa/Pemeriksa, Petugas" {
			t.Errorf("got %s", got)
		}
		if got := names(wawan.want(200, "GET", at+"?q="+url.QueryEscape("%_"), "")); got != "per-odd/100%_Cik/" {
			t.Errorf("%s: these are letters like others: got %s", "%_", got)
		}
		if got := names(wawan.want(200, "GET", at+"?id=per-other", "")); got != "per-other/Oki Petugas/Petugas" { // the grant that ended does not count
			t.Errorf("got %s", got)
		}
		if got := wawan.want(200, "GET", at+"?id=per-gone", ""); len(got["list"].([]any)) != 0 {
			t.Errorf("got %v", got)
		}
		for _, q := range []string{"", "?q=c", "?q=%20c%20", "?q=cika&id=per-work"} {
			if got := wawan.want(400, "GET", at+q, ""); got["problem"] != "input" {
				t.Errorf("%q: got %v", q, got)
			}
		}
		// who has which role is for the orchestrator
		wawan.want(403, "GET", at+"?role=role-work", "")
		wawan.want(403, "GET", at+"?role=role-work&q=cika", "")
		wawan.want(403, "GET", peoplesPath+"/access/role", "")
		h.visitor().want(401, "GET", at+"?q=cika", "")
		h.visitor().want(401, "GET", peoplesPath+"/access/role", "")

		// as the orchestrator, of another process
		home := h.procs["check"]
		if home == nil {
			home = h.procs["all"]
		}
		asked := func(path string) map[string]any {
			r, _ := http.NewRequestWithContext(entry.Inside(context.Background()), "GET", home.url+peoplesPath+path, nil)
			if err := entry.Sign(r, entry.Config{Application: application, Secret: secret}); err != nil {
				t.Fatal(err)
			}
			// past the door, as from another process: in one process the door is that one, and takes the token away
			v := &visitor{h: &house{t: t, url: home.url}, Client: http.DefaultClient}
			return v.want(200, "GET", peoplesPath+path, "", "Authorization", r.Header.Get("Authorization"))
		}
		if len(h.procs) > 1 {
			if got := names(asked("/access/person?role=role-work")); got != "per-check/Cika Pemeriksa/Pemeriksa, Petugas, per-other/Oki Petugas/Petugas, per-work/Wawan Petugas/Petugas" {
				t.Errorf("got %s", got)
			}
			roles := asked("/access/role")["list"].([]any)
			first, _ := roles[0].(map[string]any)
			if len(roles) != 3 || first["id"] != "role-admin" || first["title"] != "Administrator" || first["people"] != float64(1) {
				t.Errorf("got %v", roles)
			}
		}
	})
}
