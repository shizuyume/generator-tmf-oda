//go:build integration

package flow

import (
	"net/http"
	"strings"
	"testing"

	"github.com/prometheus/client_golang/prometheus"
	dto "github.com/prometheus/client_model/go"
)

// T13: the process after the ten thousandth waits until there is room, and then begins by itself.
func TestTooManyAtOnce(t *testing.T) {
	w := play(t, asks(nil), threeTakes())
	w.box.has("t-1", 5).has("t-2", 5)
	w.begins("t-1", nil).work()
	first := w.runs()
	err := w.DB.Exec(`INSERT INTO "flow_run" OVERRIDING SYSTEM VALUE SELECT (jsonb_populate_record(NULL::"flow_run", to_jsonb(r) || jsonb_build_object('id', gen_random_uuid(), 'number', 100 + n, 'key', 'k-' || n, 'event_id', NULL))).*
		FROM (SELECT * FROM "flow_run" WHERE "ended_at" IS NULL LIMIT 1) r, generate_series(1, ?) n`, mostLive-1).Error
	if err != nil {
		t.Fatal(err)
	}
	w.begins("t-2", nil).work()
	held := `SELECT count(*) FROM "flow_run" WHERE "status" = 'held'`
	if n := w.number(held); n != 2 { // both flows begin with a thing
		t.Fatalf("%d are held", n)
	}
	if err := w.fill(w.ctx); err != nil {
		t.Fatal(err)
	}
	if n := w.number(held); n != 2 {
		t.Errorf("%d are held, and there is no room", n)
	}
	w.DB.Exec(`UPDATE "flow_run" SET "ended_at" = now(), "status" = 'completed' WHERE "key" LIKE 'k-%'`)
	if err := w.fill(w.ctx); err != nil {
		t.Fatal(err)
	}
	w.work()
	if n := w.number(held); n != 0 {
		t.Errorf("%d are held though there is room", n)
	}
	if n := w.box.count("take t-2"); n != 4 {
		t.Errorf("t-2 was taken %d times after %d processes", n, len(first))
	}
}

// What a process would have to remember has an end too, and so has the text of a flow.
func TestTooLarge(t *testing.T) {
	w := play(t, flow("besar", object{"event": "box.thing.created"}, object{"id": "look", "type": "find", "find": "box.thing.find", "where": object{"id": object{"from": "start.id"}}, "none": "done", "next": "say"},
		act("say", "note", "done", object{"input": object{"record": object{"from": "start"}, "text": object{"text": "{steps.look.state}"}}}), clone(done)))
	w.box.has("t-1", 1)
	w.box.mu.Lock()
	w.box.things["t-1"]["state"] = strings.Repeat("x", largestFound)
	w.box.mu.Unlock()
	w.begins("t-1", nil).work()
	if v := w.only().at("look"); v == nil || v.Problem == nil || v.Problem.Code != "too-long" {
		t.Errorf("%s", w.only().story())
	}
	s := w.serves()
	document := s.asks(admin, "GET", "/flow/besar/draft", nil).json(t)["document"].(object)
	document["description"] = strings.Repeat("x", 300<<10)
	s.refuses(http.StatusBadRequest, "shape", admin, "PUT", "/flow/besar/draft", object{"document": document}, "If-Match", `"0"`)
}

// The numbers for whoever watches the application: what ended, what was asked, and what is under way.
func TestNumbers(t *testing.T) {
	w := play(t, asks(nil), threeTakes())
	w.box.has("t-1", 9)
	w.begins("t-1", nil).work()
	if err := w.measure(w.ctx); err != nil {
		t.Fatal(err)
	}
	registry := prometheus.NewRegistry()
	registry.MustRegister(w.Collectors()...)
	found, err := registry.Gather()
	if err != nil {
		t.Fatal(err)
	}
	value := func(name string, labels ...string) float64 {
		for _, f := range found {
			if f.GetName() != name {
				continue
			}
			for _, m := range f.GetMetric() {
				if has := labelsOf(m); strings.Join(labels, ",") == has {
					return m.GetCounter().GetValue() + m.GetGauge().GetValue()
				}
			}
		}
		return -1
	}
	for _, c := range []struct {
		want   float64
		name   string
		labels []string
	}{
		{4, "flow_steps_total", []string{"done", "action"}}, // three takes, and the one before somebody is asked
		{4, "flow_calls_total", []string{"box", "done"}},
		{1, "flow_runs", []string{"tanya", "waiting"}},
		{-1, "flow_runs", []string{"tiga", "completed"}}, // only those under way
		{0, "flow_events_failed", nil},
	} {
		if got := value(c.name, c.labels...); got != c.want {
			t.Errorf("%s%v is %v, not %v", c.name, c.labels, got, c.want)
		}
	}
}

func labelsOf(m *dto.Metric) string {
	out := make([]string, 0, 2)
	for _, l := range m.GetLabel() {
		out = append(out, l.GetValue())
	}
	return strings.Join(out, ",")
}
