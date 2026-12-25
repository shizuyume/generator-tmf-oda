//go:build integration

package app

import (
	"fmt"
	"slices"
	"strings"
	"testing"
)

// offered are the ids of what can be chosen for a reference: `inspection.create.room` among
// the rooms, next to pairs of what else is known.
func (w *world) offered(login, collection, what string, with ...string) string {
	w.t.Helper()
	query := "/" + collection + "?choiceFor=" + what
	for i := 0; i+1 < len(with); i += 2 {
		query += "&choiceWith." + with[i] + "=" + with[i+1]
	}
	found := strings.Fields(ids(w.want(200, login, "GET", query, "")))
	slices.Sort(found)
	return strings.Join(found, " ")
}

// at a site, with other attributes as JSON.
func inspectWith(site, more string) string {
	return strings.TrimSuffix(inspect(site, ""), "}") + "," + more + "}"
}

// What is chosen has to go with what else the record refers to, whichever of them changes.
func TestChoiceGoesWithOthers(t *testing.T) {
	w := people(t)
	room := func(id string) string { return `"room":{"id":"` + id + `"}` }
	check(t, "a room somewhere else", problems(w.want(422, "ana", "POST", "/inspection", inspectWith("site-a", room("room-b1")))), "room choice")
	made := w.make("ana", "/inspection", inspectWith("site-a", room("room-a1")))
	p := "/inspection/" + made
	check(t, "the site moves", problems(w.want(422, "ana", "PATCH", p, `{"site":{"id":"site-b"}}`)), "room choice")
	check(t, "so does the room", problems(w.want(422, "ana", "PATCH", p, `{`+room("room-b1")+`}`)), "room choice")
	check(t, "nothing is left of it", w.count(`SELECT count(*) FROM inspection WHERE id = ? AND site_id = 'site-a' AND room_id = 'room-a1' AND row_version = 0`, made), 1)
	w.want(200, "ana", "PATCH", p, `{"site":{"id":"site-b"},`+room("room-b1")+`}`)
	w.want(200, "ana", "PATCH", p, `{"site":{"id":"site-a"},"room":null}`)

	// a room that has moved is where it is: what was chosen before is no question
	w.want(200, "ana", "PATCH", p, `{`+room("room-a2")+`}`)
	w.want(200, "ana", "PATCH", "/room/room-a2", `{"site":{"id":"site-c"}}`)
	w.want(200, "ana", "PATCH", p, `{"dueAt":"2031-01-01T00:00:00Z",`+room("room-a2")+`}`)

	check(t, "what is offered", []string{w.offered("ana", "room", "inspection.create.room", "site", "site-a"), w.offered("ana", "room", "inspection.create.room", "site", "site-b"), w.offered("ana", "room", "inspection.create.room")},
		[]string{"room-a1", "room-b1", "room-a1 room-a2 room-b1"})
	check(t, "nothing is there", w.offered("ana", "room", "inspection.create.room", "site", "nowhere"), "")
}

// The same for a step, and for a copy.
func TestChoiceInSteps(t *testing.T) {
	w := people(t)
	const p = "/placement/plc-work"
	w.want(200, "ana", "POST", p+"/move", `{"room":{"id":"room-a1"}}`)
	check(t, "moved without the room", problems(w.want(422, "ana", "POST", p+"/move", `{"site":{"id":"site-b"}}`)), "room choice")
	check(t, "copied without it", problems(w.want(422, "ana", "POST", p+"/repeat", `{"startDate":"2026-12-01","site":{"id":"site-b"}}`)), "room choice")
	check(t, "nothing is left of it", []any{w.count(`SELECT count(*) FROM placement`), w.count(`SELECT count(*) FROM placement WHERE id = 'plc-work' AND site_id = 'site-a' AND row_version = 1`)}, []any{2, 1})
	w.want(200, "ana", "POST", p+"/move", `{"site":{"id":"site-b"},"room":{"id":"room-b1"}}`)
	w.want(200, "ana", "POST", p+"/move", `{"site":{"id":"site-a"},"room":null}`)
	check(t, "offered to a step", w.offered("ana", "room", "placement.move.room", "site", "site-b"), "room-b1")
}

// Some can no longer be chosen by what they are like, or by when they count.
func TestChoiceOfWhatCounts(t *testing.T) {
	w := people(t)
	sites := func() string { return w.offered("ana", "site", "inspection.create.site") }
	w.exec(`UPDATE site SET closed_on = '2026-01-02' WHERE id = 'site-b'`)
	w.exec(`UPDATE site SET closed_on = to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') WHERE id = 'site-a'`)
	check(t, "the last day counts", sites(), "site-a site-c")
	check(t, "closed", problems(w.want(422, "ana", "POST", "/inspection", inspect("site-b", ""))), "site choice")
	w.want(200, "ana", "PATCH", "/inspection/ins-2", `{"dueAt":"2031-01-01T00:00:00Z","site":{"id":"site-b"}}`)
	check(t, "in any other list", ids(w.want(200, "ana", "GET", "/site", "")), "site-a site-b site-c")

	check(t, "a sheet in use", w.offered("ana", "sheetVersion", "inspection.create.sheetVersion"), "ver-door-1")
	w.exec(`UPDATE sheet SET status = 'inactive'`)
	check(t, "and one that is not", w.offered("ana", "sheetVersion", "inspection.create.sheetVersion"), "")
	check(t, "of a sheet that is not in use", problems(w.want(422, "ana", "POST", "/inspection", inspect("site-a", ""))), "sheetVersion choice")
	w.want(200, "ana", "PATCH", "/inspection/ins-1", `{"site":{"id":"site-a"},"dueAt":"2031-01-01T00:00:00Z"}`)
}

// Somebody can be chosen for what other records say about them.
func TestChoiceOfWhoHas(t *testing.T) {
	w := people(t)
	contact := func(site string) string { return w.offered("ana", "person", "inspection.create.contact", "site", site) }
	check(t, "who is placed in the region", []string{contact("site-a"), contact("site-b"), contact("site-c"), w.offered("ana", "person", "inspection.create.contact")}, []string{"per-work", "per-work", "", "per-work"})
	check(t, "somebody else", problems(w.want(422, "ana", "POST", "/inspection", inspectWith("site-a", `"contact":{"id":"per-other"}`))), "contact choice")
	made := w.make("ana", "/inspection", inspectWith("site-a", `"contact":{"id":"per-work"}`))
	w.want(200, "ana", "PATCH", "/inspection/"+made, `{"site":{"id":"site-b"}}`)
	check(t, "to where nobody is", problems(w.want(422, "ana", "PATCH", "/inspection/"+made, `{"site":{"id":"site-c"}}`)), "contact choice")
	for _, sql := range []string{`UPDATE placement SET end_date = '2026-01-02'`, `UPDATE placement SET end_date = NULL, start_date = '2099-01-01'`, `UPDATE placement SET start_date = '2026-01-01', deleted_at = now()`} {
		w.exec(sql)
		check(t, sql, contact("site-a"), "")
	}
	w.want(200, "ana", "PATCH", "/inspection/"+made, `{"dueAt":"2031-01-01T00:00:00Z"}`)
}

// Only the places the caller reaches are offered, and a refusal says which attribute it is about.
func TestChoiceWithinReach(t *testing.T) {
	w := withSystem(t)
	cleaning := w.cleaning()
	beyond := func(login, method, path, body string) string {
		return problems(w.refuses(403, "place", login, method, path, body))
	}
	about := func(sheet, site, who string) string {
		return strings.Replace(inspect(site, who), "ver-door-1", sheet, 1)
	}

	// cika makes inspections in the west, about safety
	check(t, "sites", []string{w.offered("cika", "site", "inspection.create.site"), w.offered("cika", "site", "inspection.create.site", "sheetVersion", "ver-door-1"), w.offered("cika", "site", "inspection.create.site", "sheetVersion", cleaning)},
		[]string{"site-a site-b", "site-a site-b", ""})
	check(t, "sheets", []string{w.offered("cika", "sheetVersion", "inspection.create.sheetVersion"), w.offered("cika", "sheetVersion", "inspection.create.sheetVersion", "site", "site-c")}, []string{"ver-door-1", ""})
	check(t, "everybody else", []string{w.offered("ana", "site", "inspection.create.site"), w.offered("system", "site", "inspection.create.site")}, []string{"site-a site-b site-c", "site-a site-b site-c"})
	check(t, "the place", beyond("cika", "POST", "/inspection", about("ver-door-1", "site-c", "")), "site place")
	check(t, "the kind", beyond("cika", "POST", "/inspection", about(cleaning, "site-a", "")), "sheetVersion place")
	check(t, "both", beyond("cika", "POST", "/inspection", about(cleaning, "site-c", "")), "site place")
	check(t, "moved", beyond("cika", "PATCH", "/inspection/ins-1", `{"site":{"id":"site-c"}}`), "site place")
	check(t, "by a step", beyond("cika", "POST", "/placement/plc-work/move", `{"site":{"id":"site-c"}}`), "site place")

	// for a role that is about one's own work, whose it is counts as well
	w.want(200, "ana", "PUT", "/role/role-work/matrix", `{"rows":[{"feature":"ftr-plan","rights":{"read":true,"create":true}},{"feature":"ftr-places","rights":{"read":true}}]}`)
	check(t, "one's own", []string{w.offered("wawan", "site", "inspection.create.site"), w.offered("wawan", "site", "inspection.create.site", "inspector", "per-work"), w.offered("wawan", "site", "inspection.create.site", "inspector", "per-other")},
		[]string{"site-a", "site-a", ""})
	check(t, "somebody else's", beyond("wawan", "POST", "/inspection", inspect("site-a", "per-other")), "inspector place")
	check(t, "nobody's", beyond("wawan", "POST", "/inspection", inspect("site-a", "")), "inspector place")
	w.want(201, "wawan", "POST", "/inspection", inspect("site-a", "per-work"))
}

// Whoever is offered can do the work, and whoever is not cannot: the same answer as on saving.
func TestChoiceOfWhoIsAble(t *testing.T) {
	w := people(t).checked()
	check(t, "oki no longer works in the east", w.offered("ana", "person", "inspection.create.inspector", "site", "site-c"), "")
	check(t, "and is not given work there", problems(w.want(422, "ana", "POST", "/inspection", inspect("site-c", "per-other"))), "inspector able")
	w.exec(`UPDATE placement SET end_date = NULL WHERE person_id = 'per-other'`)
	cleaning := w.cleaning()
	w.grant("per-check", "role-admin", `"one_site","site":{"id":"site-c"}`) // everything, wherever it is given, but for the work itself
	w.make("ana", "/roleGrantTopic", `{"roleGrant":{"id":"grt-work"},"topic":{"id":"top-safety"}}`)
	w.want(200, "ana", "PUT", "/role/role-check/matrix", `{"rows":[{"feature":"ftr-work","rights":{"read":true,"update":true}}]}`) // scoped: the west, about safety
	people := []string{"per-admin", "per-check", "per-other", "per-work"}
	differ := 0
	for _, sheet := range []string{"ver-door-1", cleaning} {
		for _, site := range []string{"site-a", "site-b", "site-c"} {
			offered := strings.Fields(w.offered("ana", "person", "inspection.create.inspector", "sheetVersion", sheet, "site", site))
			var able []string
			for _, who := range people {
				rec := w.do("ana", "POST", "/inspection", strings.Replace(inspect(site, who), "ver-door-1", sheet, 1))
				if rec.Code == 201 {
					able = append(able, who)
				} else if got := problems(object(rec)); got != "inspector able" {
					t.Errorf("%s %s %s: %d %s", sheet, site, who, rec.Code, got)
				}
			}
			check(t, sheet+" at "+site, offered, able)
			if len(able) > 0 && len(able) < len(people) {
				differ++
			}
		}
	}
	if differ < 3 {
		t.Errorf("only %d places where some can and others cannot", differ)
	}
	check(t, "as far as it is known", []string{w.offered("ana", "person", "inspection.create.inspector"), w.offered("ana", "person", "inspection.create.inspector", "site", "site-c")}, []string{"per-check per-other per-work", "per-other"})
	check(t, "for a step", w.offered("ana", "person", "inspection.assign.inspector", "site", "site-c", "sheetVersion", "ver-door-1"), "per-other")
	w.want(200, "ana", "POST", "/person/per-other/deactivate", `{"statusReason":"Pindah"}`)
	check(t, "not active any more", w.offered("ana", "person", "inspection.create.inspector", "site", "site-c"), "")
}

// It is a list like any other: with its own filters and pages, for who may read it, and who
// may do what it is for.
func TestChoiceIsAList(t *testing.T) {
	w := people(t)
	const rooms = "/room?choiceFor=inspection.create.room&choiceWith.site=site-a"
	w.sees("ana", rooms, "room-a1 room-a2")
	w.sees("ana", rooms+"&name=gud", "room-a2")
	w.sees("ana", rooms+"&filter="+strings.ReplaceAll(`$[?(@.id=='room-b1')]`, " ", "%20"), "")
	rec := w.do("ana", "GET", rooms+"&limit=1&fields=name", "")
	check(t, "a page", []any{rec.Code, rec.Header().Get("X-Total-Count")}, []any{200, 2})
	w.want(403, "wawan", "GET", rooms, "") // may not see rooms
	w.want(200, "ana", "PUT", "/role/role-work/matrix", `{"rows":[{"feature":"ftr-places","rights":{"read":true}}]}`)
	w.want(200, "wawan", "GET", "/room", "")
	w.want(403, "wawan", "GET", rooms, "")                                     // may see them, and make no inspections
	w.want(400, "ana", "GET", "/person?choiceFor=roleGrant.create.person", "") // anybody can be chosen there
	for _, wrong := range []string{"x", "inspection.create", "inspection.create.site", "inspection.create.room.x", "nothing.create.room", "."} {
		w.want(400, "ana", "GET", "/room?choiceFor="+wrong, "")
	}
	w.want(403, "ana", "GET", "/room?choiceFor=inspection.fly.room", "")
	w.want(200, "ana", "GET", rooms+"&choiceWith.nothing=1&choiceWith.=2", "")
	for _, odd := range []string{"%27%20OR%201=1--", "%3F", strings.Repeat("x", 300)} {
		check(t, fmt.Sprintf("site %.12s", odd), ids(w.want(200, "ana", "GET", "/room?choiceFor=inspection.create.room&choiceWith.site="+odd, "")), "")
	}
}
