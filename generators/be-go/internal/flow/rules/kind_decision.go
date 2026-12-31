package rules

import (
	"encoding/json"
	"strconv"

	"tmfoda/internal/when"
)

// A decision: the first branch whose condition holds is the way.
func init() {
	register("decision", &kind{
		about: About{Icon: "Split", Group: "decide", Title: words("Keputusan", "Decision"), Hint: words("Memilih satu jalan menurut isian.", "Chooses one way by what is filled in."),
			Says: words("Pilih jalan", "Choose the way"), Parts: []Part{{At: "branches", Kind: "branches", Title: words("Jalan", "Ways"), Required: true}},
			Exits: []AboutExit{{At: "branches", Many: true}, {At: "otherwise", Main: true}}},
		exits: func(s *Step) []Exit {
			var out []Exit
			for i, b := range s.Branches {
				out = append(out, Exit{At: "branches." + strconv.Itoa(i) + ".next", Target: b.Next, Needed: true})
			}
			other := Exit{At: "otherwise.next", Needed: true}
			if s.Otherwise != nil {
				other.Target = s.Otherwise.Next
			}
			return append(out, other)
		},
		reads: func(s *Step) []read {
			var out []read
			for i, b := range s.Branches {
				out = append(out, read{at: "branches." + strconv.Itoa(i) + ".when", when: b.When})
			}
			return out
		},
		check: func(c *checker, s *Step) {
			if len(s.Branches) == 0 {
				c.bad(s, "branches", "branch-missing", nil)
			}
			for i, b := range s.Branches {
				at := "branches." + strconv.Itoa(i)
				if len(b.When) == 0 {
					c.bad(s, at+".when", "input-required", map[string]any{"title": b.Title})
				}
				if b.Title == "" {
					c.warn(s, at+".title", "title-missing", nil)
				}
			}
		},
		enter: decide,
		skip: func(s *Step, output map[string]any) (string, string) {
			i := index(output["branch"])
			if i < 0 || i >= len(s.Branches) {
				return "otherwise.next", s.Otherwise.Next
			}
			return "branches." + strconv.Itoa(i) + ".next", s.Branches[i].Next
		},
	})
}

func decide(m *Machine, v *Visit, s *Step) {
	scope := m.scope(v.Place)
	var looked []any
	for i, b := range s.Branches {
		verdict := when.Holds(b.When, scope)
		because := reasons(b.When, scope)
		if verdict == when.Unclear {
			m.stick(v, "unclear", map[string]any{"title": either(b.Title, s.Called())})
			return
		}
		if verdict == when.Yes {
			v.Output = map[string]any{"branch": i, "because": because}
			m.chose(v, s, i, b.Title, b.Next)
			return
		}
		looked = append(looked, because...)
	}
	v.Output = map[string]any{"branch": -1, "because": looked}
	m.chose(v, s, -1, either(s.Otherwise.Title, "otherwise"), s.Otherwise.Next)
}

func (m *Machine) chose(v *Visit, s *Step, i int, title, target string) {
	exit := "otherwise.next"
	if i >= 0 {
		exit = "branches." + strconv.Itoa(i) + ".next"
	}
	m.log("chose", v, nil, map[string]any{"branch": i, "title": title})
	m.finish(v, way{state: Done, exit: exit, target: target, code: "chosen", params: map[string]any{"exit": exit, "title": title}})
}

// reasons are the comparisons in a condition with the values they had, for people to read.
func reasons(c map[string]any, s when.Scope) []any {
	for _, group := range []string{"all", "any"} {
		if list, ok := c[group].([]any); ok {
			var out []any
			for _, x := range list {
				if one, ok := x.(map[string]any); ok && len(out) < 20 {
					out = append(out, reasons(one, s)...)
				}
			}
			return out
		}
	}
	holds := when.Holds(c, s) == when.Yes
	for _, each := range []string{"some", "every", "none"} {
		if path, ok := c[each].(string); ok {
			return []any{map[string]any{"field": path, "is": each, "holds": holds}}
		}
	}
	field, _ := c["field"].(string)
	look := map[string]any{"from": field}
	if c["take"] != nil {
		look["take"] = c["take"]
	}
	for _, op := range when.Operators {
		side, ok := c[op]
		if !ok {
			continue
		}
		value, _ := when.Value(look, s)
		than := side
		if m, ok := side.(map[string]any); ok {
			than, _ = when.Value(m, s)
		}
		return []any{map[string]any{"field": field, "is": op, "than": than, "value": value, "holds": holds}}
	}
	return nil
}

// index is a whole number, or -1.
func index(v any) int {
	switch x := v.(type) {
	case int:
		return x
	case json.Number:
		if i, err := strconv.Atoi(x.String()); err == nil {
			return i
		}
	}
	return -1
}
