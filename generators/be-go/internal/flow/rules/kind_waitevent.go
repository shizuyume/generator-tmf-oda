package rules

import "tmfoda/internal/when"

// A wait for something to happen.
func init() {
	register("waitEvent", &kind{
		about: About{Icon: "Radio", Group: "wait", Title: words("Tunggu kejadian", "Wait for an event"), Hint: words("Berhenti sampai sesuatu terjadi pada sebuah data.", "Stops until something happens to a record."),
			Says: words("Tunggu: {event}", "Wait for: {event}"), Parts: []Part{
				{At: "event", Kind: "event", Title: words("Kejadian", "Event"), Required: true},
				{At: "match", Kind: "rows", Title: words("Milik data yang mana", "Of which record"), Required: true},
				{At: "when", Kind: "when", Title: words("Hanya bila", "Only when")},
				{At: "due", Kind: "span", Title: words("Batas waktu", "Time limit")}},
			Exits: []AboutExit{{At: "next", Main: true}, {At: "overdue"}}},
		waits: true,
		exits: func(s *Step) []Exit {
			out := next(s)
			if s.Overdue != nil {
				out = append(out, Exit{At: "overdue.next", Target: s.Overdue.Next, Needed: true})
			}
			return out
		},
		reads: func(s *Step) []read { return eventReads("", s.Event, s.Match, s.When) },
		check: func(c *checker, s *Step) {
			c.event(s, "event", s.Event)
			if len(s.Match) == 0 {
				c.bad(s, "match", "match-missing", nil)
			}
			c.span(s, "due", s.Due, "365d")
			switch {
			case s.Due == "":
				c.warn(s, "due", "due-open", nil)
			case s.Overdue == nil:
				c.warn(s, "overdue", "overdue-open", nil)
			}
			if s.Since != "" && c.Doc.Step(s.Since) == nil {
				c.bad(s, "since", "step-missing", map[string]any{"next": s.Since})
			}
		},
		enter: func(m *Machine, v *Visit, s *Step) {
			now := m.Now
			v.State, v.Wait, v.Due = WaitsFor, &Wait{Kind: "event", Until: m.after(s.Due), Look: true}, &now
		},
		due: func(m *Machine, v *Visit, s *Step) {
			v.Wait.Look = false // the engine has looked, and there was nothing
			if v.Wait.Until == nil || m.Now.Before(*v.Wait.Until) {
				v.Due = v.Wait.Until
				return
			}
			v.Wait.Late, v.Due = true, nil
			if s.Overdue == nil {
				return
			}
			m.log("overdue", v, nil, nil)
			m.finish(v, way{state: Done, exit: "overdue.next", target: s.Overdue.Next, code: "chosen", params: map[string]any{"exit": "overdue"}})
		},
		result: func(t Typing, s *Step, rest []when.Step) (Typed, bool) {
			if len(rest) == 0 {
				return Typed{}, false
			}
			return t.event(s.Event, rest)
		},
		skip: skipToNext,
	})
}

func eventReads(at, event string, match map[string]string, only map[string]any) []read {
	if at != "" {
		at += "."
	}
	var out []read
	for _, key := range sortedKeys(match) {
		out = append(out, read{at: at + "match", path: key, event: event}, read{at: at + "match", path: match[key], event: event})
	}
	if only != nil {
		out = append(out, read{at: at + "when", when: only, event: event})
	}
	return out
}
