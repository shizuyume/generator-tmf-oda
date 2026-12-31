//go:build integration

package flow

import (
	"fmt"
	"net/http"
	"sync"
	"testing"
	"time"

	"example.com/svc/internal/platform/flow/rules"
)

// daily looks for a thing every day at seven, and notes that it did.
func daily(more object) object {
	return flow("harian", with(object{"schedule": object{"every": "day", "at": "07:00"}}, more),
		object{"id": "look", "type": "find", "find": "box.thing.find", "where": object{"id": "t-1"}, "take": "one", "none": "done", "next": "say"},
		act("say", "note", "done", object{"input": object{"record": object{"from": "steps.look"}}}), clone(done))
}

// next is when the flow begins next by itself, and what an hour of the application that is.
func (w *world) next(flow string) *time.Time {
	w.t.Helper()
	f, err := flowByID(w.DB, flow, false)
	if err != nil {
		w.t.Fatal(err)
	}
	if !f.NextAt.Valid {
		return nil
	}
	return &f.NextAt.Time
}

// passes has the moment of a flow be a while ago.
func (w *world) passes(ago time.Duration) {
	w.t.Helper()
	if err := w.DB.Exec(`UPDATE "flow_flow" SET "next_at" = clock_timestamp() - ? * interval '1 second' WHERE "next_at" IS NOT NULL`, ago.Seconds()).Error; err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) looks() {
	w.t.Helper()
	if err := w.onTime(w.ctx); err != nil {
		w.t.Fatal(err)
	}
}

// T15: a flow begins at its time; however often it was missed while nobody ran, it begins once.
func TestSchedule(t *testing.T) {
	w := play(t, daily(nil))
	w.box.has("t-1", 1)
	at := w.next("harian")
	if at == nil || !at.After(time.Now()) || time.Until(*at) > 24*time.Hour || at.In(w.Zone).Format("15:04") != "07:00" {
		t.Fatalf("next at %v", at)
	}
	w.looks()
	if n := len(w.runs()); n != 0 {
		t.Fatalf("%d processes before their time", n)
	}
	w.passes(5 * 24 * time.Hour) // five mornings
	var wg sync.WaitGroup
	errs := make([]error, 8) // as many processes of the application look at once
	for i := range errs {
		wg.Go(func() { errs[i] = w.onTime(w.ctx) })
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			t.Error(err)
		}
	}
	w.work()
	p := w.wants(rules.Completed, "note t-1")
	if p.by.Kind != "schedule" {
		t.Errorf("begun by %v", p.by)
	}
	if again := w.next("harian"); again == nil || !again.Equal(*at) {
		t.Errorf("the next one is at %v, not %v", again, at)
	}
	full := w.serves().asks(admin, "GET", "/run/"+p.run.ID, nil).json(t)
	if by := full["startedBy"].(object); by["kind"] != "schedule" || full["about"] != nil {
		t.Errorf("%v about %v", by, full["about"])
	}
}

// Paused it does not begin; afterwards what was missed is made good once, or forgotten if somebody says so.
func TestScheduleWhilePaused(t *testing.T) {
	w := play(t, daily(nil))
	w.box.has("t-1", 1)
	s := w.serves()
	start := s.asks(admin, "GET", "/flow/harian", nil).json(t)["start"].(object)
	if start["kind"] != "schedule" || start["nextAt"] == nil || fmt.Sprint(start["schedule"]) != "map[at:07:00 every:day]" {
		t.Errorf("%v", start)
	}
	pause := func() {
		if g := s.asks(admin, "POST", "/flow/harian/pause", object{}); g.status != http.StatusOK || g.json(t)["start"].(object)["nextAt"] != nil {
			t.Fatalf("%d %s", g.status, g.body)
		}
		w.passes(3 * 24 * time.Hour)
		w.looks()
	}
	pause()
	if n := len(w.runs()); n != 0 {
		t.Fatalf("%d processes of a flow that is paused", n)
	}
	s.asks(admin, "POST", "/flow/harian/resume", object{"held": "drop", "reason": "libur"})
	w.looks()
	if n := len(w.runs()); n != 0 {
		t.Fatalf("%d processes for what was to be forgotten", n)
	}
	if at := w.next("harian"); at == nil || !at.After(time.Now()) {
		t.Errorf("it waits for %v", at)
	}
	pause()
	s.asks(admin, "POST", "/flow/harian/resume", object{})
	w.looks()
	w.looks()
	w.work()
	w.wants(rules.Completed, "note t-1")
}

// Its key says how many may be under way; another version has another time, or none.
func TestScheduleKeyAndVersions(t *testing.T) {
	first := with(flow("versi", object{"schedule": object{"every": "month", "on": []any{31}, "at": "23:30"}, "key": object{"text": "satu"}},
		object{"id": "ask", "type": "approval", "who": object{"role": "boss"}, "outcomes": []any{object{"id": "ok", "title": "Ya", "next": "done"}}, "overdue": object{"next": "attention"}, "due": "30d"}, clone(done)), nil)
	w := play(t, first)
	at := w.next("versi").In(w.Zone)
	if at.AddDate(0, 0, 1).Day() != 1 {
		t.Errorf("the last of the month is not %s", at)
	}
	w.passes(time.Minute)
	w.looks()
	w.work()
	w.passes(time.Minute)
	w.looks() // the first one still waits for somebody
	if n := len(w.runs()); n != 1 {
		t.Errorf("%d processes", n)
	}
	if again := w.next("versi"); again == nil || !again.After(time.Now()) {
		t.Errorf("the next one is at %v", again)
	}
	w.brings(2, daily(nil), with(flow("versi", onCreated, act("a", "note", "done"), clone(done)), nil))
	if w.next("versi") != nil {
		t.Errorf("an event begins it now, and still it waits for %v", w.next("versi"))
	}
	if w.next("harian") == nil {
		t.Error("a new flow does not wait for its time")
	}
}

// What a schedule is mostly for: every morning something is done about each record that is there.
func TestScheduleForEveryRecord(t *testing.T) {
	w := play(t, flow("semua", object{"schedule": object{"every": "week", "on": []any{"mon", "tue", "wed", "thu", "fri", "sat", "sun"}, "at": "06:15"}},
		object{"id": "look", "type": "find", "find": "box.thing.find", "take": "list", "next": "rows"},
		object{"id": "rows", "type": "each", "rows": "steps.look.rows", "do": "say", "join": "done"},
		act("say", "note", "done", object{"input": object{"record": object{"from": "item"}, "text": object{"text": "Masih {item.state}"}}}), clone(done)))
	w.box.has("t-1", 1).has("t-2", 1).has("t-3", 1)
	w.passes(time.Hour)
	w.looks()
	w.work()
	p := w.only()
	if p.run.Status != rules.Completed || len(w.box.effects()) != 3 || w.box.count("note t-1") != 1 || w.box.count("note t-3") != 1 {
		t.Errorf("%v\n%s", w.box.effects(), p.story())
	}
}
