package rules

import (
	"slices"
	"strings"
)

// What somebody can do about a step that is stuck, by why it is.
var may = map[string][]string{
	"no-answer":   {"retry", "skip", "cancel"},
	"refused":     {"retry", "skip", "cancel"},
	"not-allowed": {"retry", "skip", "cancel"},
	"input":       {"skip", "cancel"},
	"unclear":     {"skip", "cancel"},
	"gone":        {"skip", "cancel"},
	"chosen":      {"retry", "skip", "cancel"},
	"nobody":      {"retry", "skip", "cancel"},
	"undo-failed": {"retry", "skip"},
	"too-long":    {"cancel"},
	"internal":    {"retry", "cancel"},
}

// Can is what somebody can do about a process now.
func (r *Run) Can() []string {
	if r.Ended != nil {
		return []string{}
	}
	out := []string{}
	for _, v := range r.active() {
		if v.State != Stuck {
			continue
		}
		for _, one := range may[v.Problem.Code] {
			if !slices.Contains(out, one) {
				out = append(out, one)
			}
		}
	}
	if !slices.Contains(out, "cancel") && r.Undo == nil {
		out = append(out, "cancel")
	}
	return out
}

// StuckAt is the visit to a step that somebody has to look at, or nil.
func (r *Run) StuckAt(step string) *Visit {
	for _, v := range r.active() {
		if v.State == Stuck && (v.Step == step || step == "") {
			return v
		}
	}
	return nil
}

// Unable stops at a step that cannot be done here: what it calls is gone, or something is wrong inside.
func (m *Machine) Unable(v *Visit, code string) {
	m.stick(v, code, map[string]any{"title": m.Doc.Step(v.Step).Called()})
	m.settle()
}

// Wrong stops at a step whose input the component would not understand.
func (m *Machine) Wrong(v *Visit, title string) {
	in, _ := m.Fields(m.Doc.Step(v.Step))
	m.stick(v, "input", map[string]any{"title": titleIn(in, title)})
	m.settle()
}

// Allows says whether one of these can be done about a visit.
func (v *Visit) Allows(what string) bool {
	return v.State == Stuck && slices.Contains(may[v.Problem.Code], what)
}

// MustBeSure says that nobody knows whether the call was done and the component would do it again.
// forgotten: the component does not remember the key any more.
func (m *Machine) MustBeSure(v *Visit, forgotten bool) bool {
	if v.Call == nil || !v.Call.Unsure {
		return false
	}
	a := m.Cat.Action(v.Call.Action)
	return forgotten || a != nil && !a.Repeatable()
}

// Retry does a step again. notDone: somebody made sure that it was not done, so it gets a new key.
func (m *Machine) Retry(v *Visit, by map[string]any, notDone bool) {
	defer m.settle()
	code := v.Problem.Code
	m.log("retried", v, by, map[string]any{"code": code})
	v.Problem = nil
	if v.Call == nil {
		v.Output, v.Exit = nil, ""
		if s := m.Doc.Step(v.Step); v.Kind == kindDo && s != nil {
			kinds[s.Type].enter(m, v, s)
		} else {
			m.tellAgain(v)
		}
		return
	}
	c := v.Call
	if notDone && m.Run.Undo != nil && v.Kind == kindDo { // leaving: what was not done is not done now
		m.close(v, Stopped)
		m.goOn()
		return
	}
	if notDone || code != "no-answer" && code != "not-allowed" && !(code == "undo-failed" && c.Unsure) {
		c.Round++ // the old key would get the old answer
		c.Request, c.Unsure = nil, false
	}
	c.Attempts, c.FirstAt, v.Output, v.Exit = 0, nil, nil, ""
	if c.Unsure {
		c.Attempts = 1 // it was sent before: leaving has to wait for its answer
	}
	m.call(v)
}

// tellAgain has the engine ask the process of another flow once more to take back what it did.
func (m *Machine) tellAgain(v *Visit) {
	v.State = WaitsFor
	if v.Wait == nil {
		v.Wait = &Wait{Kind: "flow"}
	}
	v.Wait.Late = false
}

// Skip passes over a step that somebody dealt with. output is what later steps need of it.
func (m *Machine) Skip(v *Visit, output map[string]any, by map[string]any, reason string) {
	defer m.settle()
	v.Handled = &Handled{By: by, Reason: reason, At: m.Now}
	m.log("skipped", v, by, nil)
	if v.Kind == kindUndo {
		m.close(v, Skipped)
		if of := m.Run.Visit(v.Of); of != nil {
			of.Back.State, of.Back.Why = "failed", reason
		}
		m.goOn()
		return
	}
	v.Output = output
	if v.Output == nil {
		v.Output = map[string]any{}
	}
	s := m.Doc.Step(v.Step)
	exit, target := kinds[s.Type].skip(s, output)
	m.finish(v, way{state: Skipped, exit: exit, target: target, code: "chosen", params: map[string]any{"exit": exit}})
}

// Lacking is a result of a step that later steps use and nobody has given; Field is nil when nothing in the
// application is called that any more.
type Lacking struct {
	Path  string
	Field *Field
}

// Lacks are those of a step that an output does not have. Of a record it is the record itself that has to be
// chosen, whatever is read of it.
func (m *Machine) Lacks(step string, output map[string]any) []Lacking {
	var out []Lacking
	c := &checker{Typing: Typing{Doc: m.Doc, Cat: m.Cat}, graph: newGraph(m.Doc)}
	s := m.Doc.Step(step)
	_, fields := m.Fields(s)
	for _, path := range m.Doc.Needed(step, output) {
		top, _, deep := strings.Cut(path, ".")
		one := Lacking{Path: path}
		if f := fields.Get(top); f != nil && (f.Type == "record" || f.Type == "reference") && isMissing(output, top+".id") {
			one = Lacking{Path: top, Field: f}
		} else if !deep {
			one.Field = f
		} else if t, ok := c.At("steps."+step+"."+path, c.place(s)); ok {
			one.Field = t.Field
		}
		if !slices.ContainsFunc(out, func(l Lacking) bool { return l.Path == one.Path }) {
			out = append(out, one)
		}
	}
	return out
}

// Needed are the results of a step that others use and an output does not have, as steps.<id>.…
func (d *Document) Needed(step string, output map[string]any) []string {
	var out []string
	for i := range d.Steps {
		s := &d.Steps[i]
		for _, r := range kinds[s.Type].reads(s) {
			for _, path := range r.paths() {
				rest, ok := strings.CutPrefix(path, "steps."+step+".")
				if !ok || slices.Contains(out, rest) || !isMissing(output, rest) {
					continue
				}
				out = append(out, rest)
			}
		}
	}
	return out
}
