//go:build integration

package flow

import (
	"context"
	"fmt"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"sync"
	"testing"
	"time"

	"example.com/svc/internal/platform/flow/rules"
)

// These scenarios run the engine in processes of their own and kill them. The box stays here, so it
// knows what really happened. They need the points at which a process can die: -tags flowfail.

// remote is the way to a box in another process.
type remote struct{ base string }

func (r remote) To(string) (*http.Client, string, error) { return http.DefaultClient, r.base, nil }

// TestEngineProcess is no test of its own: it is the process that the others start and kill.
func TestEngineProcess(t *testing.T) {
	base := os.Getenv("FLOW_BOX")
	if base == "" {
		t.Skip("only started by other tests")
	}
	e := engineOn(t, connect(t), nil, threeTakes(), fiveTakes())
	e.Peers = remote{base}
	_ = e.Run(context.Background())
}

func fiveTakes() object {
	return flow("lima", object{"event": "box.thing.stateChanged"}, act("a", "take", "b"), act("b", "take", "c"), act("c", "take", "d"), act("d", "take", "e"), act("e", "take", "done"), clone(done))
}

// serves makes the box reachable for other processes.
func (b *box) listens(t *testing.T) string {
	s := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		res, err := b.RoundTrip(r)
		if err != nil { // the connection breaks
			panic(http.ErrAbortHandler)
		}
		defer res.Body.Close()
		for k, v := range res.Header {
			rw.Header()[k] = v
		}
		rw.WriteHeader(res.StatusCode)
		buf := make([]byte, 32<<10)
		for {
			n, err := res.Body.Read(buf)
			_, _ = rw.Write(buf[:n])
			if err != nil {
				return
			}
		}
	}))
	t.Cleanup(s.Close)
	return s.URL
}

func engineProcess(t *testing.T, base, fail string) *exec.Cmd {
	t.Helper()
	c := exec.Command(os.Args[0], "-test.run=^TestEngineProcess$")
	c.Env = append(os.Environ(), "FLOW_BOX="+base, "FLOW_FAIL="+fail, "NO_PROXY=127.0.0.1", "TEST_DATABASE_URL="+databaseURL(t))
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	return c
}

// 8: the process dies at every point there is; another one goes on, and everything happened once.
func TestKilled(t *testing.T) {
	if _, err := url.Parse(databaseURL(t)); err != nil {
		t.Fatal(err)
	}
	for _, point := range []string{"event", "claim", "claimed", "saved", "answered", "recording", "recorded"} {
		for _, n := range []int{1, 2, 3} {
			w := play(t, threeTakes(), fiveTakes())
			w.box.has("t-1", 9)
			base := w.box.listens(t)
			w.begins("t-1", nil)
			first := engineProcess(t, base, point+":"+strconv.Itoa(n))
			died := make(chan error, 1)
			go func() { died <- first.Wait() }()
			select {
			case <-died:
			case <-time.After(20 * time.Second):
				if point != "event" || n == 1 { // there is only one event
					t.Errorf("%s: it never came to %s the %d. time", point, point, n)
				}
				_ = first.Process.Kill()
				<-died
			}
			w.later(61 * time.Second) // the lease of the dead one is over
			second := engineProcess(t, base, "")
			w.until("the end after dying at "+point, func() bool { all := w.runs(); return len(all) == 1 && all[0].run.Ended != nil })
			_ = second.Process.Kill()
			_ = second.Wait()
			w.wants(rules.Completed, "take t-1", "take t-1", "take t-1")
		}
	}
}

// Three processes are killed at random, again and again, while many processes are under way.
func TestKilledAtRandom(t *testing.T) { several(t, 200, 40*time.Second, true) }

// 20: three copies share the work.
func TestSeveralInstances(t *testing.T) { several(t, 500, 0, false) }

func several(t *testing.T, runs int, killing time.Duration, lossy bool) {
	w := play(t, threeTakes(), fiveTakes())
	if lossy {
		w.box.how = func(*http.Request, string) string {
			return []string{"", "", "", "", "", "unheard", "lost", "busy"}[rand.IntN(8)]
		}
	}
	base := w.box.listens(t)
	for i := range runs {
		id := fmt.Sprintf("t-%d", i)
		w.box.has(id, 10)
		w.happens("stateChanged", object{"id": id, "name": id})
	}
	var mu sync.Mutex
	copies := make([]*exec.Cmd, 3)
	for i := range copies {
		copies[i] = engineProcess(t, base, "")
	}
	t.Cleanup(func() {
		mu.Lock()
		defer mu.Unlock()
		for _, c := range copies {
			_ = c.Process.Kill()
			_ = c.Wait()
		}
	})
	kills := 0
	for end := time.Now().Add(killing); time.Now().Before(end); {
		time.Sleep(time.Duration(200+rand.IntN(1500)) * time.Millisecond)
		mu.Lock()
		i := rand.IntN(len(copies))
		_ = copies[i].Process.Kill()
		_ = copies[i].Wait()
		copies[i] = engineProcess(t, base, "")
		kills++
		mu.Unlock()
		if kills%6 == 0 { // time passes, so what the dead ones held is free again
			w.DB.Exec(`UPDATE "flow_step" SET "due_at" = "due_at" - interval '61 seconds' WHERE "due_at" IS NOT NULL`)
		}
	}
	w.box.mu.Lock()
	w.box.how = nil
	w.box.mu.Unlock()
	began := time.Now()
	for time.Since(began) < 4*time.Minute && w.number(`SELECT count(*) FROM "flow_run" WHERE "ended_at" IS NOT NULL`) < int64(runs) {
		time.Sleep(500 * time.Millisecond)
		if killing > 0 {
			w.DB.Exec(`UPDATE "flow_step" SET "due_at" = "due_at" - interval '61 seconds' WHERE "due_at" IS NOT NULL`)
			w.DB.Exec(`UPDATE "flow_event" SET "due_at" = "due_at" - interval '61 seconds' WHERE "state" = 'waiting'`)
		}
	}
	if n := w.number(`SELECT count(*) FROM "flow_run" WHERE "ended"->>'as' = 'completed'`); n != int64(runs) {
		t.Errorf("%d of %d processes completed after %d kills", n, runs, kills)
	}
	wrong := 0
	did := map[string]int{}
	for _, x := range w.box.effects() {
		did[x]++
	}
	for i := range runs {
		if n := did[fmt.Sprintf("take t-%d", i)]; n != 5 {
			wrong++
			t.Logf("t-%d was taken %d times", i, n)
		}
	}
	if wrong > 0 {
		t.Errorf("%d of %d processes did something not exactly once", wrong, runs)
	}
	t.Logf("%d processes, %d effects, %d kills, %d requests", runs, len(w.box.effects()), kills, len(w.box.asked))
}

// Thousands of processes: how much one process of the application does in a second.
func TestManyRuns(t *testing.T) {
	const runs = 5000
	w := play(t, fiveTakes())
	for i := range runs {
		w.box.has(fmt.Sprintf("t-%d", i), 10)
	}
	for part := range slices.Chunk(slices.Collect(func(yield func(int) bool) {
		for i := range runs {
			if !yield(i) {
				return
			}
		}
	}), 500) {
		for _, i := range part {
			id := fmt.Sprintf("t-%d", i)
			w.happens("stateChanged", object{"id": id, "name": id})
		}
	}
	w.Workers = 8
	began := time.Now()
	w.run()
	for w.number(`SELECT count(*) FROM "flow_run" WHERE "ended_at" IS NOT NULL`) < runs {
		if time.Since(began) > 10*time.Minute {
			t.Fatalf("%d ended after ten minutes", w.number(`SELECT count(*) FROM "flow_run" WHERE "ended_at" IS NOT NULL`))
		}
		time.Sleep(time.Second)
	}
	took := time.Since(began)
	if n := len(w.box.effects()); n != runs*5 {
		t.Errorf("%d effects, want %d", n, runs*5)
	}
	rate := float64(runs*5) / took.Seconds()
	t.Logf("%d processes of 5 steps in %s: %.0f steps a second", runs, took.Round(time.Second), rate)
	if rate < 50 {
		t.Errorf("only %.0f steps a second", rate)
	}
}
