package rules

import (
	"cmp"
	"slices"
	"time"

	"tmfoda/internal/when"
)

// TryAnswer is what somebody says would happen at a step.
type TryAnswer struct {
	Refused string         `json:"refused,omitempty"` // a reason of the component
	Output  map[string]any `json:"output,omitempty"`
	Outcome string         `json:"outcome,omitempty"` // of an approval
	Note    string         `json:"note,omitempty"`
	Event   map[string]any `json:"event,omitempty"`
	Overdue bool           `json:"overdue,omitempty"`
	None    bool           `json:"none,omitempty"` // nothing was found
	Rows    []any          `json:"rows,omitempty"`
	Failed  bool           `json:"failed,omitempty"`  // it did not answer
	Stopped bool           `json:"stopped,omitempty"` // the other flow did not complete
}

// Trial is what would have happened.
type Trial struct {
	End      map[string]any   `json:"end"`
	Problems []Problem        `json:"problems"`
	Steps    []map[string]any `json:"steps"`
}

const mostTried = 300 // steps of a trial

// Try runs a flow in memory: nothing is written and no component is called. What nobody answers for goes
// well, with the examples of the components. now is where its clock begins.
func Try(d *Document, cat *Catalog, start map[string]any, answers map[string]TryAnswer, now time.Time, zone *time.Location, language string) Trial {
	out := Trial{Problems: []Problem{}, Steps: []map[string]any{}}
	m := &Machine{Doc: d, Cat: cat, Run: &Run{ID: "try", StartedAt: now, Start: start}, Now: now, Zone: zone}
	m.Begin()
	for range mostTried {
		if m.Run.Ended != nil || !m.advance(answers) {
			break
		}
	}
	visits := slices.Clone(m.Run.Visits)
	slices.SortStableFunc(visits, func(a, b *Visit) int { return cmp.Compare(ended(a), ended(b)) })
	var end any
	for _, v := range visits {
		if d.Step(v.Step).Type == "end" { // it is where the way leads, not a step on it
			end = v.Step
			continue
		}
		out.Steps = append(out.Steps, m.tried(v, language))
	}
	if e := m.Run.Ended; e != nil {
		out.End = map[string]any{"title": e.Title, "as": e.As, "step": end}
		return out
	}
	for _, v := range m.Run.active() {
		if v.State == Stuck {
			out.Problems = append(out.Problems, Problem{Step: v.Step, Code: v.Problem.Code, Level: LevelError, Params: v.Problem.Params})
		}
	}
	return out
}

func ended(v *Visit) int {
	if v.Active() {
		return 1 << 30
	}
	return v.End
}

// advance does the next thing: what can be done now, or else what comes first in time.
func (m *Machine) advance(answers map[string]TryAnswer) bool {
	var next *Visit
	for _, v := range m.Run.active() {
		if v.State == Stuck || v.Rows != nil || m.Run.Undo != nil && v.Seq == m.Run.Undo.Visit {
			continue
		}
		if next == nil || m.moment0(v, answers).Before(m.moment0(next, answers)) {
			next = v
		}
	}
	if next == nil {
		return false
	}
	if at := m.moment0(next, answers); at.After(m.Now) {
		m.Now = at
	}
	return m.answer(next, answers[next.Step])
}

// moment0 is when a visit goes on: at once, unless it waits for a time, or nobody answers.
func (m *Machine) moment0(v *Visit, answers map[string]TryAnswer) time.Time {
	s := m.Doc.Step(v.Step)
	if v.Wait != nil && v.Wait.Until != nil && (s.Type == "wait" || answers[v.Step].Overdue) {
		return *v.Wait.Until
	}
	return v.StartedAt
}

// answer has a step go on as somebody says, or well. false: there is no answer to it.
func (m *Machine) answer(v *Visit, a TryAnswer) bool {
	s := m.Doc.Step(v.Step)
	switch {
	case v.Kind == kindUndo:
		m.tookBack(v)
	case v.Call != nil:
		if in, ok := m.Prepare(v); ok {
			v.Input = in
			m.Sent(v, []byte("{}"))
			m.Answered(v, m.reply(v, s, a))
		}
		return true
	case s.Type == "flow":
		m.Run.Children = nil
		m.ChildEnded(v, map[bool]string{true: "stopped", false: "completed"}[a.Stopped])
	case s.Type == "wait" || a.Overdue:
		if a.Overdue && (v.Wait.Until == nil || s.Overdue == nil) {
			return false // it waits for ever
		}
		m.Now = maxTime(m.Now, *v.Wait.Until)
		m.Wake(v)
	case s.Type == "approval":
		m.Decide(v, either(a.Outcome, s.Outcomes[0].ID), a.Note, Person{}, nil)
	case s.Type == "waitEvent":
		event := a.Event
		if event == nil {
			event = map[string]any{}
		}
		m.Happened(v, event)
	default:
		return false
	}
	m.settle()
	return true
}

func maxTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return b
	}
	return a
}

// reply is the answer of a component in a trial.
func (m *Machine) reply(v *Visit, s *Step, a TryAnswer) Answer {
	switch {
	case a.Refused != "":
		return Answer{Kind: AnswerRefused, Code: a.Refused}
	case a.Failed:
		away := Answer{Kind: AnswerAway}
		m.Now = m.Now.Add(m.patience(v, s, away)) // so long it is repeated
		return away
	case s.Type == "find":
		rows := a.Rows
		if rows == nil && a.Output != nil {
			rows = []any{a.Output}
		}
		if rows == nil && !a.None {
			rows = []any{map[string]any{"id": "contoh"}}
		}
		return Answer{Kind: AnswerDone, Rows: rows}
	}
	out := a.Output
	if out == nil {
		out = map[string]any{"record": map[string]any{"id": "contoh"}}
	}
	if action := m.Cat.Action(v.Call.Action); a.Output == nil && action != nil {
		if r := m.Cat.Resource(resultOf(action)); r != nil {
			out["record"] = map[string]any{"id": "contoh", "name": r.Title}
		}
	}
	return Answer{Kind: AnswerDone, Output: out}
}

func resultOf(a *Action) string {
	if f := a.Output.Get("record"); f != nil && len(f.To) == 1 {
		return f.To[0]
	}
	return a.Resource
}

// tried is one step of a trial as the API gives it.
func (m *Machine) tried(v *Visit, language string) map[string]any {
	s := m.Doc.Step(v.Step)
	in, _ := m.Fields(s)
	out := map[string]any{"step": v.Step, "title": s.Called(), "type": s.Type, "result": v.State, "kind": v.Kind,
		"input": m.Cat.ShownAll(v.Input, in, true), "after": Span(m.Now.Sub(m.Run.StartedAt))}
	if row := m.Doc.Row(v); row > 0 {
		out["row"] = row
	}
	if v.EndedAt != nil {
		out["after"] = Span(v.EndedAt.Sub(m.Run.StartedAt))
	}
	if v.Kind == kindUndo {
		out["title"] = either(m.Run.Visit(v.Of).Back.Title, s.Called())
		return out
	}
	if v.State == TakenBack { // it was done; taking it back is a line of its own
		out["result"] = Done
	}
	switch v.Exit {
	case "overdue.next":
		out["result"] = "overdue"
	case "none", "failed", "stopped":
		out["result"] = v.Exit
	}
	if refused := m.RefusedWith(v); refused != nil {
		out["refused"] = refused
	}
	if chose := m.Chosen(v, language); chose != nil {
		out["chose"] = chose
	}
	if outcome, ok := v.Output["outcome"].(string); ok && s.Type == "approval" && !when.Empty(outcome) {
		one := map[string]any{"id": outcome, "title": outcome}
		for _, o := range s.Outcomes {
			if o.ID == outcome {
				one["title"] = either(o.Title, o.ID)
			}
		}
		out["outcome"] = one
	}
	if v.Problem != nil {
		out["problem"] = v.Problem
	}
	if next := m.nextOf(v, s); next != "" {
		out["next"] = next
	}
	return out
}

// RefusedWith is the reason a component gave, when a visit went the way of a refusal.
func (m *Machine) RefusedWith(v *Visit) map[string]any {
	code, ok := v.Output["refused"].(string)
	if !ok || v.State != Refused {
		return nil
	}
	out := map[string]any{"code": code, "title": code}
	if a := m.Cat.Action(m.Doc.Step(v.Step).Action); a != nil && a.Refusal(code) != nil {
		out["title"] = a.Refusal(code).Title
	}
	return out
}

// Row is the number of the row a visit is for, from 1; 0 outside of a list.
func (d *Document) Row(v *Visit) int {
	_, last := cutLast(v.Place)
	step, n := cutPlace(last)
	if s := d.Step(step); s == nil || s.Type != "each" {
		return 0
	}
	return n + 1
}

// nextOf is where a visit went.
func (m *Machine) nextOf(v *Visit, s *Step) string {
	for _, e := range Exits(s) {
		if e.At == v.Exit {
			return e.Target
		}
	}
	if v.State == Refused {
		return either(s.Refused["other"], m.Doc.Defaults.Refused, ToUndo)
	}
	if v.Exit == "stopped" {
		return ToUndo
	}
	return ""
}
