package rules

import (
	"hash/fnv"
	"strconv"
	"time"

	"tmfoda/internal/when"
)

// How a component is called. A worker holds a call for Lease; a request is given up after Patience and
// is not sent with less than Margin left, so no answer comes to a call somebody else has taken over.
const (
	Lease    = 60 * time.Second
	Patience = 20 * time.Second
	Margin   = 25 * time.Second

	retryDefault = time.Hour
	deniedFor    = 10 * time.Minute // a caller nobody knows may be one whose secret is being replaced
	firstPause   = 2 * time.Second
	longestPause = 5 * time.Minute
)

// Kinds of answer.
const (
	AnswerDone    = "done"
	AnswerRefused = "refused" // a reason that is known: Code
	AnswerWrong   = "wrong"   // any other 4xx: the flow or its data are wrong
	AnswerDenied  = "denied"  // 403
	AnswerUnknown = "unknown" // 401
	AnswerBusy    = "busy"    // 429, 503: not done
	AnswerAway    = "away"    // the request did not arrive
	AnswerUnsure  = "unsure"  // sent, and nobody knows whether it was done
)

// Answer is what came back from a component.
type Answer struct {
	Kind    string
	Code    string         // of the refusal, or the problem the component names
	Message string         // its sentence
	Output  map[string]any // of an action
	Rows    []any          // of a search
	After   time.Duration  // it asks to wait so long
}

// call has a worker call a component as soon as one is free.
func (m *Machine) call(v *Visit) {
	now := m.Now
	v.State, v.Due = Ready, &now
}

// Prepare gives the inputs of a call. false: they cannot be told, and the step is stuck.
func (m *Machine) Prepare(v *Visit) (map[string]any, bool) {
	s := m.Doc.Step(v.Step)
	if v.Kind == kindUndo {
		return m.Run.Visit(v.Of).Back.Input, true
	}
	in, fields := s.Input, (*Fields)(nil)
	if a := m.Cat.Action(s.Action); a != nil {
		fields = a.Input
	} else if s.Type == "find" && m.Cat.Query(s.Find) != nil {
		in = s.Where
	} else {
		m.stick(v, "gone", map[string]any{"title": s.Called()})
		m.settle()
		return nil, false
	}
	out, bad := m.inputs(in, v.Place)
	if bad != "" {
		m.stick(v, "unclear", map[string]any{"title": titleIn(fields, bad)})
		m.settle()
		return nil, false
	}
	out, bad = m.fit(out, fields)
	if bad != "" {
		m.stick(v, "input", map[string]any{"title": titleIn(fields, bad)})
		m.settle()
		return nil, false
	}
	v.Input = out
	return out, true
}

func (m *Machine) inputs(in map[string]any, place string) (map[string]any, string) {
	return when.Inputs(in, m.scope(place))
}

func titleIn(f *Fields, name string) string {
	if one := f.Get(name); one != nil {
		return one.Title
	}
	return name
}

// Sent notes that a request is about to be sent. The first time, the request is given; later it is the
// one that was saved.
func (m *Machine) Sent(v *Visit, request []byte) {
	c, now := v.Call, m.Now
	if c.Request == nil {
		c.Request = request
	}
	c.Attempts++
	c.LastAt = &now
	if c.FirstAt == nil {
		c.FirstAt = &now
	}
	until := now.Add(Lease)
	v.State, v.Due = Working, &until
	m.settle()
}

// Answered is what a step does with an answer.
func (m *Machine) Answered(v *Visit, a Answer) {
	defer m.settle()
	s := m.Doc.Step(v.Step)
	if !v.Active() || s == nil {
		return
	}
	switch a.Kind {
	case AnswerDone:
		m.done(v, s, a)
	case AnswerRefused:
		m.refused(v, s, a)
	case AnswerWrong:
		m.hopeless(v, "refused", a)
	case AnswerDenied:
		m.hopeless(v, "not-allowed", a)
	default:
		m.unanswered(v, s, a)
	}
}

func (m *Machine) done(v *Visit, s *Step, a Answer) {
	v.Call.Unsure = false
	if v.Kind == kindUndo {
		m.log("done", v, nil, nil)
		m.tookBack(v)
		return
	}
	if s.Type == "find" {
		m.found(v, s, a.Rows)
		return
	}
	v.Output = a.Output
	v.Back = m.back(v, s)
	m.log("done", v, nil, nil)
	m.finish(v, way{state: Done, exit: "next", target: s.Next, code: "chosen", params: map[string]any{"exit": "next"}})
}

// refused goes the way the flow has for this reason.
func (m *Machine) refused(v *Visit, s *Step, a Answer) {
	v.Call.Unsure = false
	if v.Kind == kindUndo {
		m.stick(v, "undo-failed", m.told(v, a))
		return
	}
	target := either(s.Refused[a.Code], s.Refused["other"], m.Doc.Defaults.Refused, ToUndo)
	m.log("refused", v, nil, map[string]any{"code": a.Code, "title": m.reason(v, a)})
	v.Output = map[string]any{"refused": a.Code}
	m.finish(v, way{state: Refused, exit: "refused." + a.Code, target: target, code: "refused", params: m.told(v, a)})
}

// hopeless is an answer that asking again does not change.
func (m *Machine) hopeless(v *Visit, code string, a Answer) {
	v.Call.Unsure = false
	switch {
	case v.Kind == kindUndo:
		m.stick(v, "undo-failed", m.told(v, a))
	case m.Run.Undo != nil: // nothing was done, and nothing has to be
		m.close(v, Stopped)
		m.goOn()
	default:
		m.stick(v, code, m.told(v, a))
	}
}

// unanswered tries again after a pause, until the time for it is over.
func (m *Machine) unanswered(v *Visit, s *Step, a Answer) {
	c := v.Call
	c.Unsure = c.Unsure || a.Kind == AnswerUnsure
	action := m.Cat.Action(c.Action)
	if c.Unsure && action != nil && !action.Repeatable() {
		m.stick(v, map[bool]string{true: "undo-failed", false: "no-answer"}[v.Kind == kindUndo], m.told(v, a))
		return
	}
	if m.Run.Undo != nil && !c.Unsure && v.Kind == kindDo {
		m.close(v, Stopped) // it was not done, and does not have to be any more
		m.goOn()
		return
	}
	pause, patience := max(a.After, m.pause(v)), m.patience(v, s, a)
	if m.Now.Add(pause).Before(c.FirstAt.Add(patience)) {
		at := m.Now.Add(pause)
		v.Due = &at
		if !c.Unsure {
			v.State = Ready // nothing was done so far
		}
		m.log("retry", v, nil, map[string]any{"code": a.Kind, "attempt": c.Attempts})
		return
	}
	told := with(m.told(v, a), "for", spanText(patience))
	switch {
	case v.Kind == kindUndo:
		m.stick(v, "undo-failed", told)
	case a.Kind == AnswerUnknown:
		m.stick(v, "not-allowed", told)
	case c.Unsure: // it may have been done, so no other way is taken without somebody looking
		m.stick(v, "no-answer", told)
	default:
		m.finish(v, way{state: Refused, exit: "failed", target: either(s.Failed, m.Doc.Defaults.Failed, ToAttention), code: "no-answer", params: told})
	}
}

// spanText is a duration as flows have it: 30m, 1h, 3d.
func spanText(d time.Duration) string {
	if d >= 24*time.Hour && d%(24*time.Hour) == 0 {
		return strconv.Itoa(int(d/(24*time.Hour))) + "d"
	}
	if d >= time.Hour && d%time.Hour == 0 {
		return strconv.Itoa(int(d/time.Hour)) + "h"
	}
	return strconv.Itoa(int(d/time.Minute)) + "m"
}

// patience is how long a call is repeated, from its first attempt.
func (m *Machine) patience(v *Visit, s *Step, a Answer) time.Duration {
	if a.Kind == AnswerUnknown {
		return deniedFor
	}
	if v.Kind == kindUndo {
		return undoFor
	}
	for _, r := range []*Retry{s.Retry, m.Doc.Defaults.Retry} {
		if r != nil {
			if d, ok := when.Span(r.For); ok {
				return d
			}
		}
	}
	return retryDefault
}

// pause doubles with every attempt and is a little different for every step, so that not all of them
// come back at the same moment.
func (m *Machine) pause(v *Visit) time.Duration {
	p := longestPause
	if n := v.Call.Attempts - 1; n < 8 {
		p = min(firstPause<<max(0, n), longestPause)
	}
	h := fnv.New32a()
	_, _ = h.Write([]byte(m.Run.ID + strconv.Itoa(v.Seq) + "/" + strconv.Itoa(v.Call.Attempts)))
	return p*4/5 + p*2/5*time.Duration(h.Sum32()%1000)/1000 // 80 % to 120 %
}

// told is what somebody needs to know about an answer.
func (m *Machine) told(v *Visit, a Answer) map[string]any {
	out := map[string]any{}
	if c := m.Cat.Component(v.Call.Component); c != nil {
		out["component"] = c.Title
	}
	for key, value := range map[string]string{"code": a.Code, "message": a.Message, "title": m.reason(v, a)} {
		if value != "" {
			out[key] = value
		}
	}
	if v.Call.Unsure {
		out["unsure"] = true
	}
	return out
}

// Refusal is why a component refused a step: the code of it, and as people read it.
func (m *Machine) Refusal(v *Visit) (code, title string) {
	if v.State != Refused || v.Call == nil {
		return "", ""
	}
	code, _ = v.Output["refused"].(string)
	return code, either(m.reason(v, Answer{Code: code}), code)
}

func (m *Machine) reason(v *Visit, a Answer) string {
	if action := m.Cat.Action(v.Call.Action); action != nil {
		if r := action.Refusal(a.Code); r != nil {
			return r.Title
		}
	}
	return ""
}
