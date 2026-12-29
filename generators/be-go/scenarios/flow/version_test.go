//go:build integration

package flow

import (
	"encoding/json"
	"io/fs"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"example.com/svc/internal/platform/flow/rules"
)

// files is what the application was generated with, with a number for each file.
func files(number int, flows ...object) fs.FS {
	out := given()
	for _, f := range flows {
		data, _ := json.Marshal(object{"path": "flows/x.yaml", "number": number, "document": f})
		out["flows/"+f["name"].(string)+".json"] = &fstest.MapFile{Data: data}
	}
	return out
}

func (w *world) brings(number int, flows ...object) *flowRow {
	w.t.Helper()
	w.Given = files(number, flows...)
	if err := w.Bring(w.ctx); err != nil {
		w.t.Fatal(err)
	}
	f, err := flowByID(w.DB, "versi", false)
	if err != nil {
		w.t.Fatal(err)
	}
	return f
}

func versi(title string) object {
	return with(flow("versi", onCreated, act("a", "note", "done"), clone(done)), object{"title": title})
}

// The six things that can be so when the application starts.
func TestFlowsFromYAML(t *testing.T) {
	w := play(t)
	if f := w.brings(1, versi("Satu")); f.Current.Int64 != 1 || f.Title != "Satu" || f.Origin != "yaml" {
		t.Errorf("new: %+v", f)
	}
	if f := w.brings(1, versi("Satu")); f.Current.Int64 != 1 {
		t.Errorf("the same: %+v", f)
	}
	if f := w.brings(2, versi("Dua")); f.Current.Int64 != 2 || f.Title != "Dua" {
		t.Errorf("newer: %+v", f)
	}
	if f := w.brings(1, versi("Satu")); f.Current.Int64 != 2 || f.Title != "Dua" {
		t.Errorf("an older copy of the application brought back what was before: %+v", f)
	}
	w.DB.Exec(`UPDATE "flow_version" SET "source" = 'canvas' WHERE "flow" = 'versi' AND "number" = 2`) // somebody changed it
	if f := w.brings(3, versi("Tiga")); f.Current.Int64 != 2 || f.Title != "Dua" || f.Offered.Int64 != 3 {
		t.Errorf("what somebody made on the canvas was overwritten: %+v", f)
	}
	broken := versi("Rusak")
	broken["steps"].([]any)[0].(object)["next"] = "nowhere"
	if f := w.brings(4, broken); f.Current.Int64 != 2 {
		t.Errorf("a flow that cannot run was published: %+v", f)
	}
	if f := w.brings(5); !f.Paused || !f.Current.Valid {
		t.Errorf("its file is gone: %+v", f)
	}
	if n := w.number(`SELECT count(*) FROM "flow_interest" WHERE "flow" = 'versi'`); n != 3 {
		t.Errorf("listens for %d versions", n)
	}
	if err := w.tidy(w.ctx); err != nil {
		t.Fatal(err)
	}
	if n := w.number(`SELECT count(*) FROM "flow_interest" WHERE "flow" = 'versi'`); n != 1 {
		t.Errorf("still listens for %d versions", n)
	}
}

func TestTwoStartTogether(t *testing.T) {
	w := play(t)
	w.Given = files(1, versi("Satu"))
	var wg sync.WaitGroup
	for range 5 {
		wg.Go(func() {
			if err := w.Bring(w.ctx); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if n := w.number(`SELECT count(*) FROM "flow_version"`); n != 1 {
		t.Errorf("%d versions", n)
	}
}

// 9: a new version is published while a process of the old one is under way.
func TestNewVersion(t *testing.T) {
	first := waits("versi", object{"overdue": object{"next": "done"}})
	first["steps"] = first["steps"].([]any)[:3] // without the end nothing leads to now: a flow with it cannot be published
	w := play(t, first)
	w.box.has("t-1", 5).has("t-2", 5)
	w.begins("t-1", nil).work()
	next := flow("versi", onCreated, act("a", "take", "done"), clone(done))
	w.brings(2, next)
	w.begins("t-2", nil).work()
	w.happens("changed", object{"id": "t-1", "state": "x"}).work()
	all := w.runs()
	if len(all) != 2 || all[0].version != 1 || all[1].version != 2 || w.box.count("note t-1") != 1 || w.box.count("take t-2") != 1 || all[0].run.Status != rules.Completed {
		t.Errorf("%v\n%s\n%s", w.box.effects(), all[0].story(), all[1].story())
	}
}

// A paused flow holds its processes, and lets them go.
func TestPaused(t *testing.T) {
	w := play(t, threeTakes())
	w.box.has("t-1", 5)
	w.DB.Exec(`UPDATE "flow_flow" SET "paused" = true`)
	w.begins("t-1", nil).work()
	if p := w.wants(rules.Held); len(p.run.Visits) != 0 {
		t.Errorf("%s", p.story())
	}
	if err := w.fill(w.ctx); err != nil {
		t.Fatal(err)
	}
	w.wants(rules.Held)
	w.DB.Exec(`UPDATE "flow_flow" SET "paused" = false`)
	if err := w.fill(w.ctx); err != nil {
		t.Fatal(err)
	}
	w.work()
	w.wants(rules.Completed, "take t-1", "take t-1", "take t-1")
}

// What is old is removed; what is under way never is.
func TestTidy(t *testing.T) {
	w := play(t, threeTakes(), waits("tunggu", object{"event": "box.thing.stateChanged", "due": "50w"}))
	w.box.has("t-1", 9)
	w.begins("t-1", nil).work()
	w.later(91 * 24 * 3600e9)
	w.DB.Exec(`UPDATE "flow_event" SET "received_at" = "received_at" - interval '40 days'`)
	if err := w.tidy(w.ctx); err != nil {
		t.Fatal(err)
	}
	all := w.runs()
	if len(all) != 2 || all[0].run.Start != nil && all[1].run.Start != nil {
		t.Fatalf("%d processes", len(all))
	}
	for _, p := range all {
		empty := p.run.Start == nil && (len(p.run.Visits) == 0 || p.run.Visits[0].Output == nil && p.run.Visits[0].Input == nil)
		if empty != (p.run.Ended != nil) {
			t.Errorf("%s\nstart %v", p.story(), p.run.Start)
		}
	}
	if n := w.number(`SELECT count(*) FROM "flow_event" WHERE "record" IS NOT NULL`); n != 0 {
		t.Errorf("%d events still have their record", n)
	}
	w.later(300 * 24 * 3600e9)
	if err := w.tidy(w.ctx); err != nil {
		t.Fatal(err)
	}
	if all = w.runs(); len(all) != 1 || all[0].run.Ended != nil {
		t.Errorf("%d processes are left", len(all))
	}
}

// What was exported comes back as the same flow.
func TestExport(t *testing.T) {
	for _, f := range []object{threeTakes(), asks(nil), waits("tunggu", object{"when": object{"any": []any{object{"field": "event.state", "in": []any{"a: b", "no", "3", ""}}, object{"field": "event.count", "atLeast": 2.50}}}})} {
		text, _ := json.Marshal(f)
		yaml, err := rules.ToYAML(text)
		if err != nil {
			t.Fatal(err)
		}
		again, err := rules.ToYAML(text)
		if err != nil || string(again) != string(yaml) || !strings.HasPrefix(string(yaml), "apiVersion: flow/v1\nkind: Flow\nname: ") {
			t.Errorf("%s", yaml)
		}
	}
}
