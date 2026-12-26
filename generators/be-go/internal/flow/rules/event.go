package rules

import (
	"slices"

	"tmfoda/internal/when"
)

// Listens are the events a flow has to be told of: what starts and stops it, what its steps wait for,
// and changes of the record it is about, for those who decide.
func (d *Document) Listens() []string {
	var out []string
	add := func(name string) {
		if name != "" && !slices.Contains(out, name) {
			out = append(out, name)
		}
	}
	add(d.Start.Event)
	for _, s := range d.Stop {
		add(s.Event)
	}
	decides := false
	for _, s := range d.Steps {
		add(s.Event)
		decides = decides || s.Type == "approval"
	}
	if about := d.aboutResource(); about != "" && decides {
		add(about + ".changed")
		add(about + ".stateChanged")
	}
	slices.Sort(out)
	return out
}

// aboutResource is the kind of record a flow is about, as far as the flow itself says.
func (d *Document) aboutResource() string {
	if d.Start.Event != "" {
		id := ComponentOf(d.Start.Event)
		rest := d.Start.Event[len(id)+1:]
		return id + "." + ComponentOf(rest)
	}
	_, to := d.about()
	if len(to) == 1 {
		return to[0]
	}
	return ""
}

// about is the path of the record a flow is about, and what kinds it can be.
func (d *Document) about() (path string, to []string) {
	if d.Start.Manual == nil {
		return either(d.Start.About, "start"), nil
	}
	var references []Ask
	for _, a := range d.Start.Manual.Ask {
		if a.Type == "reference" {
			references = append(references, a)
			if "start."+a.Name == d.Start.About {
				return d.Start.About, a.To
			}
		}
	}
	if d.Start.About == "" && len(references) == 1 {
		return "start." + references[0].Name, references[0].To
	}
	return d.Start.About, nil
}

// About is the record a process is about: its kind, id and name. nil when there is none.
func (d *Document) About(start map[string]any) map[string]any {
	path, to := d.about()
	if path == "" {
		return nil
	}
	ref, _ := when.Read(map[string]any{"start": start}, path).(map[string]any)
	if when.Empty(ref["id"]) {
		return nil
	}
	resource := d.aboutResource()
	if d.Start.Event != "" && path != "start" {
		resource = ""
	}
	if resource == "" && len(to) > 0 {
		resource = to[0]
	}
	out := map[string]any{"resource": nil, "id": ref["id"], "name": ref["name"]}
	if resource != "" {
		out["resource"] = resource
	}
	return out
}

// Key is the value of which only one process may run at a time.
func (d *Document) Key(s when.Scope) string {
	expression := d.Start.Key
	if path, ok := expression.(string); ok {
		expression = map[string]any{"text": "{" + path + "}"}
	}
	if expression == nil {
		expression = map[string]any{"text": "{start.id}"}
	}
	v, _ := when.Value(expression, s)
	key, _ := v.(string)
	return key
}

// Begins says whether what started a process fits the condition of the flow.
func (d *Document) Begins(s when.Scope) when.Verdict {
	if d.Start.When == nil {
		return when.Yes
	}
	return when.Holds(d.Start.When, s)
}

// Hears says whether an event is the one that a rule of a process means: its match and its condition.
func (m *Machine) Hears(match map[string]string, only map[string]any, place string, event map[string]any) when.Verdict {
	scope := m.scope(place).With("event", event)
	verdict := when.Yes
	for _, field := range sortedKeys(match) {
		switch when.Holds(map[string]any{"field": field, "is": map[string]any{"from": match[field]}}, scope) {
		case when.No:
			return when.No
		case when.Unclear:
			verdict = when.Unclear
		}
	}
	if verdict == when.Yes && only != nil {
		return when.Holds(only, scope)
	}
	return verdict
}

// Stops is the rule that an event ends the process by, or nil. false: nobody can tell.
func (m *Machine) Stops(name string, event map[string]any) (*Stop, bool) {
	for i := range m.Doc.Stop {
		rule := &m.Doc.Stop[i]
		if rule.Event != name {
			continue
		}
		switch m.Hears(rule.Match, rule.When, "", event) {
		case when.Yes:
			return rule, true
		case when.Unclear:
			return nil, false
		}
	}
	return nil, true
}

// Expects says whether a visit waits for this event.
func (m *Machine) Expects(v *Visit, name string, event map[string]any) when.Verdict {
	s := m.Doc.Step(v.Step)
	if s == nil || !v.Active() || v.State != WaitsFor || v.Kind != kindDo || s.Type != "waitEvent" || s.Event != name {
		return when.No
	}
	return m.Hears(s.Match, s.When, v.Place, event)
}

// HearsOf is the record whose events a visit waits for; empty when the flow does not say it that simply.
func (m *Machine) HearsOf(v *Visit) string {
	s := m.Doc.Step(v.Step)
	if s == nil || s.Match["event.id"] == "" {
		return ""
	}
	return m.idAt(s.Match["event.id"], v.Place)
}

// StopsOf is the record whose events end the process by a rule; empty when the flow does not say it that simply.
func (m *Machine) StopsOf(rule *Stop) string {
	if rule.Match["event.id"] == "" {
		return ""
	}
	return m.idAt(rule.Match["event.id"], "")
}

func (m *Machine) idAt(path, place string) string {
	v, _ := when.Value(map[string]any{"from": path}, m.scope(place))
	if ref, ok := v.(map[string]any); ok {
		v = ref["id"]
	}
	id, _ := v.(string)
	return id
}

// Happened is what a visit waited for.
func (m *Machine) Happened(v *Visit, event map[string]any) {
	s := m.Doc.Step(v.Step)
	v.Output = event
	m.log("event", v, nil, nil)
	m.finish(v, way{state: Done, exit: "next", target: s.Next, code: "chosen", params: map[string]any{"exit": "next"}})
	m.settle()
}

// Since is the moment from which on an event counts for a visit: the end of the step in `since`, or the
// beginning of the process.
func (m *Machine) Since(v *Visit) (at int64) {
	at = m.Run.StartedAt.UnixMilli()
	s := m.Doc.Step(v.Step)
	if s == nil || s.Since == "" {
		return at
	}
	for _, x := range m.Run.Visits {
		if x.Step == s.Since && x.EndedAt != nil && x.Seq < v.Seq {
			at = max(at, x.EndedAt.UnixMilli())
		}
	}
	return at
}
