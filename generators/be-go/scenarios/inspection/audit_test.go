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
	check(t, "created", w.logged(site), "create Gedung D by per-admin\nname: <nil> → Gedung D\nopens: <nil> → 08:00\nregion: <nil> → Barat")
	w.want(200, "ana", "PATCH", "/site/"+site, `{"name":"Gedung E","opens":null,"region":{"id":"reg-east"}}`)
	check(t, "changed", w.logged(site), "update Gedung E by per-admin\nname: Gedung D → Gedung E\nopens: 08:00 → <nil>\nregion: Barat → Timur")
	w.want(200, "ana", "PATCH", "/site/"+site, `{"name":"Gedung E"}`)
	check(t, "nothing changed", w.count(`SELECT count(*) FROM audit_entry WHERE object_key = ?`, site), 2)
	w.want(204, "ana", "DELETE", "/site/"+site, "")
	check(t, "deleted", strings.HasPrefix(w.logged(site), "delete Gedung E by per-admin"), true)

	w.want(200, "ana", "POST", "/person/per-other/deactivate", `{"statusReason":"Pindah"}`)
	check(t, "an action", w.logged("per-other"), "deactivate Oki Petugas by per-admin\nstatus: active → inactive\nstatusReason: <nil> → Pindah")
	check(t, "why", w.count(`SELECT count(*) FROM audit_entry WHERE action = 'deactivate' AND reason = 'Pindah'`), 1)

	// of a list only what is different
	draft := w.draft()
	w.want(200, "ana", "PATCH", draft, `{"section":[{"code":"pintu","name":"Pintu darurat"},{"code":"penutup","name":"Penutup"}]}`)
	check(t, "a list", w.logged(strings.TrimPrefix(draft, "/sheetVersion/")), "update Pintu darurat by per-admin\nsection: code: pintu, name: Pintu → code: pintu, name: Pintu darurat")
	w.want(200, "ana", "PATCH", draft, `{"section":[{"code":"penutup","name":"Penutup"},{"code":"pintu","name":"Pintu darurat"}]}`)
	check(t, "another order", w.logged(strings.TrimPrefix(draft, "/sheetVersion/")), "update Pintu darurat by per-admin\nsection: code: pintu, name: Pintu darurat\ncode: penutup, name: Penutup → code: penutup, name: Penutup\ncode: pintu, name: Pintu darurat")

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
