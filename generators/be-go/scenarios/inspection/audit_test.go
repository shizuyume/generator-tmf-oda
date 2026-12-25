//go:build integration

package app

import (
	"fmt"
	"strings"
	"testing"
)

// logged are the changes of the last entry about a record: "name: a → b".
func (w *world) logged(key string) string {
	w.t.Helper()
	list := w.want(200, "ana", "GET", "/auditEntry?limit=1&sort=-occurredAt&objectKey="+key, "")["list"].([]any)
	if len(list) == 0 {
		return ""
	}
	e := list[0].(map[string]any)
	out := []string{fmt.Sprintf("%v %v by %v", e["action"], e["objectName"], at(e, "actor.id"))}
	changes, _ := e["change"].([]any)
	for _, c := range changes {
		m := c.(map[string]any)
		out = append(out, fmt.Sprintf("%v: %v → %v", m["attribute"], m["oldValue"], m["newValue"]))
	}
	return strings.Join(out, "\n")
}

func TestAudit(t *testing.T) {
	w := people(t)
	if err := w.d.DB.Exec(`DELETE FROM audit_entry_change; DELETE FROM audit_entry`).Error; err != nil {
		t.Fatal(err)
	}
	site := w.want(201, "ana", "POST", "/site", `{"name":"Gedung D","opens":"08:00","region":{"id":"reg-west"}}`)["id"].(string)
	check(t, "created", w.logged(site), "create Gedung D by per-admin\nname: <nil> → Gedung D\nJam buka: <nil> → 08:00\nregion: <nil> → Barat")
	w.want(200, "ana", "PATCH", "/site/"+site, `{"name":"Gedung E","opens":null,"region":{"id":"reg-east"}}`)
	check(t, "changed", w.logged(site), "update Gedung E by per-admin\nname: Gedung D → Gedung E\nJam buka: 08:00 → <nil>\nregion: Barat → Timur")
	w.want(200, "ana", "PATCH", "/site/"+site, `{"name":"Gedung E"}`)
	check(t, "nothing changed", w.count(`SELECT count(*) FROM audit_entry WHERE object_key = ?`, site), 2)
	w.want(204, "ana", "DELETE", "/site/"+site, "")
	check(t, "deleted", strings.HasPrefix(w.logged(site), "delete Gedung E by per-admin"), true)

	w.want(200, "ana", "POST", "/person/per-other/deactivate", `{"statusReason":"Pindah"}`)
	check(t, "an action", w.logged("per-other"), "deactivate Oki Petugas by per-admin\nstatus: Aktif → Nonaktif\nAlasan: <nil> → Pindah")
	check(t, "why", w.count(`SELECT count(*) FROM audit_entry WHERE action = 'deactivate' AND reason = 'Pindah'`), 1)

	// of a list only what is different
	draft := w.draft()
	w.want(200, "ana", "PATCH", draft, `{"section":[{"code":"pintu","name":"Pintu darurat"},{"code":"penutup","name":"Penutup"}]}`)
	check(t, "a list", w.logged(strings.TrimPrefix(draft, "/sheetVersion/")), "update Pintu darurat by per-admin\nBagian: Kode: pintu, Nama: Pintu → Kode: pintu, Nama: Pintu darurat")
	w.want(200, "ana", "PATCH", draft, `{"section":[{"code":"penutup","name":"Penutup"},{"code":"pintu","name":"Pintu darurat"}]}`)
	check(t, "another order", w.logged(strings.TrimPrefix(draft, "/sheetVersion/")), "update Pintu darurat by per-admin\nBagian: Kode: pintu, Nama: Pintu darurat\nKode: penutup, Nama: Penutup → Kode: penutup, Nama: Penutup\nKode: pintu, Nama: Pintu darurat")

	// what other resources keep for themselves, and the log itself, are left out
	w.want(200, "wawan", "POST", ins+"/start", "")
	check(t, "not twice", w.count(`SELECT count(*) FROM audit_entry WHERE object_type IN ('inspectionRound', 'inspectionAnswer', 'inspectionHistory', 'auditEntry')`), 0)

	// nobody changes the log, and only who may sees it
	for _, method := range []string{"POST", "PATCH", "DELETE"} {
		rec := w.do("ana", method, "/auditEntry", "{}")
		if rec.Code != 404 && rec.Code != 405 {
			t.Errorf("%s /auditEntry: %d", method, rec.Code)
		}
	}
	w.want(403, "cika", "GET", "/auditEntry", "")
}

// A change is seen in the log, however long a text is and wherever in it something is
// different.
func TestAuditOfLongTexts(t *testing.T) {
	w := people(t)
	draft := w.draft()
	id := strings.TrimPrefix(draft, "/sheetVersion/")
	entries := func() int64 {
		return w.count(`SELECT count(*) FROM audit_entry WHERE object_key = ? AND action = 'update'`, id)
	}
	// change sends two values after each other, and returns what the log says about the second
	change := func(attribute, label, before, after string) (string, string) {
		t.Helper()
		w.want(200, "ana", "PATCH", draft, `{"`+attribute+`":`+before+`}`)
		n := entries()
		w.want(200, "ana", "PATCH", draft, `{"`+attribute+`":`+after+`}`)
		check(t, attribute+" in the log", entries(), n+1)
		_, said, _ := strings.Cut(w.logged(id), "\n"+label+": ")
		was, is, _ := strings.Cut(said, " → ")
		return was, is
	}

	text := strings.Repeat("Bawa senter dan kunci. ", 300)
	was, is := change("instruction", "instruction", `"`+text+`Kunci di pos A. `+text+`"`, `"`+text+`Kunci di pos B. `+text+`"`)
	if !strings.Contains(was, "Kunci di pos A.") || !strings.Contains(is, "Kunci di pos B.") || len(was) > 4100 || !strings.HasPrefix(was, "…") || !strings.HasSuffix(is, "…") {
		t.Errorf("a long text: %.200s … → %.200s …", was, is)
	}
	was, is = change("instruction", "instruction", `"`+text+`"`, `"`+text+`Sudah."`)
	check(t, "something at the end", []any{strings.HasSuffix(was, "kunci."), strings.HasSuffix(is, "kunci. Sudah.")}, []any{true, true})

	// an entry of a list, and the order of a long one
	field := func(label string) string {
		return `[{"code":"a","sectionCode":"pintu","type":"short_text","label":"` + strings.Repeat("sangat ", 60) + label + `"}]`
	}
	was, is = change("field", "field", field("panjang"), field("pendek"))
	check(t, "a long entry", []any{strings.HasSuffix(was, "sangat panjang"), strings.HasSuffix(is, "sangat pendek")}, []any{true, true})
	sections := make([]string, 40)
	for i := range sections {
		sections[i] = fmt.Sprintf(`{"code":"s%d","name":"Bagian nomor %d"}`, i, i)
	}
	first := strings.Join(sections, ",")
	sections[30], sections[31] = sections[31], sections[30]
	was, is = change("section", "Bagian", "["+first+"]", "["+strings.Join(sections, ",")+"]")
	check(t, "another order", []any{strings.Index(was, "nomor 30") < strings.Index(was, "nomor 31"), strings.Index(is, "nomor 31") < strings.Index(is, "nomor 30"), strings.Contains(is, "nomor 39")}, []any{true, true, true})

	// what is the same is no change, although the entries are stored anew
	n := entries()
	w.want(200, "ana", "PATCH", draft, `{"section":[`+strings.Join(sections, ",")+`],"note":"x"}`)
	check(t, "sent once more", entries(), n)
}

// People read the log who do not know the definition: what has a label goes by it, also the
// values, and inside a list.
func TestAuditInWords(t *testing.T) {
	w := people(t)
	w.want(200, "ana", "PATCH", "/roleGrant/grt-work", `{"reaches":"one_region","site":null,"region":{"id":"reg-west"}}`)
	check(t, "a value", w.logged("grt-work"), "update Wawan Petugas, Petugas, Barat by per-admin\nBerlaku untuk: Satu lokasi → Semua lokasi di satu wilayah\nsite: Gedung A → <nil>\nregion: <nil> → Barat")

	w.want(200, "ana", "PUT", "/role/role-work/matrix", `{"rows":[{"feature":"ftr-people","buttons":{"person.deactivate":true}}]}`)
	check(t, "a button", w.count(`SELECT count(*) FROM audit_entry_change WHERE attribute = 'button' AND new_value = 'action: Nonaktifkan'`), 1)

	draft := w.draft()
	w.want(200, "ana", "PATCH", draft, `{"rule":[{"code":"r1","action":"hide","targetFieldCode":"sebab"},{"code":"r2","action":"require","targetFieldCode":"foto"}]}`)
	check(t, "in a list", w.logged(strings.TrimPrefix(draft, "/sheetVersion/")), "update Pintu darurat by per-admin\nrule: code: r1, Aksi: Tampilkan, targetFieldCode: sebab → code: r1, Aksi: Sembunyikan, targetFieldCode: sebab")

	// yes and no, what was done and with what stay as they are; so does the question of a form
	changes := func(where string) int64 {
		return w.count(`SELECT count(*) FROM audit_entry e JOIN audit_entry_change c ON c.owner_id = e.id WHERE ` + where)
	}
	w.want(200, "ana", "PUT", "/role/role-check/matrix", `{"rows":[{"feature":"ftr-check","rights":{"approve":false}}]}`)
	check(t, "yes and no", changes(`e.action = 'update' AND e.object_type = 'roleRight' AND c.attribute = 'canApprove' AND c.old_value = 'true' AND c.new_value = 'false'`), 1)
	w.want(200, "wawan", "POST", ins+"/start", "")
	w.attach("wawan", ins, "foto", picture(t, "jpeg", 1), "image/jpeg")
	check(t, "a photo", changes(`e.action = 'attach' AND e.object_type = 'inspection' AND c.attribute = 'Foto pintu' AND c.new_value = 'foto.jpg'`), 1)
}

// Two records of the same name are not the same.
func TestAuditOfNamesakes(t *testing.T) {
	w := people(t).checked()
	w.exec(`UPDATE person SET name = 'Budi' WHERE id IN ('per-work', 'per-check')`)
	w.want(200, "ana", "POST", ins+"/assign", `{"inspector":{"id":"per-check"}}`)
	check(t, "assigned", w.logged("ins-1"), "assign CONTOH-1 by per-admin\ninspector: Budi (per-work) → Budi (per-check)")
	w.want(200, "ana", "PATCH", "/site/site-c", `{"name":"Gedung A"}`)
	w.grant("per-check", "role-work", `"one_site","site":{"id":"site-c"}`)
	w.want(200, "ana", "PATCH", ins, `{"site":{"id":"site-c"}}`)
	check(t, "moved", w.logged("ins-1"), "update CONTOH-1 by per-admin\nsite: Gedung A (site-a) → Gedung A (site-c)")
}

// The log of one record is found without going through all of it.
func TestAuditIsLookedUp(t *testing.T) {
	w := people(t)
	w.exec(`INSERT INTO audit_entry (id, occurred_at, action, object_type, object_key) SELECT 'e' || i, now(), 'update', 'site', 's' || i % 2000 FROM generate_series(1, 20000) i`)
	w.exec(`ANALYZE audit_entry`)
	for _, where := range []string{`object_key = 's7'`, `object_key = 's7' AND object_type = 'site'`} {
		var plan []string
		if err := w.d.DB.Raw(`EXPLAIN SELECT id FROM audit_entry WHERE ` + where).Scan(&plan).Error; err != nil {
			t.Fatal(err)
		}
		if all := strings.Join(plan, "\n"); !strings.Contains(all, "ix_audit_entry_object_key_object_type") {
			t.Errorf("%s:\n%s", where, all)
		}
	}
}

// If it cannot be written down, it does not happen.
func TestAuditOrNothing(t *testing.T) {
	w := people(t)
	if err := w.d.DB.Exec(`ALTER TABLE audit_entry RENAME TO gone`).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { w.d.DB.Exec(`ALTER TABLE gone RENAME TO audit_entry`) })
	w.want(500, "ana", "PATCH", "/site/site-a", `{"name":"Lain"}`)
	check(t, "unchanged", at(w.want(200, "ana", "GET", "/site/site-a", ""), "name"), "Gedung A")
}
