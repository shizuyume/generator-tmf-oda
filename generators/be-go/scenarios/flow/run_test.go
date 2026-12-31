//go:build integration

package flow

import (
	"net/http"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"gorm.io/gorm"

	"example.com/svc/internal/platform/flow/rules"
)

// 1: everything goes well; each thing happens once.
func TestHappy(t *testing.T) {
	w := play(t, threeTakes())
	w.box.has("t-1", 5)
	w.begins("t-1", nil).work()
	p := w.wants(rules.Completed, "take t-1", "take t-1", "take t-1")
	if p.about.ID != "t-1" || p.about.Resource != "box.thing" || p.about.Name != "Benda t-1" || p.by.Kind != "event" || p.by.Title != "Benda dibuat" || p.by.Who["name"] != "Rina" {
		t.Errorf("about %+v, by %+v", p.about, p.by)
	}
	for _, r := range w.box.asked {
		if r.Header.Get("X-Correlation-ID") != p.run.ID || !strings.HasPrefix(r.Header.Get("Idempotency-Key"), "flow-"+p.run.ID) {
			t.Errorf("%s %s: %v", r.Method, r.URL, r.Header)
		}
	}
	if n := w.number(`SELECT count(*) FROM "flow_log" WHERE "code" IN ('started', 'done', 'ended')`); n != 5 {
		t.Errorf("%d lines of history", n)
	}
	if n := w.number(`SELECT count(*) FROM "outbox" WHERE "event_type" = 'RunStateChangeEvent' AND "correlation_id" = ?`, p.run.ID); n == 0 {
		t.Error("nobody was told")
	}
}

// 2: a reason that is known has its own way, and is not asked for again.
func TestRefused(t *testing.T) {
	w := play(t, flow("tolak", onCreated, act("a", "take", "done", object{"refused": object{"not-enough": "say"}}), act("say", "note", "stopped"),
		clone(done), object{"id": "stopped", "type": "end", "as": "stopped", "title": "Kurang"}))
	w.box.has("t-1", 0)
	w.begins("t-1", nil).work()
	p := w.wants(rules.Completed, "note t-1")
	if p.run.Ended.As != "stopped" || len(w.box.asked) != 2 {
		t.Errorf("%+v after %d requests", p.run.Ended, len(w.box.asked))
	}
	step := w.serves().asks(admin, "GET", "/run/"+p.run.ID, nil).json(t)["steps"].([]any)[0].(object)
	if why, _ := step["refused"].(object); step["state"] != "refused" || why["code"] != "not-enough" || why["title"] != "Tidak cukup" {
		t.Errorf("a step says why it was refused, as people read it: %v", step)
	}
}

// 3: it is stopped at every step; what was done is taken back from the last to the first.
func TestStopped(t *testing.T) {
	stop := []any{object{"title": "Benda dibatalkan", "event": "box.thing.stateChanged", "match": object{"event.id": "start.id"}, "when": object{"field": "event.state", "is": "cancelled"}}}
	for steps := range 4 {
		w := play(t, with(threeTakes(), object{"stop": stop}))
		w.box.has("t-1", 5).has("t-2", 5)
		w.begins("t-1", nil)
		if _, err := w.hear(w.ctx); err != nil {
			t.Fatal(err)
		}
		for range steps {
			if _, err := w.step(w.ctx); err != nil {
				t.Fatal(err)
			}
		}
		w.happens("stateChanged", object{"id": "t-2", "state": "cancelled"}).happens("stateChanged", object{"id": "t-1", "state": "used"})
		w.happens("stateChanged", object{"id": "t-1", "state": "cancelled"}).work()
		want := append(slices.Repeat([]string{"take t-1"}, steps), slices.Repeat([]string{"put t-1"}, steps)...)
		if steps == 3 { // it was over before
			w.wants(rules.Completed, "take t-1", "take t-1", "take t-1")
			continue
		}
		p := w.wants(rules.Undone, want...)
		if p.run.Ended.Title != "Benda dibatalkan" {
			t.Errorf("%+v", p.run.Ended)
		}
	}
}

// A call that was sent is waited for before anything is taken back.
func TestStoppedWhileCalling(t *testing.T) {
	stop := []any{object{"title": "Batal", "event": "box.thing.stateChanged", "match": object{"event.id": "start.id"}}}
	w := play(t, with(threeTakes(), object{"stop": stop}))
	w.box.has("t-1", 5)
	var sent atomic.Int32
	w.box.how = func(_ *http.Request, action string) string {
		if action == "take" && sent.Add(1) == 2 {
			go w.happens("stateChanged", object{"id": "t-1"})
			return "slow"
		}
		return ""
	}
	w.run()
	w.begins("t-1", nil)
	w.until("the end", func() bool { all := w.runs(); return len(all) == 1 && all[0].run.Ended != nil })
	w.wants(rules.Undone, "take t-1", "take t-1", "put t-1", "put t-1")
}

// 4: a component is away for ten minutes; the same key when it is back, and nobody waits longer than needed.
func TestAway(t *testing.T) {
	w := play(t, threeTakes())
	w.box.has("t-1", 5).has("t-2", 5)
	w.box.down = true
	w.begins("t-1", nil).begins("t-2", nil).work()
	for range 5 {
		w.later(2 * time.Minute).work()
	}
	tries := len(w.box.asked)
	if tries < 6 || len(w.box.effects()) != 0 {
		t.Fatalf("%d tries, %v", tries, w.box.effects())
	}
	keys := map[string]bool{}
	for _, r := range w.box.asked {
		keys[r.Header.Get("Idempotency-Key")] = true
	}
	if len(keys) != 2 {
		t.Errorf("%d keys for two steps", len(keys))
	}
	w.box.down = false
	w.later(30 * time.Second)
	w.DB.Exec(`UPDATE "flow_step" SET "due_at" = now() WHERE ("run", "seq") IN (SELECT "run", "seq" FROM "flow_step" WHERE "due_at" IS NOT NULL ORDER BY "run" LIMIT 1)`)
	w.work() // the first one gets an answer, and that wakes the other
	if n := w.box.count("take t-1") + w.box.count("take t-2"); n != 6 {
		for _, p := range w.runs() {
			t.Log(p.story())
		}
		t.Errorf("%d takes, want 6", n)
	}
}

// 7: many want the last one; the component decides, and only one gets it.
func TestLastOne(t *testing.T) {
	f := flow("rebut", onCreated, act("a", "take", "done", object{"input": object{"record": object{"value": object{"id": "t-0"}}}, "refused": object{"not-enough": "stopped"}}),
		clone(done), object{"id": "stopped", "type": "end", "as": "stopped", "title": "Habis"})
	w := play(t, f)
	w.box.has("t-0", 1)
	w.run()
	for i := range 20 {
		w.begins("x-"+string(rune('a'+i)), nil)
	}
	w.until("the end of all", func() bool { return w.number(`SELECT count(*) FROM "flow_run" WHERE "ended_at" IS NOT NULL`) == 20 })
	if n := w.number(`SELECT count(*) FROM "flow_run" WHERE "ended"->>'as' = 'completed'`); n != 1 || w.box.stock["t-0"] != 0 || w.box.count("take t-0") != 1 {
		t.Errorf("%d got it, %d left, %v", n, w.box.stock["t-0"], w.box.effects())
	}
}

// 13: the answer is lost although it was done: asking again gets the first answer.
func TestAnswerLost(t *testing.T) {
	w := play(t, threeTakes())
	w.box.has("t-1", 5)
	n := 0
	w.box.how = func(*http.Request, string) string {
		if n++; n%2 == 1 {
			return "unheard"
		}
		return ""
	}
	w.begins("t-1", nil).work()
	if v := w.only().at("a"); v == nil || !v.Call.Unsure || v.Call.Attempts != 1 {
		t.Fatalf("%s", w.only().story())
	}
	for range 3 {
		w.later(time.Minute).work()
	}
	w.wants(rules.Completed, "take t-1", "take t-1", "take t-1")
}

// 11: taking back is refused: somebody looks at it, and the rest is taken back afterwards.
func TestUndoFails(t *testing.T) {
	w := play(t, flow("balik", onCreated, act("a", "take", "b"), act("b", "take", "back"), object{"id": "back", "type": "undo", "next": "stopped"}, object{"id": "stopped", "type": "end", "as": "stopped", "title": "Dikembalikan"}))
	w.box.has("t-1", 5)
	w.box.how = func(_ *http.Request, action string) string {
		if action == "put" {
			return "busy"
		}
		return ""
	}
	w.begins("t-1", nil).work()
	w.later(21 * time.Hour).work()
	p := w.only()
	if v := p.at("b"); v == nil || v.Problem == nil || v.Problem.Code != "undo-failed" || p.run.Status != rules.Attention {
		t.Fatalf("%s", p.story())
	}
	w.box.how = nil
	err := w.change(w.ctx, p.run.ID, func(_ *gorm.DB, p *process, m *rules.Machine) error { m.Retry(p.at("b"), nil, false); return nil })
	if err != nil {
		t.Fatal(err)
	}
	w.work()
	w.wants(rules.Completed, "take t-1", "take t-1", "put t-1", "put t-1")
}

// 15: a worker is so slow that its lease is over; what it got does not count any more.
func TestSlowWorker(t *testing.T) {
	w := play(t, threeTakes())
	w.box.has("t-1", 5)
	w.begins("t-1", nil)
	if _, err := w.hear(w.ctx); err != nil {
		t.Fatal(err)
	}
	again := false
	w.box.how = func(*http.Request, string) string {
		if again {
			return ""
		}
		again = true // while the first one waits for its answer, its lease ends and another takes the step
		w.DB.Exec(`UPDATE "flow_step" SET "due_at" = now() - interval '1 second' WHERE "due_at" IS NOT NULL`)
		w.box.mu.Unlock()
		defer w.box.mu.Lock()
		w.work()
		return ""
	}
	if _, err := w.step(w.ctx); err != nil {
		t.Fatal(err)
	}
	w.work()
	w.wants(rules.Completed, "take t-1", "take t-1", "take t-1")
	if n := w.number(`SELECT count(*) FROM "flow_step"`); n != 4 {
		t.Errorf("%d steps, want 4", n)
	}
}

// A search finds one, none, or more than it should.
func TestFind(t *testing.T) {
	search := func(more object) object {
		return flow("cari", onCreated, with(object{"id": "look", "type": "find", "find": "box.thing.find", "where": object{"id": object{"from": "start.id"}}, "next": "say"}, more),
			act("say", "note", "done", object{"input": object{"record": object{"from": "start"}, "text": object{"text": "{steps.look.name}: {steps.look.state}"}}}), clone(done))
	}
	w := play(t, search(object{"none": "done"}))
	w.box.has("t-1", 1)
	w.begins("t-1", nil).work()
	p := w.wants(rules.Completed, "note t-1")
	if in := p.run.Visits[1].Input["text"]; in != "Benda t-1: new" {
		t.Errorf("noted %q", in)
	}
	if keep := p.run.Visits[0].Output; len(keep) != 3 { // id, name and state: nothing else is read
		t.Errorf("kept %v", keep)
	}
	w = play(t, search(object{"none": "done"}))
	w.begins("t-9", nil).work()
	w.wants(rules.Completed)
	w = play(t, search(nil))
	w.begins("t-9", nil).work()
	if v := w.only().at("look"); v == nil || v.Problem.Code != "chosen" {
		t.Errorf("%s", w.only().story())
	}
}

// Branches at the same time, rows of a list, and another flow for each.
func TestPartsRowsAndFlows(t *testing.T) {
	parent := flow("induk", onCreated,
		object{"id": "both", "type": "parallel", "branches": []any{object{"title": "x", "next": "a"}, object{"title": "y", "next": "b"}}, "join": "rows"},
		act("a", "take", "rows"), act("b", "take", "rows"),
		object{"id": "rows", "type": "each", "rows": "start.line", "atOnce": 2, "do": "child", "join": "done"},
		object{"id": "child", "type": "flow", "flow": "anak", "input": object{"thing": object{"from": "start"}, "sku": object{"from": "item.sku"}}, "stopped": "undo", "next": "done"}, clone(done))
	child := flow("anak", object{"manual": object{"ask": []any{object{"name": "thing", "type": "reference", "to": "box.thing", "required": true}, object{"name": "sku", "type": "text", "required": true}}}, "key": object{"text": "{start.thing.id}/{start.sku}"}},
		act("say", "note", "done", object{"input": object{"record": object{"from": "start.thing"}, "text": object{"from": "start.sku"}}}), clone(done))
	w := play(t, parent, child)
	w.box.has("t-1", 5)
	w.begins("t-1", object{"line": []any{object{"sku": "A"}, object{"sku": "B"}, object{"sku": "C"}}})
	for range 6 { // a step looks after the flow it began a little later
		w.work()
		w.later(time.Second)
	}
	all := w.runs()
	if len(all) != 4 || all[0].run.Status != rules.Completed || w.box.count("take t-1") != 2 || w.box.count("note t-1") != 3 {
		for _, p := range all {
			t.Log(p.story())
		}
		t.Fatalf("%d processes, %v", len(all), w.box.effects())
	}
	if all[1].parent != all[0].run.ID || !slices.Equal(all[1].line, []string{all[0].run.ID}) {
		t.Errorf("the child knows %q and %v", all[1].parent, all[1].line)
	}
}

// A process takes back what the flows it began did too.
func TestTakingBackAnotherFlow(t *testing.T) {
	parent := flow("induk", onCreated,
		object{"id": "child", "type": "flow", "flow": "anak", "input": object{"thing": object{"from": "start"}}, "next": "b"}, act("b", "take", "back"),
		object{"id": "back", "type": "undo", "next": "stopped"}, object{"id": "stopped", "type": "end", "as": "stopped", "title": "Dikembalikan"})
	child := flow("anak", object{"manual": object{"ask": []any{object{"name": "thing", "type": "reference", "to": "box.thing", "required": true}}}},
		act("a", "take", "done", object{"input": object{"record": object{"from": "start.thing"}}}), clone(done))
	w := play(t, parent, child)
	w.box.has("t-1", 5)
	w.run()
	w.begins("t-1", nil)
	w.until("the end", func() bool { all := w.runs(); return len(all) == 2 && all[0].run.Ended != nil })
	all := w.runs()
	if got := w.box.effects(); !slices.Equal(got, []string{"take t-1", "take t-1", "put t-1", "put t-1"}) || all[0].run.Status != rules.Completed || all[1].run.Status != rules.Undone {
		t.Errorf("%v\n%s\n%s", got, all[0].story(), all[1].story())
	}
}
