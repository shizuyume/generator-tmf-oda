package rules

import (
	"slices"
	"strconv"
	"time"

	"tmfoda/internal/when"
)

// An approval: somebody decides.
func init() {
	register("approval", &kind{
		about: About{Icon: "UserCheck", Group: "wait", Title: words("Persetujuan", "Approval"), Hint: words("Menunggu keputusan seseorang.", "Waits for somebody to decide."),
			Says: words("Diputuskan {who}", "Decided by {who}"), Parts: []Part{
				{At: "who", Kind: "who", Title: words("Siapa yang memutuskan", "Who decides"), Required: true},
				{At: "due", Kind: "span", Title: words("Batas waktu", "Time limit")},
				{At: "show", Kind: "rows", Title: words("Yang ditampilkan", "What is shown")},
				{At: "outcomes", Kind: "outcomes", Title: words("Pilihan jawaban", "Answers"), Required: true}},
			Exits: []AboutExit{{At: "outcomes", Many: true, Main: true}, {At: "overdue"}}},
		waits: true,
		exits: func(s *Step) []Exit {
			var out []Exit
			for i, o := range s.Outcomes {
				out = append(out, Exit{At: "outcomes." + strconv.Itoa(i) + ".next", Target: o.Next, Gives: true, Needed: true})
			}
			if s.Overdue != nil {
				out = append(out, Exit{At: "overdue.next", Target: s.Overdue.Next, Needed: true})
			}
			return out
		},
		reads: func(s *Step) []read {
			var out []read
			for i, w := range s.Show {
				out = append(out, read{at: "show." + strconv.Itoa(i), path: w.Field})
			}
			if s.Except != nil {
				for i, x := range *s.Except {
					out = append(out, read{at: "except." + strconv.Itoa(i), value: x})
				}
			}
			return append(out, whoReads("who", s.Who)...)
		},
		check: checkApproval,
		enter: func(m *Machine, v *Visit, s *Step) {
			v.State, v.Wait = WaitsFor, &Wait{Kind: "person", Until: m.after(s.Due)}
			v.Due = v.Wait.next(s, m.Now)
			m.log("asked", v, nil, nil)
		},
		due: func(m *Machine, v *Visit, s *Step) {
			w := v.Wait
			if w.Until == nil || m.Now.Before(*w.Until) {
				if n := w.passed(s, m.Now); n > w.Reminded {
					w.Reminded = n
					m.log("reminded", v, nil, nil)
				}
				v.Due = w.next(s, m.Now)
				return
			}
			w.Late, v.Due = true, nil
			if s.Overdue == nil {
				return // late, and nothing follows from it
			}
			m.log("overdue", v, nil, nil)
			v.Output = map[string]any{"outcome": "overdue", "at": m.Now.UTC().Format(when.Instant)}
			m.finish(v, way{state: Done, exit: "overdue.next", target: s.Overdue.Next, code: "chosen", params: map[string]any{"exit": "overdue"}})
		},
		result: func(t Typing, s *Step, rest []when.Step) (Typed, bool) {
			if len(rest) == 0 {
				return Typed{}, false
			}
			options := make([]Option, len(s.Outcomes))
			for i, o := range s.Outcomes {
				options[i] = Option{Value: o.ID, Title: either(o.Title, o.ID)}
			}
			of := map[string]*Field{
				"outcome": {Type: "choice", Title: s.Called(), Options: options},
				"by":      {Type: "reference", Title: words("Diputuskan oleh", "Decided by").In(t.Language)},
				"note":    {Type: "text", Title: words("Alasan", "Reason").In(t.Language)},
				"at":      {Type: "datetime", Title: words("Diputuskan pada", "Decided on").In(t.Language)},
			}[rest[0].Key]
			if of == nil {
				return Typed{}, false
			}
			return t.pick(Typed{Field: of, Optional: rest[0].Key == "note"}, rest[0], rest[1:])
		},
		skip: func(s *Step, output map[string]any) (string, string) {
			for i, o := range s.Outcomes {
				if o.ID == output["outcome"] {
					return "outcomes." + strconv.Itoa(i) + ".next", o.Next
				}
			}
			return "outcomes.0.next", s.Outcomes[0].Next
		},
	})
}

func checkApproval(c *checker, s *Step) {
	if s.Who == nil {
		c.bad(s, "who", "who-missing", nil)
	} else {
		c.who(s, "who", s.Who)
	}
	if len(s.Outcomes) == 0 {
		c.bad(s, "outcomes", "outcome-missing", nil)
	}
	for i, o := range s.Outcomes {
		if o.Title == "" {
			c.warn(s, "outcomes."+strconv.Itoa(i)+".title", "title-missing", nil)
		}
	}
	c.span(s, "due", s.Due, "365d")
	switch {
	case s.Due == "":
		c.warn(s, "due", "due-open", nil)
	case s.Overdue == nil:
		c.warn(s, "overdue", "overdue-open", nil)
	}
	if s.Except == nil && c.Doc.Start.Kind() == "schedule" {
		c.warn(s, "except", "submitter-unknown", nil)
	}
}

func whoReads(at string, w *Who) []read {
	if w == nil {
		return nil
	}
	var out []read
	if w.Person != nil {
		out = append(out, read{at: at + ".person", value: w.Person})
	}
	for i := range w.Any {
		out = append(out, whoReads(at+".any."+strconv.Itoa(i), &w.Any[i])...)
	}
	return out
}

// after is the moment a span from now; nil without a span.
func (m *Machine) after(span string) *time.Time {
	d, ok := when.Span(span)
	if !ok {
		return nil
	}
	t := m.Now.Add(d)
	return &t
}

// reminders are the moments at which somebody is reminded, the earliest first.
func (w *Wait) reminders(s *Step) []time.Time {
	var out []time.Time
	if w.Until == nil {
		return nil
	}
	for _, before := range s.Remind {
		if d, ok := when.Span(before); ok {
			out = append(out, w.Until.Add(-d))
		}
	}
	slices.SortFunc(out, time.Time.Compare)
	return out
}

// passed is how many of the reminders are due by now.
func (w *Wait) passed(s *Step, now time.Time) int {
	n := 0
	for _, t := range w.reminders(s) {
		if !t.After(now) {
			n++
		}
	}
	return n
}

// next is when somebody has to look at the step again: at a reminder, or at the end.
func (w *Wait) next(s *Step, now time.Time) *time.Time {
	for _, t := range w.reminders(s) {
		if t.After(now) {
			return &t
		}
	}
	return w.Until
}

// Person is somebody who wants to decide.
type Person struct {
	ID    string
	Name  string
	Roles []string
	// For are the people this one stands in for at the moment.
	For []Person
}

func (p Person) ref() map[string]any { return map[string]any{"id": p.ID, "name": p.Name} }

// May says whether a person may decide, and in whose place. why is not-yours, own-work or closed.
func (m *Machine) May(v *Visit, p Person) (insteadOf *Person, why string) {
	s := m.Doc.Step(v.Step)
	// where nobody could decide, somebody may have been given the role since
	waits := v.State == WaitsFor || v.State == Stuck && v.Problem.Code == "nobody"
	if s == nil || !v.Active() || !waits || v.Wait == nil || v.Wait.Kind != "person" {
		return nil, "closed"
	}
	who, except := s.Who, s.Except
	if v.Kind == kindUndo {
		who, except = m.Run.Visit(v.Of).Back.By, &[]any{}
	}
	if v.Wait.Who != nil {
		who = v.Wait.Who
	}
	scope := m.scope(v.Place)
	if m.excepted(except, p, scope) {
		return nil, "own-work"
	}
	if belongs(who, p, scope) {
		return nil, ""
	}
	for i := range p.For {
		if belongs(who, p.For[i], scope) && !m.excepted(except, p.For[i], scope) {
			return &p.For[i], ""
		}
	}
	return nil, "not-yours"
}

// Deciders are who may decide about a visit, as the task has them: roles, persons, and who may not.
type Deciders struct {
	Who                     Who
	Roles, Persons, Without []string
}

// Deciders finds who may decide about a visit.
func (m *Machine) Deciders(v *Visit) Deciders {
	s := m.Doc.Step(v.Step)
	who, except := s.Who, s.Except
	if v.Kind == kindUndo {
		who, except = m.Run.Visit(v.Of).Back.By, &[]any{}
	}
	if v.Wait != nil && v.Wait.Who != nil {
		who = v.Wait.Who
	}
	if except == nil {
		except = &[]any{map[string]any{"from": "start.by"}}
	}
	out, scope := Deciders{}, m.scope(v.Place)
	if who != nil {
		out.Who = *who
		out.add(who, scope)
	}
	for _, x := range *except {
		if id := personOf(x, scope); id != "" {
			out.Without = append(out.Without, id)
		}
	}
	return out
}

// DecidersOf are who somebody named, when it is written down and not found in a process: the owner of a flow.
func DecidersOf(who *Who) Deciders {
	d := Deciders{}
	if who != nil {
		d.Who = *who
		d.add(who, when.Scope{})
	}
	return d
}

func (d *Deciders) add(who *Who, s when.Scope) {
	if who.Role != "" {
		d.Roles = append(d.Roles, who.Role)
	}
	if id := personOf(who.Person, s); id != "" {
		d.Persons = append(d.Persons, id)
	}
	for i := range who.Any {
		d.add(&who.Any[i], s)
	}
}

// personOf is the id of a person that an expression means.
func personOf(x any, s when.Scope) string {
	v, _ := when.Value(x, s)
	if ref, ok := v.(map[string]any); ok {
		v = ref["id"]
	}
	id, _ := v.(string)
	return id
}

// Nobody stops at a decision that nobody can take.
func (m *Machine) Nobody(v *Visit) {
	if v.Active() && v.State == WaitsFor {
		m.stick(v, "nobody", nil)
		m.settle()
	}
}

// HandOver gives a decision to somebody else.
func (m *Machine) HandOver(v *Visit, to Who, by map[string]any) {
	m.log("handed-over", v, by, map[string]any{"to": to.Person})
	if v.State == Stuck && v.Kind == kindDo {
		v.Problem = nil
		kinds["approval"].enter(m, v, m.Doc.Step(v.Step))
	}
	v.Wait.Who = &to
	m.settle()
}

// belongs says whether a person is one of who.
func belongs(who *Who, p Person, s when.Scope) bool {
	if who == nil {
		return false
	}
	if who.Role != "" {
		return slices.Contains(p.Roles, who.Role)
	}
	if who.Person != nil {
		return isPerson(who.Person, p, s)
	}
	return slices.ContainsFunc(who.Any, func(w Who) bool { return belongs(&w, p, s) })
}

// Belongs says whether a person is one of who, where who is written down and not found in a process.
func Belongs(who *Who, p Person) bool { return belongs(who, p, when.Scope{}) }

func (m *Machine) excepted(except *[]any, p Person, s when.Scope) bool {
	if except == nil {
		except = &[]any{map[string]any{"from": "start.by"}}
	}
	return slices.ContainsFunc(*except, func(x any) bool { return isPerson(x, p, s) })
}

func isPerson(x any, p Person, s when.Scope) bool { return p.ID != "" && personOf(x, s) == p.ID }

// Decide is the answer of somebody who may give it.
func (m *Machine) Decide(v *Visit, outcome, note string, p Person, insteadOf *Person) {
	v.Output = map[string]any{"outcome": outcome, "by": p.ref(), "at": m.Now.UTC().Format(when.Instant)}
	if note != "" {
		v.Output["note"] = note
	}
	if insteadOf != nil {
		v.Output["insteadOf"] = insteadOf.ref()
	}
	s := m.Doc.Step(v.Step)
	if v.Kind == kindUndo {
		m.log("decided", v, p.ref(), map[string]any{"outcome": outcome})
		m.tookBack(v)
		m.settle()
		return
	}
	for i, o := range s.Outcomes {
		if o.ID == outcome {
			m.log("decided", v, p.ref(), map[string]any{"outcome": either(o.Title, o.ID)})
			exit := "outcomes." + strconv.Itoa(i) + ".next"
			m.finish(v, way{state: Done, exit: exit, target: o.Next, code: "chosen", params: map[string]any{"exit": exit, "title": either(o.Title, o.ID)}})
			break
		}
	}
	m.settle()
}
