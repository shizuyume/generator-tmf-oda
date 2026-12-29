package rules

import (
	"slices"
	"time"

	"tmfoda/internal/when"
)

// undoFor is how long taking back is tried before somebody is called.
const undoFor = 20 * time.Hour

// leave takes the process out of what it is doing: what waits is closed, what was sent is waited for,
// and then, when asked, what was done is taken back from the last to the first.
func (m *Machine) leave(l Leaving) {
	r := m.Run
	if r.Undo != nil { // it is on its way already: what comes now decides where it ends
		if from := r.Visit(r.Undo.Visit); from != nil && from.Active() {
			m.close(from, Stopped)
		}
		l.Undo = l.Undo || r.Undo.Undo
	} else {
		m.log("undoing", r.Visit(l.Visit), l.By, map[string]any{"why": l.Why, "title": l.Title})
	}
	r.Undo = &l
	for _, v := range r.active() {
		if v.Kind == kindDo && v.Seq != l.Visit && !v.pending() {
			v.Exit = l.Why
			m.close(v, Stopped)
		}
	}
	m.goOn()
}

// pending is a visit of which nobody knows yet whether it did something: a call that was sent, or
// another flow that is still running, which the engine tells to take back what it did.
func (v *Visit) pending() bool {
	if v.RunBelow != "" {
		return true
	}
	return v.Call != nil && (v.State == Working || v.Call.Unsure)
}

// goOn takes the next thing back, or ends leaving when nothing is left.
func (m *Machine) goOn() {
	r := m.Run
	if r.Undo == nil || r.Ended != nil || slices.ContainsFunc(r.active(), func(v *Visit) bool { return v.Seq != r.Undo.Visit }) {
		return // something is not over yet
	}
	if r.Undo.Undo {
		if v := m.lastDone(); v != nil {
			m.takeBack(v)
			return
		}
		m.leftBehind()
	}
	l, from := *r.Undo, r.Visit(r.Undo.Visit)
	r.Undo = nil
	asked := from != nil && from.Active() // it was an undo step that asked for it
	if asked && l.Next == ToAttention {
		m.stick(from, "chosen", map[string]any{"exit": "next"})
		return
	}
	if asked {
		from.Exit = "next"
		m.close(from, Done)
	}
	if l.Next == "" || l.Next == ToUndo {
		m.end("undone", l.Title, l.By, l.Reason)
		return
	}
	m.enter(l.Next, "")
}

// lastDone is what was done last, can be taken back, and was not.
func (m *Machine) lastDone() *Visit {
	var last *Visit
	for _, v := range m.Run.Visits {
		if v.Kind == kindDo && v.State == Done && v.Back != nil && (v.Back.State == "possible" || v.Back.State == "manual") && (last == nil || v.End > last.End) {
			last = v
		}
	}
	return last
}

// takeBack begins to take a step back.
func (m *Machine) takeBack(v *Visit) {
	r := m.Run
	u := &Visit{Seq: r.next(), Step: v.Step, Place: v.Place, Nth: v.Nth, Kind: kindUndo, Of: v.Seq, State: Ready, StartedAt: m.Now}
	switch {
	case v.Back.Run != "": // the engine tells that process at once, and looks at it now and then until it is back
		now := m.Now
		u.State, u.Wait, u.RunBelow, u.Due = WaitsFor, &Wait{Kind: "flow"}, v.Back.Run, &now
	case v.Back.State == "manual":
		u.State, u.Wait = WaitsFor, &Wait{Kind: "person"}
		m.log("asked", u, nil, map[string]any{"text": v.Back.Text})
	default:
		now := m.Now
		u.Call, u.Due = &Call{Action: v.Back.Action, Component: ComponentOf(v.Back.Action)}, &now
	}
	v.Back.State = "working"
	r.Visits = append(r.Visits, u)
}

// tookBack ends taking a step back.
func (m *Machine) tookBack(u *Visit) {
	at := m.Now
	m.close(u, Done)
	if v := m.Run.Visit(u.Of); v != nil {
		v.State, v.Back.State, v.Back.At = TakenBack, "done", &at
		m.log("undone", v, nil, map[string]any{"title": v.Back.Title})
	}
	m.goOn()
}

// back is how a step that was just done can be taken back: as the flow says, or as the component does.
func (m *Machine) back(v *Visit, s *Step) *Back {
	action := m.Cat.Action(s.Action)
	switch {
	case s.Undo == nil:
	case s.Undo.None:
		return &Back{State: "none"}
	case s.Undo.By != nil:
		return &Back{State: "manual", By: s.Undo.By, Text: s.Undo.Text}
	default:
		scope := m.scope(v.Place)
		scope.Data["steps"].(map[string]any)[v.Step] = v.Output // its own result counts already
		in, _ := when.Inputs(s.Undo.Input, scope)
		return &Back{State: "possible", Action: s.Undo.Action, Input: in, Title: m.titleOf(s.Undo.Action)}
	}
	if action == nil {
		return nil
	}
	if action.Undo.Never != "" {
		return &Back{State: "never", Why: action.Undo.Never}
	}
	if action.Undo.Action == "" {
		return nil
	}
	return &Back{State: "possible", Action: action.Undo.Action, Input: m.undoInput(action, v), Title: either(action.Undo.Title, m.titleOf(action.Undo.Action))}
}

// undoInput is what the action that takes another one back is given: inputs and results of that one.
func (m *Machine) undoInput(a *Action, v *Visit) map[string]any {
	data := map[string]any{"input": v.Input, "output": v.Output}
	out := map[string]any{}
	for _, name := range sortedKeys(a.Undo.Input) {
		if x := when.Read(data, a.Undo.Input[name]); !when.Empty(x) {
			out[name] = x
		}
	}
	var fields *Fields
	if back := m.Cat.Action(a.Undo.Action); back != nil {
		fields = back.Input
	}
	if fitting, bad := m.fit(out, fields); bad == "" {
		return fitting
	}
	return out
}

func (m *Machine) titleOf(action string) string {
	if a := m.Cat.Action(action); a != nil {
		return a.Title
	}
	return action
}

// leftBehind notes what was done and stays as it is.
func (m *Machine) leftBehind() {
	m.Run.Left = nil
	for _, v := range m.Run.Visits {
		if v.Kind == kindDo && v.State == Done && v.Back != nil {
			l := Left{Step: v.Step, Title: m.Doc.Step(v.Step).Called(), Why: v.Back.Why}
			m.Run.Left = append(m.Run.Left, l)
			if m.ahead != nil {
				m.ahead.note(Then{Kind: "keep", Title: l.Title, Why: l.Why})
			}
		}
	}
}

// Stop is an event ending the process: rule is one of the flow's stop rules.
func (m *Machine) Stop(rule *Stop) {
	if m.Run.Ended != nil {
		return
	}
	target := either(rule.Next, ToUndo)
	m.log("stopped", nil, nil, map[string]any{"title": rule.Title, "event": rule.Event})
	m.leaveTo(target, "stop", rule.Title, nil, "")
	m.settle()
}

// Cancel is somebody ending the process, with or without taking back what was done.
func (m *Machine) Cancel(undo bool, by map[string]any, reason string) {
	if m.Run.Ended != nil {
		return
	}
	m.log("cancelled", nil, by, map[string]any{"undo": undo})
	if !undo {
		m.end("cancelled", "", by, reason)
	} else {
		m.leaveTo(ToUndo, "cancel", "", by, reason)
	}
	m.settle()
}

func (m *Machine) leaveTo(target, why, title string, by map[string]any, reason string) {
	l := Leaving{Undo: target == ToUndo, Why: why, Title: title, By: by, Reason: reason}
	if target != ToUndo {
		l.Next = target
	}
	m.leave(l)
}
