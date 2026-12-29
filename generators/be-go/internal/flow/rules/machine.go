package rules

import (
	"maps"
	"slices"
	"time"

	"tmfoda/internal/when"
)

// Limits of one process.
const (
	maxVisits = 1000 // steps in all
	maxSame   = 20   // times at the same step in the same place
	maxRows   = 200
)

// Machine makes one decision about a process. It is made for that and thrown away.
type Machine struct {
	Doc  *Document
	Cat  *Catalog
	Run  *Run
	Now  time.Time
	Zone *time.Location

	ahead *ahead // set while it only looks ahead
}

func (m *Machine) scope(place string) when.Scope {
	return when.Scope{Data: m.Run.Data(place, m.Now), Zone: m.Zone}
}

func (m *Machine) log(code string, v *Visit, who, params map[string]any) {
	e := Entry{Code: code, Who: who, Params: params}
	if v != nil {
		e.Step, e.Title = v.Step, v.Step
		if s := m.Doc.Step(v.Step); s != nil {
			e.Title = s.Called()
		}
	}
	m.Run.Log = append(m.Run.Log, e)
}

// settle brings the status of the process up to date; every decision ends with it.
func (m *Machine) settle() { m.Run.Status = m.Run.status() }

// Begin starts the process.
func (m *Machine) Begin() {
	m.Run.Status = Running
	m.log("started", nil, nil, nil)
	m.enter(m.Doc.First(), "")
	m.settle()
}

// enter is a process arriving at a step.
func (m *Machine) enter(id, place string) {
	s := m.Doc.Step(id)
	if m.ahead != nil && m.ahead.stops(s) {
		return
	}
	if s != nil && kinds[s.Type].alone {
		place = ""
	}
	v := &Visit{Seq: m.Run.next(), Step: id, Place: place, Nth: 1, Kind: kindDo, State: Ready, StartedAt: m.Now}
	for _, x := range m.Run.Visits {
		if x.Step == id && x.Place == place && x.Kind == kindDo {
			v.Nth++
		}
	}
	m.Run.Visits = append(m.Run.Visits, v)
	switch {
	case s == nil:
		m.stick(v, "internal", nil)
	case v.Nth > maxSame:
		m.stick(v, "too-long", map[string]any{"visits": maxSame})
	case len(m.Run.Visits) > maxVisits:
		m.stick(v, "too-long", map[string]any{"visits": maxVisits})
	default:
		kinds[s.Type].enter(m, v, s)
	}
}

// close ends a visit.
func (m *Machine) close(v *Visit, state string) {
	at := m.Now
	v.State, v.End, v.EndedAt, v.Due, v.Problem = state, m.Run.next(), &at, nil, nil
}

// stick stops at a step until somebody has looked at it.
func (m *Machine) stick(v *Visit, code string, params map[string]any) {
	v.State, v.Due = Stuck, nil
	v.Problem = &Attn{Code: code, Params: params, Since: m.Now}
	m.log("stuck", v, nil, with(params, "code", code))
}

// way is how a visit goes out.
type way struct {
	state  string // what becomes of the visit
	exit   string
	target string
	// code and params are why somebody is called, when the target is attention.
	code   string
	params map[string]any
}

// finish ends a visit and goes where its exit leads.
func (m *Machine) finish(v *Visit, w way) {
	if w.target == ToAttention && m.Run.Undo == nil {
		m.stick(v, w.code, w.params)
		return
	}
	v.Exit = w.exit
	m.close(v, w.state)
	if m.Run.Undo != nil { // the process is leaving: what was still being done counts, but leads nowhere
		m.goOn()
		return
	}
	m.follow(v, w)
}

func (m *Machine) follow(v *Visit, w way) {
	if m.Run.Ended != nil {
		return
	}
	if w.target == ToUndo {
		m.leave(Leaving{Undo: true, Why: w.exit, Title: m.Doc.Step(v.Step).Called()})
		return
	}
	if holder, step := m.holder(v.Place); holder != nil && step.Join == w.target {
		_, last := cutLast(v.Place)
		_, index := cutPlace(last)
		holder.Rows.Done = append(holder.Rows.Done, index)
		kinds[step.Type].arrived(m, holder, step)
		return
	}
	m.enter(w.target, v.Place)
}

// holder is the visit that a branch or row belongs to, with its step.
func (m *Machine) holder(place string) (*Visit, *Step) {
	if place == "" {
		return nil, nil
	}
	outer, last := cutLast(place)
	id, _ := cutPlace(last)
	for _, v := range slices.Backward(m.Run.Visits) {
		if v.Step == id && v.Place == outer && v.Kind == kindDo && v.Active() {
			return v, m.Doc.Step(id)
		}
	}
	return nil, nil
}

// end is the end of the process, wherever else it was.
func (m *Machine) end(as, title string, by map[string]any, reason string) {
	for _, v := range m.Run.active() {
		m.close(v, Stopped)
	}
	m.Run.Undo = nil
	m.Run.Ended = &Ended{As: as, Title: title, By: by, Reason: reason, Left: m.Run.Left, At: m.Now}
	m.log("ended", nil, by, map[string]any{"as": as, "title": title})
}

// Wake is what a step does when its time has come. Steps that call a component are for a worker.
func (m *Machine) Wake(v *Visit) {
	s := m.Doc.Step(v.Step)
	if !v.Active() || s == nil || v.Kind != kindDo || kinds[s.Type].due == nil {
		return
	}
	kinds[s.Type].due(m, v, s)
	m.settle()
}

// Calls says whether a worker has to call a component for a visit.
func (m *Machine) Calls(v *Visit) bool {
	return v.Active() && v.Call != nil && (v.State == Ready || v.State == Working)
}

func with(params map[string]any, key string, value any) map[string]any {
	out := maps.Clone(params)
	if out == nil {
		out = map[string]any{}
	}
	out[key] = value
	return out
}

func sortedKeys[V any](m map[string]V) []string { return slices.Sorted(maps.Keys(m)) }

func either(all ...string) string {
	for _, s := range all {
		if s != "" {
			return s
		}
	}
	return ""
}
