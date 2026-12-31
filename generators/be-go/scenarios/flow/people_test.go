//go:build integration

package flow

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"example.com/svc/internal/platform/flow/rules"
)

var (
	boss = rules.Person{ID: "usr-boss", Name: "Bos", Roles: []string{"boss"}}
	rina = rules.Person{ID: "usr-rina", Name: "Rina", Roles: []string{"boss"}}
	tono = rules.Person{ID: "usr-tono", Name: "Tono", Roles: []string{"helper"}}
)

// asks is a flow in which somebody decides after something was taken.
func asks(more object) object {
	ask := with(object{"id": "ask", "type": "approval", "title": "Persetujuan", "who": object{"role": "boss"}, "due": "1d", "remind": []any{"4h"}, "overdue": object{"next": "back"},
		"show":     []any{"start.price", object{"field": "start.line", "of": []any{"sku"}}},
		"outcomes": []any{object{"id": "yes", "title": "Setujui", "next": "say"}, object{"id": "no", "title": "Tolak", "note": "required", "next": "back"}}}, more)
	return flow("tanya", onCreated, act("a", "take", "ask"), ask, act("say", "note", "done"), object{"id": "back", "type": "undo", "title": "Kembalikan", "next": "stopped"},
		clone(done), object{"id": "stopped", "type": "end", "as": "stopped", "title": "Tidak jadi"})
}

type directory map[string][]rules.Person

func (d directory) Holders(_ context.Context, role string) ([]rules.Person, bool) {
	list, ok := d[role]
	return list, ok
}

func (d directory) Roles(context.Context) map[string]string {
	out := map[string]string{}
	for role := range d {
		out[role] = "Peran " + role
	}
	return out
}

// 10: nobody answers: a reminder, and then the way for that.
func TestOverdue(t *testing.T) {
	w := play(t, asks(nil))
	w.box.has("t-1", 5)
	w.begins("t-1", nil).work()
	w.later(21 * time.Hour).work()
	if n := w.number(`SELECT count(*) FROM "outbox" WHERE "event_type" = 'TaskInformationRequiredEvent' AND "payload"->'event'->'task'->>'reason' = 'reminder'`); n != 1 {
		t.Errorf("%d reminders", n)
	}
	w.later(4 * time.Hour).work()
	p := w.wants(rules.Completed, "take t-1", "put t-1")
	if p.run.Ended.Title != "Tidak jadi" {
		t.Errorf("%s", p.story())
	}
	if task := w.task("ask"); task.State != "closed" || !strings.Contains(task.Closed.String, `"why": "overdue"`) {
		t.Errorf("%s %s", task.State, task.Closed.String)
	}
}

// Nobody answered in time and the flow does not say what then: whoever looks after the processes has them asked again,
// with all the time there was at first.
func TestOverdueAskedAgain(t *testing.T) {
	w := play(t, asks(object{"overdue": object{"next": "attention"}}))
	w.box.has("t-1", 5)
	w.begins("t-1", nil).work()
	first := w.task("ask")
	w.later(25 * time.Hour).work()
	s := w.serves()
	run := "/run/" + w.only().run.ID
	if a, _ := s.asks(admin, "GET", run, nil).json(t)["attention"].(object); a["code"] != "chosen" || fmt.Sprint(a["params"]) != "map[exit:overdue]" {
		t.Fatalf("%v", a)
	}
	if g := s.asks(admin, "POST", run+"/retry", object{}); g.status != http.StatusOK {
		t.Fatalf("%d %s", g.status, g.body)
	}
	w.work()
	again := w.task("ask")
	if again.ID == first.ID || again.State != "open" {
		t.Fatalf("%s is %s", again.ID, again.State)
	}
	if err := w.decide(w.ctx, again, 0, "yes", "", rules.Person{ID: "usr-1", Name: "Budi", Roles: []string{"boss"}}); err != nil {
		t.Fatal(err)
	}
	w.work()
	w.wants(rules.Completed, "take t-1", "note t-1")
}

// 16: twenty people decide at once: one counts, and the others are told who it was.
func TestDecideAtOnce(t *testing.T) {
	w := play(t, asks(nil))
	w.box.has("t-1", 5)
	w.begins("t-1", nil).work()
	task := w.task("ask")
	var wg sync.WaitGroup
	errs := make([]error, 20)
	for i := range errs {
		wg.Go(func() {
			errs[i] = w.decide(w.ctx, task, 0, map[int]string{0: "yes", 1: "no"}[i%2], "alasan", rules.Person{ID: fmt.Sprint("usr-", i), Name: fmt.Sprint("Orang ", i), Roles: []string{"boss"}})
		})
	}
	wg.Wait()
	ok := 0
	for _, err := range errs {
		if err == nil {
			ok++
		} else if r, is := err.(*refused); !is || r.problem != "decided" || r.details[0].Params["by"] == nil {
			t.Errorf("%v", err)
		}
	}
	if ok != 1 {
		t.Errorf("%d decisions count", ok)
	}
}

func TestWhoDecides(t *testing.T) {
	w := play(t, asks(nil))
	w.box.has("t-1", 5)
	w.begins("t-1", nil).work()
	refuses := func(who rules.Person, outcome, note, problem string) {
		t.Helper()
		err := w.decide(w.ctx, w.task("ask"), 0, outcome, note, who)
		if r, is := err.(*refused); !is || r.problem != problem {
			t.Errorf("%s says %s: %v, want %s", who.ID, outcome, err, problem)
		}
	}
	refuses(rina, "yes", "", "own-work") // she made the thing
	refuses(tono, "yes", "", "not-yours")
	refuses(boss, "no", " ", "note")
	refuses(boss, "maybe", "", "input")

	// the boss is away, and Tono decides for them; when the boss loses the role, so does Tono
	if err := w.DB.Exec(`INSERT INTO "flow_absence" ("id", "person", "person_name", "roles", "substitute", "from_at", "until_at") VALUES (gen_random_uuid(), 'usr-boss', 'Bos', '{boss}', 'usr-tono', now() - interval '1 hour', now() + interval '1 hour')`).Error; err != nil {
		t.Fatal(err)
	}
	w.People = directory{"boss": {}}
	stand, err := w.standsIn(w.ctx, tono)
	if err != nil {
		t.Fatal(err)
	}
	refuses(stand, "yes", "", "not-yours")
	w.People = directory{"boss": {boss}}
	if stand, err = w.standsIn(w.ctx, tono); err != nil {
		t.Fatal(err)
	}
	if err := w.decide(w.ctx, w.task("ask"), 0, "yes", "", stand); err != nil {
		t.Fatal(err)
	}
	w.work()
	p := w.wants(rules.Completed, "take t-1", "note t-1")
	if by := p.run.Visits[1].Output; ref(by["by"])["name"] != "Tono" || ref(by["insteadOf"])["name"] != "Bos" {
		t.Errorf("decided by %v", by)
	}
}

// Nobody can decide: only who asked for it has the role.
func TestNobody(t *testing.T) {
	w := play(t, asks(nil))
	w.box.has("t-1", 5)
	w.begins("t-1", nil).work()
	if err := w.nobody(w.ctx); err != nil || w.only().run.Status != rules.Waiting {
		t.Fatalf("nobody can be asked about roles, but it is %s (%v)", w.only().run.Status, err)
	}
	w.People = directory{"boss": {rina, boss}}
	if err := w.nobody(w.ctx); err != nil || w.only().run.Status != rules.Waiting {
		t.Fatalf("%s %v", w.only().run.Status, err)
	}
	w.People = directory{"boss": {rina}}
	if err := w.nobody(w.ctx); err != nil {
		t.Fatal(err)
	}
	if v := w.only().at("ask"); v.Problem == nil || v.Problem.Code != "nobody" {
		t.Fatalf("%s", w.only().story())
	}
	// the task is still there, for whoever looks after processes to hand it over, and it is the same one after that
	s := w.serves()
	open := s.asks(admin, "GET", "/task?status=open", nil).list(t)
	if len(open) != 1 || len(s.asks(decider, "GET", "/task?mine=true", nil).list(t)) != 1 {
		t.Fatalf("%v", open)
	}
	path := "/task/" + open[0]["id"].(string)
	if g := s.asks(admin, "POST", path+"/handOver", object{"to": object{"person": "usr-tono", "name": "Tono"}, "reason": "Bos cuti"}); g.status != http.StatusOK || g.json(t)["state"] != "open" {
		t.Fatalf("%d %s", g.status, g.body)
	}
	if err := w.nobody(w.ctx); err != nil || w.only().run.Status != rules.Waiting {
		t.Fatalf("%s %v", w.only().run.Status, err)
	}
	if list := s.asks(caller{id: "usr-tono", name: "Tono"}, "GET", "/task?mine=true", nil).list(t); len(list) != 1 || "/task/"+list[0]["id"].(string) != path {
		t.Errorf("%v", list)
	}
}

// Nobody could decide, and then somebody is given the role: they answer, and nobody has to handle anything.
func TestNobodyUntilSomebodyIs(t *testing.T) {
	w := play(t, asks(nil))
	w.box.has("t-1", 5)
	w.begins("t-1", nil).work()
	w.People = directory{"boss": {rina}}
	if err := w.nobody(w.ctx); err != nil || w.only().run.Status != rules.Attention {
		t.Fatalf("%s %v", w.only().run.Status, err)
	}
	if err := w.decide(w.ctx, w.task("ask"), 0, "yes", "", boss); err != nil {
		t.Fatal(err)
	}
	w.work()
	w.wants(rules.Completed, "take t-1", "note t-1")
}

// Something that no machine can take back is a task for somebody.
func TestSomebodyTakesItBack(t *testing.T) {
	w := play(t, flow("tangan", onCreated, act("a", "note", "back", object{"undo": object{"by": object{"role": "helper"}, "text": "Telepon pemasok"}}),
		object{"id": "back", "type": "undo", "next": "stopped"}, object{"id": "stopped", "type": "end", "as": "stopped", "title": "Tidak jadi"}))
	w.box.has("t-1", 5)
	w.begins("t-1", nil).work()
	task := w.task("a")
	if task.Kind != "undo" || task.Title != "Telepon pemasok" {
		t.Fatalf("%+v", task)
	}
	if err := w.decide(w.ctx, task, 0, "done", "", tono); err != nil {
		t.Fatal(err)
	}
	w.work()
	w.wants(rules.Completed, "note t-1")
}
