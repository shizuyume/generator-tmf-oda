package rules

import "slices"

// Then is one thing that follows from an answer: what is done, taken back or kept, or where the process
// waits, depends on something, needs somebody, or ends.
type Then struct {
	Kind   string `json:"kind"` // do, undo, keep, wait, depends, attention, end
	Title  string `json:"title"`
	Manual bool   `json:"manual,omitempty"` // somebody has to do it
	Why    string `json:"why,omitempty"`
	As     string `json:"as,omitempty"`
}

// ahead is a machine that looks ahead: it does nothing, and it stops where nobody can tell what follows.
type ahead struct {
	then    []Then
	over    bool
	unknown []string // steps that were only thought to be done, so their results are not known
}

// stops says whether looking ahead ends at a step, and notes it.
func (a *ahead) stops(s *Step) bool {
	if s == nil || a.over {
		return a.over
	}
	kind := ""
	switch {
	case s.Type == "flow" || kinds[s.Type].arrived != nil:
		kind = "do"
	case kinds[s.Type].waits:
		kind = "wait"
	case s.Type == "decision" && a.guesses(s):
		kind = "depends"
	default:
		return false
	}
	a.note(Then{Kind: kind, Title: s.Called()})
	a.over = true
	return true
}

func (a *ahead) note(t Then) { a.then = append(a.then, t) }

// guesses: the step reads what a step that was not really done would have given.
func (a *ahead) guesses(s *Step) bool {
	return slices.ContainsFunc(kinds[s.Type].reads(s), func(r read) bool {
		return slices.ContainsFunc(r.paths(), func(path string) bool {
			step, ok := stepIn(path)
			return ok && slices.Contains(a.unknown, step)
		})
	})
}

// Foresee tells what follows from an answer to a visit when everything goes well, up to where the
// process waits. The process itself is not changed. answer is an outcome, or "" for nobody answering.
func (m *Machine) Foresee(v *Visit, answer string) []Then {
	r := m.Run.clone()
	copied := &Machine{Doc: m.Doc, Cat: m.Cat, Run: r, Now: m.Now, Zone: m.Zone, ahead: &ahead{}}
	v = r.Visit(v.Seq)
	before := r.Seq
	for _, x := range r.active() { // what other branches still do is not what follows from this
		if x.Seq != v.Seq && x.Call != nil {
			x.Call, x.State = nil, WaitsFor
		}
	}
	if answer != "" {
		copied.Decide(v, answer, "", Person{}, nil)
	} else {
		if v.Wait != nil && v.Wait.Until != nil {
			copied.Now = *v.Wait.Until
		}
		copied.Wake(v)
	}
	if v.State == Stuck { // the answer leads to somebody looking at it
		return []Then{{Kind: "attention", Title: m.Doc.Step(v.Step).Called()}}
	}
	copied.lookAhead(before)
	return copied.ahead.then
}

func (m *Machine) lookAhead(before int) {
	a, r := m.ahead, m.Run
	for range maxVisits {
		if a.over || r.Ended != nil {
			break
		}
		next := slices.IndexFunc(r.Visits, func(v *Visit) bool {
			return v.Active() && v.Seq > before && v.State != WaitsFor || v.Active() && v.Kind == kindUndo
		})
		if next < 0 { // the rest is up to the other branches
			if holder := m.lastHolder(before); holder != "" {
				a.note(Then{Kind: "wait", Title: holder})
			}
			return
		}
		if !m.think(r.Visits[next]) {
			return
		}
	}
	if r.Ended != nil {
		a.note(Then{Kind: "end", Title: r.Ended.Title, As: r.Ended.As})
	}
}

// think takes a step for done. false: looking ahead ends there.
func (m *Machine) think(v *Visit) bool {
	a, s := m.ahead, m.Doc.Step(v.Step)
	switch {
	case v.State == Stuck:
		a.note(Then{Kind: "attention", Title: s.Called()})
		return false
	case v.Kind == kindUndo:
		back := m.Run.Visit(v.Of).Back
		a.note(Then{Kind: "undo", Title: either(back.Text, back.Title, s.Called()), Manual: back.By != nil})
		m.tookBack(v)
	default:
		if !a.guesses(s) {
			if _, ok := m.Prepare(v); !ok { // what it needs is not there, and that is known already
				a.note(Then{Kind: "attention", Title: s.Called()})
				return false
			}
		}
		if s.Type == "action" {
			a.note(Then{Kind: "do", Title: s.Called()})
		}
		a.unknown = append(a.unknown, v.Step)
		v.Output = map[string]any{}
		if s.Type == "action" {
			v.Back = m.back(v, s)
		}
		m.finish(v, way{state: Done, exit: "next", target: s.Next, code: "chosen"})
	}
	return true
}

// lastHolder is what the step is called at which the branches meet.
func (m *Machine) lastHolder(before int) string {
	for _, v := range slices.Backward(m.Run.Visits) {
		if v.Active() && v.Rows != nil && v.Seq <= before {
			return m.Doc.Step(v.Step).Called()
		}
	}
	return ""
}

// clone is a copy whose visits can be changed; what they hold is only ever replaced.
func (r *Run) clone() *Run {
	out := *r
	out.Visits = make([]*Visit, len(r.Visits))
	for i, v := range r.Visits {
		x := *v
		if v.Call != nil {
			c := *v.Call
			x.Call = &c
		}
		if v.Back != nil {
			b := *v.Back
			x.Back = &b
		}
		if v.Wait != nil {
			w := *v.Wait
			x.Wait = &w
		}
		if v.Rows != nil {
			rows := *v.Rows
			rows.Done = slices.Clone(v.Rows.Done)
			x.Rows = &rows
		}
		out.Visits[i] = &x
	}
	if r.Undo != nil {
		u := *r.Undo
		out.Undo = &u
	}
	out.Log, out.Children = nil, nil
	out.Left = nil
	return &out
}
