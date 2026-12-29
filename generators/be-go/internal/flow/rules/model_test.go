package rules

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

// Three small models look at every order in which things can happen: a call with workers that die and
// answers that are lost, an event and the step that waits for it, and taking back at any moment. The
// decisions are those of this package; what the engine does with the database (claim, save, record) is
// played here, one transaction at a time. Each safeguard is also taken away, and then the model has to
// find the order that goes wrong; otherwise it would prove nothing.

type move[S any] struct {
	how string
	to  S
}

// explore visits everything that can be reached. It gives how to get to the first state that is wrong,
// or from which no end can be reached any more; and how many states there are.
func explore[S any](starts []S, next func(S) []move[S], wrong func(S) string, final func(S) bool) (string, int) {
	key := func(s S) string { b, _ := json.Marshal(s); return string(b) }
	type origin struct{ from, how string }
	seen, back := map[string]origin{}, map[string][]string{}
	var queue []S
	var ends []string
	for _, s := range starts {
		seen[key(s)] = origin{}
		queue = append(queue, s)
	}
	path := func(k string) string {
		var out []string
		for ; seen[k].from != ""; k = seen[k].from {
			out = append(out, seen[k].how)
		}
		slices.Reverse(out)
		return strings.Join(out, " → ")
	}
	for i := 0; i < len(queue); i++ {
		s := queue[i]
		k := key(s)
		if why := wrong(s); why != "" {
			return why + ": " + path(k), len(seen)
		}
		if final(s) {
			ends = append(ends, k)
		}
		for _, m := range next(s) {
			to := key(m.to)
			back[to] = append(back[to], k)
			if _, known := seen[to]; !known {
				seen[to] = origin{k, m.how}
				queue = append(queue, m.to)
			}
		}
	}
	can := map[string]bool{}
	for _, k := range ends {
		can[k] = true
	}
	for i := 0; i < len(ends); i++ {
		for _, k := range back[ends[i]] {
			if !can[k] {
				can[k] = true
				ends = append(ends, k)
			}
		}
	}
	for k := range seen {
		if !can[k] {
			return "no way to an end: " + path(k), len(seen)
		}
	}
	return "", len(seen)
}

// ── one call ──

type safeguards struct {
	sameKey, fence, freeze, gone, renew, lease, once bool
}

type request struct {
	Turn, Body int
	Key        string
	Gone       bool
}

type worker struct {
	Doing string // "", leased, saved, waits, has
	Turn  int
	Body  int
	Got   string
}

type callState struct {
	Run     *Run
	Free    bool // the lease is over, or there is none
	Body    int  // the request that was saved
	Data    int  // what a request would be made of now
	Stock   int
	Done    int // times that it was really done
	Known   map[string]request
	Said    map[string]string
	Net     []request
	Workers [2]worker
	Deaths  int
	Changes int
}

// all looks at many more orders and flows; FLOW_FULL=1 go test ./internal/flow/rules (under a minute).
var all = os.Getenv("FLOW_FULL") != ""

var turns, deaths = map[bool]int{false: 3, true: 4}[all], map[bool]int{false: 1, true: 2}[all]

var one = &Document{Name: "satu", Steps: []Step{{ID: "act", Type: "action", Action: "stock.productStock.reserve", Next: "done"}, {ID: "done", Type: "end"}}, Defaults: Defaults{Refused: ToAttention}}

func (s callState) copy() callState {
	s.Run = s.Run.clone()
	known, said := map[string]request{}, map[string]string{}
	for k, v := range s.Known {
		known[k] = v
	}
	for k, v := range s.Said {
		said[k] = v
	}
	s.Known, s.Said, s.Net = known, said, slices.Clone(s.Net)
	return s
}

func (s callState) visit() *Visit { return s.Run.Visits[0] }
func (s callState) open() bool    { return s.visit().Active() && s.visit().State != Stuck }

func newCall(cat *Catalog, stock int) callState {
	one.byID = map[string]*Step{"act": &one.Steps[0], "done": &one.Steps[1]}
	s := callState{Run: &Run{ID: "r", StartedAt: began, Start: object{"id": "1"}}, Free: true, Data: 1, Stock: stock, Known: map[string]request{}, Said: map[string]string{}}
	(&Machine{Doc: one, Cat: cat, Run: s.Run, Now: began}).Begin()
	s.Run.Log = nil
	return s
}

func (g safeguards) next(cat *Catalog, s callState) []move[callState] {
	var out []move[callState]
	do := func(how string, change func(*callState)) {
		n := s.copy()
		change(&n)
		n.Run.Log = nil
		if !n.open() {
			n.Free = true
		}
		slices.SortFunc(n.Workers[:], func(a, b worker) int { return strings.Compare(fmt.Sprint(a), fmt.Sprint(b)) })
		slices.SortFunc(n.Net, func(a, b request) int { return a.Turn - b.Turn })
		out = append(out, move[callState]{how, n})
	}
	turn := s.visit().Call.Turn
	running := slices.ContainsFunc(s.Workers[:], func(w worker) bool { return w.Turn == turn && (w.Doing == "saved" || w.Doing == "waits") }) ||
		slices.ContainsFunc(s.Net, func(r request) bool { return r.Turn == turn && !r.Gone })
	if !s.Free && s.open() && !(g.lease && running) {
		do("lease over", func(n *callState) { n.Free = true })
	}
	if s.Changes < 1 {
		do("stock changes", func(n *callState) { n.Stock, n.Changes = 1-n.Stock, 1 })
	}
	if !g.freeze && s.Data == 1 {
		do("data change", func(n *callState) { n.Data = 2 })
	}
	for i, w := range s.Workers {
		g.work(cat, s, i, w, do)
	}
	for i, r := range s.Net {
		g.component(s, i, r, do)
	}
	return out
}

func leaveNet(n *callState, turn int) {
	for i := range n.Net {
		if n.Net[i].Turn == turn {
			n.Net[i].Gone = true
		}
	}
}

func (g safeguards) work(cat *Catalog, s callState, i int, w worker, do func(string, func(*callState))) {
	machine := func(n *callState) *Machine { return &Machine{Doc: one, Cat: cat, Run: n.Run, Now: began} }
	name := fmt.Sprintf("turn %d ", w.Turn)
	switch w.Doing {
	case "":
		if s.open() && s.Free && s.visit().Call.Turn < turns {
			do("claimed", func(n *callState) {
				n.visit().Call.Turn++
				n.Free = false
				n.Workers[i] = worker{Doing: "leased", Turn: n.visit().Call.Turn}
			})
		}
		return
	case "leased":
		do(name+"saves the request", func(n *callState) {
			v := n.visit()
			n.Workers[i] = worker{}
			if !n.open() || g.fence && v.Call.Turn != w.Turn {
				return
			}
			machine(n).Sent(v, []byte("x"))
			v.Call.Attempts, v.Call.FirstAt, v.Call.LastAt, v.Due = 1, nil, nil, nil // time does not count here
			if g.renew && v.Call.Turn == w.Turn {
				n.Free = false
			}
			body := n.Data
			if g.freeze {
				if n.Body == 0 {
					n.Body = n.Data
				}
				body = n.Body
			}
			n.Workers[i] = worker{Doing: "saved", Turn: w.Turn, Body: body}
		})
	case "saved":
		do(name+"sends", func(n *callState) {
			key := n.Run.Key(n.visit())
			if !g.sameKey {
				key += fmt.Sprint(w.Turn)
			}
			n.Net = append(n.Net, request{Turn: w.Turn, Key: key, Body: w.Body})
			n.Workers[i].Doing = "waits"
		})
	case "waits":
		do(name+"gives up waiting", func(n *callState) {
			leaveNet(n, w.Turn)
			n.Workers[i] = worker{Doing: "has", Turn: w.Turn, Got: AnswerUnsure}
		})
	case "has":
		do(name+"records "+w.Got, func(n *callState) {
			v := n.visit()
			n.Workers[i] = worker{}
			if !n.open() || g.fence && v.Call.Turn != w.Turn {
				return
			}
			v.Call.FirstAt = &began
			machine(n).Answered(v, Answer{Kind: w.Got, Code: map[string]string{AnswerRefused: "not-enough"}[w.Got]})
			v.Call.FirstAt, v.Due = nil, nil
			n.Free = true
		})
	}
	if s.Deaths < deaths {
		do(name+"DIES", func(n *callState) {
			leaveNet(n, w.Turn)
			n.Workers[i] = worker{}
			n.Deaths++
		})
	}
}

func (g safeguards) component(s callState, i int, r request, do func(string, func(*callState))) {
	answer := func(n *callState, got string) {
		n.Net = slices.Delete(n.Net, i, i+1)
		for j, w := range n.Workers {
			if w.Doing == "waits" && w.Turn == r.Turn && !r.Gone {
				n.Workers[j] = worker{Doing: "has", Turn: r.Turn, Got: got}
			}
		}
	}
	name := fmt.Sprintf("request %d ", r.Turn)
	do(name+"is lost", func(n *callState) { answer(n, AnswerUnsure) })
	if r.Gone && g.gone {
		return
	}
	for _, lost := range []bool{false, true} {
		if r.Gone && !lost {
			continue
		}
		say := func(n *callState, got string) {
			if lost {
				got = AnswerUnsure
			}
			answer(n, got)
		}
		if old, known := s.Known[r.Key]; known {
			do(name+"is known", func(n *callState) {
				if old.Body != r.Body {
					say(n, AnswerWrong)
					return
				}
				say(n, n.Said[r.Key])
			})
			continue
		}
		if s.Stock > 0 {
			do(name+"is done", func(n *callState) {
				n.Known[r.Key], n.Said[r.Key] = r, AnswerDone
				n.Done++
				n.Stock = 0
				say(n, AnswerDone)
			})
			continue
		}
		do(name+"is refused", func(n *callState) {
			if g.once {
				n.Known[r.Key], n.Said[r.Key] = r, AnswerRefused
			}
			say(n, AnswerRefused)
		})
	}
}

func wrongCall(s callState) string {
	v := s.visit()
	switch {
	case s.Done > 1:
		return "done twice"
	case v.State == Done && s.Done != 1:
		return "recorded as done, but it was not"
	case v.State == Stuck && v.Problem.Code == "refused" && v.Problem.Params["code"] == "not-enough" && s.Done != 0:
		return "recorded as refused, but it was done"
	case v.State == Stuck && v.Problem.Params["code"] == nil:
		return "the same key with another request"
	}
	return ""
}

func TestModelOfACall(t *testing.T) {
	cat := catalog(t)
	base := safeguards{sameKey: true, fence: true, freeze: true, gone: true, renew: true, lease: true}
	without := func(change func(*safeguards)) safeguards { g := base; change(&g); return g }
	for _, c := range []struct {
		name string
		g    safeguards
		safe bool
	}{
		{"with time limits", base, true},
		{"one key, one answer", safeguards{sameKey: true, fence: true, freeze: true, once: true}, true},
		{"a new key each time", without(func(g *safeguards) { g.sameKey = false }), false},
		{"recorded by anybody", without(func(g *safeguards) { g.fence = false }), false},
		{"the request made anew", without(func(g *safeguards) { g.freeze = false }), false},
		{"saving does not renew the lease", without(func(g *safeguards) { g.renew = false }), false},
		{"the lease is shorter than a request", without(func(g *safeguards) { g.lease = false }), false},
		{"a request whose sender is gone is still done", without(func(g *safeguards) { g.gone = false }), false},
	} {
		at := time.Now()
		why, n := explore([]callState{newCall(cat, 1), newCall(cat, 0)}, func(s callState) []move[callState] { return c.g.next(cat, s) }, wrongCall,
			func(s callState) bool { return !s.open() || s.visit().Call.Turn >= turns })
		if (why == "") != c.safe {
			t.Errorf("%s: %q in %d states", c.name, why, n)
		}
		t.Logf("%-45s %6d states %5d ms  %s", c.name, n, time.Since(at).Milliseconds(), why)
	}
	if Patience+5*time.Second > Margin || Margin >= Lease { // what `lease` and `renew` stand for
		t.Error("a request can outlive the lease of its worker")
	}
}

// ── taking back ──

type undoState struct {
	Run   *Run
	Asked bool
	Done  map[string]int // what really happened, by step
	Back  map[string]int
	Sent  map[int]bool // calls on their way, by visit
	Did   map[int]bool // of those: it happened
}

func (s undoState) copy() undoState {
	s.Run = s.Run.clone()
	for _, m := range []*map[string]int{&s.Done, &s.Back} {
		c := map[string]int{}
		for k, v := range *m {
			c[k] = v
		}
		*m = c
	}
	for _, m := range []*map[int]bool{&s.Sent, &s.Did} {
		c := map[int]bool{}
		for k, v := range *m {
			c[k] = v
		}
		*m = c
	}
	return s
}

func undoFlow(t testing.TB) *Document {
	act := func(id, next string) object {
		return object{"id": id, "type": "action", "action": "stock.productStock.reserve", "next": next}
	}
	return parse(t, object{"apiVersion": "flow/v1", "kind": "Flow", "name": "balik", "steps": []any{
		act("a", "both"), object{"id": "both", "type": "parallel", "join": "done", "branches": []any{object{"next": "b1"}, object{"next": "b2"}}},
		act("b1", "done"), act("b2", "done"), object{"id": "done", "type": "end"}}})
}

func TestModelOfTakingBack(t *testing.T) {
	cat, d := catalog(t), undoFlow(t)
	machine := func(s *undoState) *Machine { return &Machine{Doc: d, Cat: cat, Run: s.Run, Now: began} }
	next := func(s undoState) []move[undoState] {
		var out []move[undoState]
		do := func(how string, change func(*undoState)) {
			n := s.copy()
			change(&n)
			n.Run.Log = nil
			out = append(out, move[undoState]{how, n})
		}
		if !s.Asked {
			do("CANCELLED", func(n *undoState) { n.Asked = true; machine(n).Cancel(true, nil, "") })
		}
		for i, v := range s.Run.Visits {
			if v.Call == nil {
				continue
			}
			name := v.Step + " " + v.Kind + " "
			if v.Active() && v.State == Ready {
				do(name+"sent", func(n *undoState) { machine(n).Sent(n.Run.Visits[i], []byte("x")); n.Sent[v.Seq] = true })
			}
			// what is on its way can still happen when the process has left the step
			if s.Sent[v.Seq] && !s.Did[v.Seq] {
				do(name+"happens", func(n *undoState) {
					n.Did[v.Seq] = true
					if v.Kind == kindUndo {
						n.Back[v.Step]++
					} else {
						n.Done[v.Step]++
					}
				})
				if v.Kind == kindDo {
					do(name+"is refused", func(n *undoState) {
						delete(n.Sent, v.Seq)
						machine(n).Answered(n.Run.Visits[i], Answer{Kind: AnswerRefused, Code: "not-enough"})
					})
				}
			}
			if s.Sent[v.Seq] && s.Did[v.Seq] {
				do(name+"recorded", func(n *undoState) {
					delete(n.Sent, v.Seq)
					machine(n).Answered(n.Run.Visits[i], Answer{Kind: AnswerDone, Output: object{"record": object{"id": v.Step}}})
				})
			}
		}
		return out
	}
	wrong := func(s undoState) string {
		for step, n := range s.Back {
			if n > s.Done[step] {
				return step + " taken back, but it was not done"
			}
		}
		for _, b := range []string{"b1", "b2"} {
			if s.Back["a"] > 0 && s.Done[b] > s.Back[b] {
				return "a taken back while " + b + " still holds"
			}
			if s.Run.Ended != nil && s.Run.Ended.As == "undone" && s.Done[b] != s.Back[b] {
				return "the process ended as undone, and " + b + " is left"
			}
		}
		return ""
	}
	start := undoState{Run: &Run{ID: "r", StartedAt: began, Start: object{"line": []any{object{"quantity": json.Number("1")}}}}, Done: map[string]int{}, Back: map[string]int{}, Sent: map[int]bool{}, Did: map[int]bool{}}
	machine(&start).Begin()
	start.Run.Log = nil
	final := func(s undoState) bool { return s.Run.Ended != nil && len(s.Sent) == 0 }
	why, n := explore([]undoState{start}, next, wrong, final)
	if why != "" || n < 100 {
		t.Errorf("%q in %d states", why, n)
	}
	t.Logf("taking back: %d states", n)

	// the two rules that this rests on, taken away
	settle := func(s undoState) []move[undoState] { // a call on its way is thought not to have happened
		out := next(s)
		for i := range out {
			if out[i].how == "CANCELLED" {
				n := s.copy()
				n.Asked = true
				for _, v := range n.Run.Visits {
					if v.State == Working {
						v.State = Ready
					}
				}
				machine(&n).Cancel(true, nil, "")
				n.Run.Log = nil
				out[i].to = n
			}
		}
		return out
	}
	if why, _ := explore([]undoState{start}, settle, wrong, final); why == "" {
		t.Error("the model does not see a call that was forgotten")
	}
	forwards := func(s undoState) []move[undoState] { // the first is taken back first
		out := next(s)
		for i := range out {
			for _, v := range out[i].to.Run.Visits {
				if u := out[i].to.Run.Visits[len(out[i].to.Run.Visits)-1]; u.Kind == kindUndo && u.State == Ready && v.Kind == kindDo && v.State == Done && v.Back != nil && v.Back.State == "possible" && v.End < out[i].to.Run.Visit(u.Of).End {
					out[i].to.Run.Visit(u.Of).Back.State, v.Back.State = "possible", "working"
					u.Of, u.Step, u.Call.Action = v.Seq, v.Step, v.Back.Action
				}
			}
		}
		return out
	}
	if why, _ := explore([]undoState{start}, forwards, wrong, final); why == "" {
		t.Error("the model does not see the wrong order")
	}
}

// ── an event, and the step that waits for it ──

type heard struct {
	ID         int
	Done, Busy bool
}

type listener struct {
	Doing string // "", has, saw
	Event int
	Match bool
}

type waitState struct {
	Run    *Run // nil: the step is not there yet
	Found  bool // when the step was made, an event was there
	Read   bool
	Look   bool // the new step still has to be looked at once more
	Events []heard
	Came   [2]int
	By     [2]listener
	Deaths int
	Nexts  int
}

func TestModelOfWaiting(t *testing.T) {
	cat := catalog(t)
	d := parse(t, object{"apiVersion": "flow/v1", "kind": "Flow", "name": "tunggu", "steps": []any{
		object{"id": "hear", "type": "waitEvent", "event": "order.productOrder.changed", "match": object{"event.id": "start.id"}, "next": "then"},
		object{"id": "then", "type": "wait", "for": "1d", "next": "done"}, object{"id": "done", "type": "end"}}})
	event := object{"id": "ord-1"}
	hear := func(n *waitState, lock bool, match bool) {
		m := &Machine{Doc: d, Cat: cat, Run: n.Run, Now: began}
		v := n.Run.Visits[0]
		if lock && m.Expects(v, "order.productOrder.changed", event) != 1 || !match {
			return
		}
		n.Nexts++
		if v.Active() {
			m.Happened(v, event)
			n.Run.Log = nil
		}
	}
	next := func(look, lock, once bool) func(waitState) []move[waitState] {
		return func(s waitState) []move[waitState] {
			var out []move[waitState]
			do := func(how string, change func(*waitState)) {
				n := s
				if s.Run != nil {
					n.Run = s.Run.clone()
				}
				n.Events = slices.Clone(s.Events)
				change(&n)
				slices.SortFunc(n.By[:], func(a, b listener) int { return strings.Compare(fmt.Sprint(a), fmt.Sprint(b)) })
				out = append(out, move[waitState]{how, n})
			}
			for id := range s.Came {
				if s.Came[id] < 2 {
					do(fmt.Sprintf("event %d comes", id), func(n *waitState) {
						n.Came[id]++
						if !once || !slices.ContainsFunc(n.Events, func(e heard) bool { return e.ID == id }) {
							n.Events = append(n.Events, heard{ID: id})
						}
					})
				}
			}
			if s.Run == nil && !s.Read {
				do("the step is made: looks for old events", func(n *waitState) { n.Read, n.Found = true, len(n.Events) > 0 })
			}
			if s.Run == nil && s.Read {
				do("the step is made: saved", func(n *waitState) {
					n.Run = &Run{ID: "r", StartedAt: began, Start: object{"id": "ord-1"}}
					(&Machine{Doc: d, Cat: cat, Run: n.Run, Now: began}).Begin()
					n.Run.Log = nil
					hear(n, true, n.Found)
					n.Look = look && !n.Found
				})
			}
			if s.Look {
				do("looks once more", func(n *waitState) { n.Look = false; hear(n, true, len(n.Events) > 0) })
			}
			for i, w := range s.By {
				switch w.Doing {
				case "":
					for k, e := range s.Events {
						if !e.Done && !e.Busy {
							do("event taken", func(n *waitState) { n.Events[k].Busy = true; n.By[i] = listener{Doing: "has", Event: k} })
						}
					}
				case "has":
					do("looks who waits", func(n *waitState) {
						n.By[i].Doing, n.By[i].Match = "saw", n.Run != nil && n.Run.Visits[0].Active()
					})
				case "saw":
					do("wakes the step", func(n *waitState) {
						if n.Run != nil {
							hear(n, lock, w.Match)
						}
						n.Events[w.Event].Done, n.Events[w.Event].Busy = true, false
						n.By[i] = listener{}
					})
				}
				if w.Doing != "" && s.Deaths < 2 {
					do("DIES", func(n *waitState) { n.Events[w.Event].Busy = false; n.By[i] = listener{}; n.Deaths++ })
				}
			}
			return out
		}
	}
	wrong := func(s waitState) string {
		twice := 0
		for _, e := range s.Events {
			if e.ID == 0 {
				twice++
			}
		}
		if s.Nexts > 1 {
			return "went on twice"
		}
		if twice > 1 {
			return "the same event is there twice"
		}
		return ""
	}
	final := func(s waitState) bool { return s.Nexts == 1 }
	for _, c := range []struct {
		name             string
		look, lock, once bool
		safe             bool
	}{{"as designed", true, true, true, true}, {"not looked at again", false, true, true, false}, {"without locking the process", true, false, true, false}, {"events not noted", true, true, false, false}} {
		why, n := explore([]waitState{{}}, next(c.look, c.lock, c.once), wrong, final)
		if (why == "") != c.safe {
			t.Errorf("%s: %q in %d states", c.name, why, n)
		}
		t.Logf("%-30s %5d states  %s", c.name, n, why)
	}
}
