package rules

import (
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
	"time"
)

// author writes random flows of every type of step that can be published.
type author struct {
	*rand.Rand
	n     int
	steps []any
}

func (a *author) id(kind string) string {
	a.n++
	return fmt.Sprintf("%s-%d", kind, a.n)
}

func (a *author) add(s object) string {
	s["title"] = s["id"]
	a.steps = append(a.steps, s)
	return s["id"].(string)
}

// block writes steps that lead to next, and gives the first of them. In a branch nothing ends.
func (a *author) block(next string, depth int, branch bool) string {
	for range 1 + a.IntN(3) {
		next = a.step(next, depth, branch)
	}
	return next
}

func (a *author) elsewhere(next string) string {
	return []string{next, next, "undo", "attention"}[a.IntN(4)]
}

func (a *author) step(next string, depth int, branch bool) string {
	id, kind := "", a.IntN(11)
	if depth > 3 {
		kind = a.IntN(6)
	}
	switch kind {
	case 0, 1, 2:
		id = a.id("act")
		s := object{"id": id, "type": "action", "next": next, "refused": object{"not-enough": a.elsewhere(next)}}
		if a.IntN(3) == 0 {
			s["action"], s["input"] = "procurement.purchaseOrder.send", object{"record": object{"from": "start"}}
			s["undo"] = []any{"none", object{"by": object{"role": "gudang"}, "text": "Kembalikan"}}[a.IntN(2)]
			s["refused"] = object{"status": a.elsewhere(next)}
		} else {
			s["action"], s["input"] = "stock.productStock.reserve", object{"items": object{"each": "start.line", "as": object{"product": object{"value": object{"id": "off"}}, "quantity": object{"from": "item.quantity"}}}}
		}
		if a.IntN(4) == 0 {
			s["failed"] = a.elsewhere(next)
		}
		return a.add(s)
	case 3:
		return a.add(object{"id": a.id("wait"), "type": "wait", "for": "1h", "next": next})
	case 4:
		return a.add(object{"id": a.id("find"), "type": "find", "find": "procurement.purchaseOrder.find", "where": object{"id": object{"from": "start.id"}}, "next": next, "none": a.elsewhere(next)})
	case 5:
		return a.add(object{"id": a.id("event"), "type": "waitEvent", "event": "procurement.purchaseOrder.changed", "match": object{"event.id": "start.id"}, "due": "2h", "overdue": object{"next": a.elsewhere(next)}, "next": next})
	case 6:
		s := object{"id": a.id("if"), "type": "decision"}
		s["branches"] = []any{object{"title": "besar", "when": object{"field": "start.totalAmount", "moreThan": json.Number(fmt.Sprint(a.IntN(100)))}, "next": a.block(next, depth+1, branch)}}
		s["otherwise"] = object{"next": a.block(next, depth+1, branch)}
		return a.add(s)
	case 7:
		return a.add(object{"id": a.id("ask"), "type": "approval", "who": object{"role": "direktur"}, "due": "1d", "remind": []any{"2h", "1h"}, "overdue": object{"next": a.elsewhere(next)},
			"outcomes": []any{object{"id": "yes", "title": "Ya", "next": a.block(next, depth+1, branch)}, object{"id": "no", "title": "Tidak", "next": a.elsewhere(next)}}})
	case 8:
		return a.add(object{"id": a.id("both"), "type": "parallel", "join": next, "branches": []any{object{"title": "a", "next": a.block(next, depth+1, true)}, object{"title": "b", "next": a.block(next, depth+1, true)}}})
	case 9:
		return a.add(object{"id": a.id("rows"), "type": "each", "rows": "start.line", "atOnce": json.Number(fmt.Sprint(1 + a.IntN(3))), "do": a.block(next, depth+1, true), "join": next})
	}
	if branch {
		return next
	}
	if a.IntN(2) == 0 {
		next = a.add(object{"id": a.id("stop"), "type": "end", "as": "stopped"})
	}
	return a.add(object{"id": a.id("back"), "type": "undo", "next": next})
}

func (a *author) flow(t *testing.T) *Document {
	first := ""
	for len(a.steps) == 0 || len(a.steps) > 100 { // no flow may have more
		a.steps = nil
		first = a.block(a.block(a.add(object{"id": "done", "type": "end"}), 0, false), 0, false)
	}
	defaults := []object{{}, {"refused": "undo"}, {"failed": "undo"}}[a.IntN(3)]
	raw := object{"apiVersion": "flow/v1", "kind": "Flow", "name": "acak", "title": "Acak", "defaults": defaults,
		"start": object{"event": "procurement.purchaseOrder.created", "next": first}, "steps": a.steps}
	g := newGraph(parse(t, raw)) // a way that always takes everything back leaves steps behind that nobody reaches
	raw["steps"] = slices.DeleteFunc(a.steps, func(s any) bool { return !g.reached(s.(object)["id"].(string)) })
	return parse(t, raw)
}

// Random flows with random answers (ten thousand with FLOW_FULL=1): every process ends, what was done is taken back exactly
// when it should be, and what somebody was told would follow is what followed.
func TestRandomFlows(t *testing.T) {
	flows, cat := 1000, catalog(t)
	if all {
		flows = 10000
	}
	count := map[string]int{}
	for seed := range flows {
		a := &author{Rand: rand.New(rand.NewPCG(uint64(seed), 1))}
		d := a.flow(t)
		if problems := Check(d, cat, "id"); Broken(problems) {
			t.Fatalf("seed %d cannot be published: %v", seed, said(problems))
		}
		for _, s := range d.Steps {
			count[s.Type]++
		}
		p := &player{t: t, Rand: a.Rand, seed: seed, well: seed%3 == 0, Machine: &Machine{Doc: d, Cat: cat, Zone: jakarta, Now: began,
			Run: &Run{ID: fmt.Sprint(seed), StartedAt: began, Start: object{"id": "po-1", "totalAmount": json.Number(fmt.Sprint(a.IntN(100))), "line": []any{object{"quantity": json.Number("1")}, object{"quantity": json.Number("2")}}[:a.IntN(3)]}}}}
		p.play()
		count[p.Run.Ended.As]++
		count["foreseen"] += p.foreseen
	}
	t.Logf("%v", count)
	for _, want := range []string{"action", "find", "decision", "approval", "wait", "waitEvent", "parallel", "each", "undo", "end", "completed", "stopped", "undone", "cancelled", "foreseen"} {
		if count[want] < flows/200 {
			t.Errorf("only %d times %s", count[want], want)
		}
	}
}

// player answers everything a process asks for, by chance.
type player struct {
	*Machine
	*rand.Rand
	t        *testing.T
	seed     int
	well     bool // nothing goes wrong
	effects  map[int]int
	foreseen int
}

func (p *player) fail(format string, args ...any) {
	p.t.Helper()
	p.t.Fatalf("seed %d: %s\n%s", p.seed, fmt.Sprintf(format, args...), p.story())
}

func (p *player) story() string {
	var b strings.Builder
	for _, v := range p.Run.Visits {
		fmt.Fprintf(&b, "%3d %-10s %-14s %-4s %-8s end %d exit %s\n", v.Seq, v.Step, v.Place, v.Kind, v.State, v.End, v.Exit)
	}
	return b.String()
}

func (p *player) play() {
	p.effects = map[int]int{}
	p.Begin()
	for range 3000 {
		if p.Run.Ended != nil {
			p.fair()
			return
		}
		active := p.Run.active()
		var able []*Visit
		for _, v := range active {
			if v.Rows == nil && !(p.Run.Undo != nil && v.Seq == p.Run.Undo.Visit) {
				able = append(able, v)
			}
		}
		if len(able) == 0 {
			p.fail("nothing goes on: %s", p.Run.Status)
		}
		p.Now = p.Now.Add(time.Minute)
		if !p.well && p.IntN(200) == 0 && p.Run.Undo == nil {
			p.Cancel(p.IntN(2) == 0, object{"id": "usr"}, "cukup")
			continue
		}
		p.go1(able[p.IntN(len(able))])
	}
	p.fail("it does not end")
}

func (p *player) go1(v *Visit) {
	s := p.Doc.Step(v.Step)
	switch {
	case v.State == Stuck:
		if v.Allows("skip") && p.IntN(2) == 0 {
			p.Skip(v, object{"record": object{"id": "x"}}, object{"id": "usr"}, "beres")
		} else if v.Allows("retry") {
			p.Retry(v, nil, p.IntN(2) == 0 && !v.unsure())
		} else {
			p.Cancel(true, nil, "macet")
		}
	case v.Call != nil:
		p.component(v)
	case v.Kind == kindUndo:
		p.Decide(v, "done", "", Person{ID: "usr"}, nil)
	case s.Type == "approval" && p.IntN(4) > 0:
		p.told(v, s.Outcomes[p.IntN(2)].ID)
	case s.Type == "waitEvent" && p.IntN(3) > 0:
		p.Happened(v, object{"id": "po-1"})
	case v.Due != nil:
		p.Now = maxTime(p.Now, *v.Due)
		p.Wake(v)
	default:
		p.fail("nothing to do at %s %s", v.Step, v.State)
	}
}

func (v *Visit) unsure() bool { return v.Call != nil && v.Call.Unsure }

// component does or refuses what it is asked for; it does the same key once.
func (p *player) component(v *Visit) {
	if v.Due != nil {
		p.Now = maxTime(p.Now, *v.Due)
	}
	if _, ok := p.Prepare(v); !ok { // the list was empty
		if v.Problem.Code != "input" {
			p.fail("inputs of %s: %+v", v.Step, v.Problem)
		}
		return
	}
	p.Sent(v, []byte("{}"))
	done := Answer{Kind: AnswerDone, Output: object{"record": object{"id": v.Step}}, Rows: []any{object{"id": "po-1"}}}
	refusal := map[bool]string{true: "status", false: "not-enough"}[strings.HasSuffix(v.Call.Action, ".send")]
	chance := p.IntN(12)
	if p.well || v.Kind == kindUndo && chance < 5 {
		chance = 12
	}
	was := p.effects[v.Seq*100+v.Call.Round]
	switch {
	case was > 0: // it was done before: the same key, the same answer
		p.Answered(v, done)
	case chance == 0 && p.Doc.Step(v.Step).Type == "action" && v.Kind == kindDo:
		p.Answered(v, Answer{Kind: AnswerRefused, Code: refusal})
	case chance == 1:
		p.Answered(v, Answer{Kind: AnswerBusy})
	case chance == 2:
		p.Answered(v, Answer{Kind: AnswerWrong})
	case chance == 3:
		p.Answered(v, Answer{Kind: AnswerUnsure})
	case chance == 4: // done, and the answer is lost
		p.effects[v.Seq*100+v.Call.Round]++
		p.Answered(v, Answer{Kind: AnswerUnsure})
	default:
		p.effects[v.Seq*100+v.Call.Round]++
		p.Answered(v, done)
	}
}

// told decides, and then compares what follows with what somebody was told before.
func (p *player) told(v *Visit, outcome string) {
	then := p.Foresee(v, outcome)
	alone := len(p.Run.active()) == 1
	p.Decide(v, outcome, "", Person{ID: "usr"}, nil)
	if !p.well || !alone {
		return
	}
	p.foreseen++
	from, title := len(p.Run.Visits), func(v *Visit) string { return p.Doc.Step(v.Step).Called() }
	_ = from
	var did []string
	seen := map[int]bool{}
	for range 200 {
		i := slices.IndexFunc(p.Run.Visits, p.Calls)
		if i < 0 {
			i = slices.IndexFunc(p.Run.Visits, func(x *Visit) bool { return x.Active() && x.Kind == kindUndo })
		}
		if i < 0 {
			break
		}
		x := p.Run.Visits[i]
		if x.Seq > v.End && !seen[x.Seq] && len(did) < len(then) {
			seen[x.Seq] = true
			if x.Kind == kindUndo {
				did = append(did, "undo")
			} else if p.Doc.Step(x.Step).Type == "action" {
				did = append(did, "do "+title(x))
			}
		}
		if p.Run.Ended != nil || overAt(then, did) {
			break
		}
		p.go1(x)
	}
	var want []string
	for _, x := range then {
		switch x.Kind {
		case "undo":
			want = append(want, "undo")
		case "do":
			want = append(want, "do "+x.Title)
		}
	}
	if n := len(want); n > 0 && then[len(then)-1].Kind == "do" { // it ended at branches, rows, or another flow
		want = want[:n-1]
	}
	if len(did) < len(want) || !slices.Equal(did[:len(want)], want) {
		p.fail("%s to %s was said to lead to %+v, but %v followed", outcome, v.Step, then, did)
	}
	if last := then[len(then)-1]; last.Kind == "end" && (p.Run.Ended == nil || p.Run.Ended.As != last.As) {
		p.fail("%s to %s was said to end %q, but it is %s", outcome, v.Step, last.As, p.Run.Status)
	}
}

// overAt: everything that was foreseen has begun.
func overAt(then []Then, did []string) bool {
	n := 0
	for _, x := range then {
		if x.Kind == "undo" || x.Kind == "do" {
			n++
		}
	}
	last := then[len(then)-1].Kind
	return last != "end" && len(did) >= n
}

// fair checks a process that ended: no visit is left open, no key was used twice, and when everything
// was taken back, everything that could be was.
func (p *player) fair() {
	for _, v := range p.Run.Visits {
		if v.Active() {
			p.fail("%s is still open", v.Step)
		}
	}
	for key, n := range p.effects {
		if n > 1 {
			p.fail("%d was done %d times", key, n)
		}
	}
	if p.Run.Ended.As != "undone" {
		return
	}
	last := 1 << 30 // of one time that the process took things back: from the last to the first
	for _, v := range p.Run.Visits {
		switch {
		case v.Kind == kindDo && v.State == Done && v.Back != nil && v.Back.State == "possible":
			p.fail("%s was done and not taken back", v.Step)
		case v.Kind == kindDo:
			last = 1 << 30
		case p.Run.Visit(v.Of).End > last:
			p.fail("%s was taken back too late", v.Step)
		default:
			last = p.Run.Visit(v.Of).End
		}
	}
}
