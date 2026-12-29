package rules

import (
	"slices"

	"tmfoda/internal/when"
)

// Another flow: it runs, and this one waits for its end.
func init() {
	register("flow", &kind{
		about: About{Icon: "Workflow", Group: "do", Title: words("Alur lain", "Another flow"), Hint: words("Menjalankan alur lain dan menunggu sampai selesai.", "Runs another flow and waits for its end."),
			Says: words("{flow}", "{flow}"), Parts: []Part{{At: "flow", Kind: "flow", Title: words("Alur", "Flow"), Required: true}, {At: "input", Kind: "value", Title: words("Isian", "Inputs")}},
			Exits: []AboutExit{{At: "next", Main: true}, {At: "stopped"}}},
		waits: true,
		exits: func(s *Step) []Exit { return optional(next(s), "stopped", s.Stopped) },
		reads: func(s *Step) []read { return inputs("input", s.Input) },
		check: func(c *checker, s *Step) {
			if s.Flow == "" {
				c.bad(s, "flow", "flow-missing", nil)
				return
			}
			other, ok := c.Cat.Flows[s.Flow]
			if !ok {
				c.bad(s, "flow", "flow-gone", map[string]any{"title": s.Flow})
				return
			}
			names, by := make([]string, len(other.Ask)), map[string]*Field{}
			for i := range other.Ask {
				names[i], by[other.Ask[i].Name] = other.Ask[i].Name, &other.Ask[i].Field
			}
			c.inputs(s, "input", s.Input, NewFields(names, by))
		},
		enter: func(m *Machine, v *Visit, s *Step) {
			in, bad := m.inputs(s.Input, v.Place)
			if bad != "" {
				m.stick(v, "unclear", map[string]any{"title": bad})
				return
			}
			v.State, v.Wait, v.Input = WaitsFor, &Wait{Kind: "flow"}, in
			m.Run.Children = append(m.Run.Children, Child{Visit: v, Flow: s.Flow, Input: in})
		},
		result: func(t Typing, s *Step, rest []when.Step) (Typed, bool) {
			if len(rest) != 1 || rest[0].Key != "outcome" {
				return Typed{}, false
			}
			return Typed{Field: &Field{Type: "choice", Options: []Option{{Value: "completed", Title: "completed"}, {Value: "stopped", Title: "stopped"}, {Value: "undone", Title: "undone"}, {Value: "cancelled", Title: "cancelled"}}}}, true
		},
		skip: skipToNext,
	})
}

// ChildEnded is the end of a flow that a step began: it completed, or it stopped in one way or another.
func (m *Machine) ChildEnded(v *Visit, as string) {
	defer m.settle()
	s := m.Doc.Step(v.Step)
	if !v.Active() || s == nil {
		return
	}
	if v.Kind == kindUndo {
		if as == "undone" || as == "cancelled" {
			m.tookBack(v)
		} else {
			m.stick(v, "undo-failed", map[string]any{"title": s.Called()})
		}
		return
	}
	v.Output = map[string]any{"outcome": as}
	if as == "completed" {
		v.Back = &Back{State: "possible", Run: v.RunBelow, Title: s.Called()}
		m.finish(v, way{state: Done, exit: "next", target: s.Next, code: "chosen", params: map[string]any{"exit": "next"}})
		return
	}
	m.finish(v, way{state: Done, exit: "stopped", target: either(s.Stopped, ToUndo), code: "chosen", params: map[string]any{"exit": "stopped"}})
}

// ToldToUndo are the processes of other flows that this one needs taken back.
func (r *Run) ToldToUndo() []string {
	var out []string
	for _, v := range r.active() {
		if v.RunBelow != "" && (v.Kind == kindUndo || r.Undo != nil && r.Undo.Undo) && !slices.Contains(out, v.RunBelow) {
			out = append(out, v.RunBelow)
		}
	}
	return out
}

// Reopen takes back what a process did that had ended already, because the one that began it does.
func (m *Machine) Reopen() {
	if m.Run.Ended == nil || m.Run.Ended.As != "undone" {
		m.Run.Ended = nil
		m.leaveTo(ToUndo, "undone", "", nil, "")
	}
	m.settle()
}
