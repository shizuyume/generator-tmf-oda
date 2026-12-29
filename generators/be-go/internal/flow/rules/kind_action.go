package rules

import (
	"strings"

	"tmfoda/internal/when"
)

// An action: a component does something, once.
func init() {
	register("action", &kind{
		about: About{Icon: "Zap", Group: "do", Title: words("Aksi", "Action"), Hint: words("Meminta sebuah bagian aplikasi melakukan sesuatu.", "Asks a part of the application to do something."),
			Says: words("{action}", "{action}"), Parts: []Part{
				{At: "action", Kind: "action", Title: words("Yang dilakukan", "What to do"), Required: true},
				{At: "input", Kind: "value", Title: words("Isian", "Inputs")},
				{At: "retry", Kind: "span", Title: words("Diulang selama", "Tried again for")},
				{At: "undo", Kind: "choice", Title: words("Bila dibatalkan", "When taken back")}},
			Exits: []AboutExit{{At: "next", Main: true}, {At: "refused", Many: true}, {At: "failed"}}},
		exits: func(s *Step) []Exit {
			out := next(s)
			for _, code := range sortedKeys(s.Refused) {
				out = append(out, Exit{At: "refused." + code, Target: s.Refused[code]})
			}
			return optional(out, "failed", s.Failed)
		},
		reads: func(s *Step) []read {
			out := inputs("input", s.Input)
			if s.Undo != nil {
				out = append(out, inputs("undo.input", s.Undo.Input)...)
			}
			return out
		},
		check: checkAction,
		enter: func(m *Machine, v *Visit, s *Step) {
			v.Call = &Call{Action: s.Action, Component: ComponentOf(s.Action)}
			m.call(v)
		},
		result: func(t Typing, s *Step, rest []when.Step) (Typed, bool) {
			a := t.Cat.Action(s.Action)
			if a == nil || len(rest) == 0 {
				return Typed{}, false
			}
			out, ok := t.fields(a.Output, rest)
			out.Optional = out.Optional && len(rest) > 1 && rest[len(rest)-1].Key != "id"
			return out, ok
		},
		skip: skipToNext,
	})
}

// checkAction finds what an action lacks: it has to be there, and its inputs have to fit.
func checkAction(c *checker, s *Step) {
	a := c.action(s)
	if a == nil {
		return
	}
	c.inputs(s, "input", s.Input, a.Input)
	if a.Retired != nil {
		c.warn(s, "action", "retired", map[string]any{"title": a.Title, "instead": c.titleOf(a.Retired.Instead)})
	}
	if !a.Repeatable() {
		c.warn(s, "action", "action-unsafe", map[string]any{"title": a.Title})
	}
	c.span(s, "retry.for", retryFor(s), longestRetry(a))
	c.refusals(s, a)
	c.undo(s, a)
}

func retryFor(s *Step) string {
	if s.Retry == nil {
		return ""
	}
	return s.Retry.For
}

// refusals: every reason that is known should lead somewhere on purpose.
func (c *checker) refusals(s *Step, a *Action) {
	var open []string
	for _, r := range a.Refusals {
		if s.Refused[r.Code] == "" && s.Refused["other"] == "" && c.Doc.Defaults.Refused == "" {
			open = append(open, r.Title)
		}
	}
	if len(open) > 0 {
		c.warn(s, "refused", "refusal-open", map[string]any{"refusals": open})
	}
	for _, code := range sortedKeys(s.Refused) {
		if code != "other" && a.Refusal(code) == nil {
			c.bad(s, "refused."+code, "field-unknown", map[string]any{"title": code})
		}
	}
}

// undo: what cannot be taken back has to be decided about, when something behind it can still fail.
func (c *checker) undo(s *Step, a *Action) {
	if s.Undo != nil {
		if s.Undo.Action != "" {
			if b := c.Cat.Action(s.Undo.Action); b == nil {
				c.bad(s, "undo.action", "action-gone", map[string]any{"title": s.Undo.Action})
			} else {
				c.inputs(s, "undo.input", s.Undo.Input, b.Input)
			}
		}
		if s.Undo.By != nil {
			c.who(s, "undo.by", s.Undo.By)
		}
		return
	}
	if a.Undo.Never != "" && c.canFailAfter(s) {
		c.bad(s, "undo", "undo-open", map[string]any{"why": a.Undo.Never})
	}
	if a.Undo.Action != "" {
		if other := c.changedAfter(s, a); other != "" {
			c.warn(s, "undo", "undo-blocked", map[string]any{"step": other})
		}
	}
}

// longestRetry is how long a key is remembered at the most: for good by our own components.
func longestRetry(a *Action) string {
	switch kept := a.Call.KeptFor; {
	case kept == "forever":
		return "30d"
	case strings.HasSuffix(kept, "d"), strings.HasSuffix(kept, "w"):
		return "30d"
	}
	return "20h"
}
