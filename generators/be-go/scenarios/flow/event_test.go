//go:build integration

package flow

import (
	"slices"
	"testing"
	"time"

	"example.com/svc/internal/platform/broker"
	"example.com/svc/internal/platform/flow/rules"
)

func waits(name string, more object) object {
	return flow(name, onCreated, with(object{"id": "hear", "type": "waitEvent", "event": "box.thing.changed", "match": object{"event.id": "start.id"}, "due": "2d", "overdue": object{"next": "late"}, "next": "say"}, more),
		act("say", "note", "done", object{"input": object{"record": object{"from": "start"}, "text": object{"from": "steps.hear.state"}}}), clone(done), object{"id": "late", "type": "end", "as": "stopped", "title": "Terlambat"})
}

// 6: the same event twice, and events that come before anybody waits for them.
func TestTwice(t *testing.T) {
	w := play(t, threeTakes())
	w.box.has("t-1", 9)
	for range 3 {
		w.sends("evt-same", "created", object{"id": "t-1", "name": "Benda"})
	}
	w.work()
	w.sends("evt-same", "created", object{"id": "t-1", "name": "Benda"})
	w.work()
	w.wants(rules.Completed, "take t-1", "take t-1", "take t-1")
	w.sends("evt-other", "created", object{"id": "t-1", "name": "Benda"}) // it is another event, and the first process is over
	w.work()
	if len(w.runs()) != 2 {
		t.Errorf("%d processes", len(w.runs()))
	}
}

// An event that comes before the orchestrator has read the flows of the application waits in the outbox.
func TestBeforeTheFlowsAreThere(t *testing.T) {
	db, b := connect(t), newBox()
	empty(t, db)
	e := engineOn(t, db, b, threeTakes())
	outbox := Direct(db, given(threeTakes()))
	created := broker.Message{ID: "evt-first", Type: "ThingCreateEvent", Body: []byte(`{"eventId":"evt-first","event":{"thing":{"id":"t-1"}}}`), Time: time.Now()}
	if err := outbox.Publish(t.Context(), "box.events", created); err == nil {
		t.Error("it was taken, with nobody who could listen to it")
	}
	if err := e.Bring(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := outbox.Publish(t.Context(), "box.events", created); err != nil {
		t.Error(err)
	}
	var n int
	if err := db.Raw(`SELECT count(*) FROM "flow_event" WHERE "event_id" = 'evt-first'`).Row().Scan(&n); err != nil || n != 1 {
		t.Errorf("%d events, %v", n, err)
	}
}

func TestEarly(t *testing.T) {
	w := play(t, waits("dini", nil))
	w.box.has("t-1", 1)
	w.begins("t-1", nil)
	w.happens("changed", object{"id": "t-1", "state": "early"}) // it is there before the step is
	w.happens("changed", object{"id": "t-2", "state": "other"})
	w.work()
	if in := w.wants(rules.Completed, "note t-1").run.Visits[1].Input["text"]; in != "early" {
		t.Errorf("heard %v", in)
	}

	w = play(t, waits("nanti", nil))
	w.box.has("t-1", 1)
	w.begins("t-1", nil).work()
	w.happens("changed", object{"id": "t-1", "state": "after"}).work()
	w.wants(rules.Completed, "note t-1")

	w = play(t, waits("terlambat", nil))
	w.begins("t-1", nil).work()
	w.later(49 * time.Hour).work()
	if p := w.wants(rules.Completed); p.run.Ended.Title != "Terlambat" {
		t.Errorf("%s", p.story())
	}
}

// What cancels a thing comes before the process has begun: it ends right away.
func TestCancelBeforeCreate(t *testing.T) {
	stop := []any{object{"title": "Batal", "event": "box.thing.stateChanged", "match": object{"event.id": "start.id"}, "when": object{"field": "event.state", "is": "cancelled"}}}
	w := play(t, with(waits("batal", nil), object{"stop": stop}))
	w.happens("stateChanged", object{"id": "t-1", "state": "cancelled"}).work()
	w.begins("t-1", nil).work()
	if p := w.wants(rules.Undone); p.run.Ended.Title != "Batal" {
		t.Errorf("%s", p.story())
	}
}

// 17: what a process does itself does not begin it again, and processes do not begin each other for ever.
func TestEcho(t *testing.T) {
	onChanged := object{"event": "box.thing.changed"}
	w := play(t, flow("gema", onChanged, act("a", "note", "done"), clone(done)))
	w.box.has("t-1", 1)
	w.happens("changed", object{"id": "t-1"}).work()
	first := w.only()
	w.happens("changed", object{"id": "t-1"}, object{"correlationId": first.run.ID}).work() // the event of its own note
	if len(w.runs()) != 1 {
		t.Errorf("%d processes: it hears itself", len(w.runs()))
	}
	w.happens("changed", object{"id": "t-1"}).work()
	if len(w.runs()) != 2 {
		t.Errorf("%d processes: somebody else changed it", len(w.runs()))
	}
}

func TestChain(t *testing.T) {
	w := play(t, flow("rantai", object{"event": "box.thing.changed"}, act("a", "note", "done"), clone(done)))
	from := ""
	for i := range 12 {
		id := "t-" + string(rune('a'+i))
		w.box.has(id, 1)
		w.happens("changed", object{"id": id}, object{"correlationId": from})
		if heard, err := w.hear(w.ctx); !heard || err != nil {
			t.Fatal(heard, err)
		}
		all := w.runs()
		from = all[len(all)-1].run.ID
	}
	if n := len(w.runs()); n != mostLines {
		t.Errorf("%d processes began each other, want %d", n, mostLines)
	}
}

// 18: an event is taken from the outbox by a process of the application that has no orchestrator.
func TestOtherProcessPublishes(t *testing.T) {
	w := play(t, threeTakes())
	w.box.has("t-1", 5)
	w.begins("t-1", nil) // Direct has nothing but the database and what was generated
	if n := w.number(`SELECT count(*) FROM "flow_event"`); n != 1 {
		t.Fatalf("%d events", n)
	}
	w.sends("evt-nobody", "changed", object{"id": "t-1"})
	if n := w.number(`SELECT count(*) FROM "flow_event"`); n != 1 {
		t.Error("an event that no flow listens to is kept")
	}
	w.work()
	w.wants(rules.Completed, "take t-1", "take t-1", "take t-1")
}

// 19: the thing changes while somebody decides. The flow works with what it began with, and says so when
// it wants to know better.
func TestReadAgain(t *testing.T) {
	ask := object{"id": "ask", "type": "approval", "who": object{"role": "boss"}, "due": "1d", "overdue": object{"next": "done"}, "show": []any{"start.state"}, "outcomes": []any{object{"id": "yes", "title": "Ya", "next": "look"}, object{"id": "no", "title": "Tidak", "next": "done"}}}
	w := play(t, flow("baca", onCreated, ask,
		object{"id": "look", "type": "find", "find": "box.thing.find", "where": object{"id": object{"from": "start.id"}}, "none": "done", "next": "say"},
		act("say", "note", "done", object{"input": object{"record": object{"from": "start"}, "text": object{"text": "{start.state} → {steps.look.state}"}}}), clone(done)))
	w.box.has("t-1", 1)
	w.begins("t-1", nil).work()
	w.box.things["t-1"]["state"] = "used"
	w.happens("stateChanged", object{"id": "t-1", "state": "used"}).work()
	if n := w.number(`SELECT count(*) FROM "flow_task" WHERE "about_changed_at" IS NOT NULL AND "state" = 'open'`); n != 1 {
		t.Error("whoever decides is not told that it was changed")
	}
	w.answers("ask", "yes", rules.Person{ID: "usr-boss", Roles: []string{"boss"}})
	w.work()
	if in := w.wants(rules.Completed, "note t-1").run.Visits[2].Input["text"]; in != "new → used" {
		t.Errorf("%v", in)
	}
}

// answers decides the task of a step.
func (w *world) answers(step, outcome string, who rules.Person) {
	w.t.Helper()
	if err := w.decide(w.ctx, w.task(step), 0, outcome, "", who); err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) task(step string) *taskRow {
	w.t.Helper()
	t, err := scanTask(w.DB.Raw(`SELECT `+taskColumns+taskFrom+`JOIN "flow_step" s ON s."run" = t."run" AND s."seq" = t."seq" WHERE s."step" = ? ORDER BY t."asked_at" DESC LIMIT 1`, step).Row())
	if err != nil {
		w.t.Fatal(err)
	}
	return t
}

// An event that a flow cannot make sense of waits for somebody; the others go on.
func TestUnclearEvent(t *testing.T) {
	w := play(t, flow("harga", object{"event": "box.thing.created", "when": object{"field": "start.price", "atLeast": object{"value": object{"value": 10, "unit": "IDR"}}}}, act("a", "note", "done"), clone(done)))
	w.box.has("t-1", 1).has("t-2", 1)
	w.begins("t-1", object{"price": object{"value": 100, "unit": "USD"}}).begins("t-2", object{"price": object{"value": 100, "unit": "IDR"}})
	for range 12 {
		w.work()
		w.later(5 * time.Minute)
	}
	if got := w.box.effects(); !slices.Equal(got, []string{"note t-2"}) {
		t.Errorf("%v", got)
	}
	if n := w.number(`SELECT count(*) FROM "flow_event" WHERE "state" = 'failed' AND "problem"->>'code' = 'unclear'`); n != 1 {
		t.Errorf("%d events wait for somebody", n)
	}
	w.DB.Exec(`UPDATE "flow_event" SET "state" = 'waiting'`)
	if err := Direct(w.DB, given()).Publish(w.ctx, "box.events", broker.Message{ID: "evt-broken", Type: "ThingCreateEvent", Body: []byte(`{"eventId"`), Time: time.Now()}); err != nil {
		t.Fatal(err)
	}
	if n := w.number(`SELECT count(*) FROM "flow_event" WHERE "problem"->>'code' = 'unreadable'`); n != 1 {
		t.Error("an event that cannot be read is gone")
	}
}
