package rules

import (
	"strconv"

	"tmfoda/internal/when"
)

// Steps that have others inside: branches that run at the same time, and the same steps for each row.
func init() {
	register("parallel", &kind{
		about: About{Icon: "GitFork", Group: "decide", Title: words("Bersamaan", "At the same time"), Hint: words("Beberapa bagian berjalan bersama, lalu bertemu lagi.", "Several parts run together and meet again."),
			Says: words("{branches} bagian bersamaan", "{branches} parts at the same time"), Parts: []Part{{At: "branches", Kind: "branches", Title: words("Bagian", "Parts"), Required: true}},
			Exits: []AboutExit{{At: "branches", Many: true, Inside: true}, {At: "join", Main: true}}},
		exits: func(s *Step) []Exit {
			var out []Exit
			for i, b := range s.Branches {
				out = append(out, Exit{At: "branches." + strconv.Itoa(i) + ".next", Target: b.Next, Inside: true, Index: i, Needed: true})
			}
			return append(out, Exit{At: "join", Target: s.Join, Needed: true})
		},
		reads: func(*Step) []read { return nil },
		check: func(c *checker, s *Step) {
			if len(s.Branches) < 2 {
				c.bad(s, "branches", "branch-missing", nil)
			}
		},
		enter: func(m *Machine, v *Visit, s *Step) {
			v.State, v.Rows = WaitsFor, &Rows{Total: len(s.Branches)}
			for i, b := range s.Branches {
				if !v.Active() || m.Run.Undo != nil || m.Run.Ended != nil {
					return // a branch took the process elsewhere
				}
				v.Rows.Begun++
				m.into(v, s, i, b.Next)
			}
		},
		arrived: func(m *Machine, v *Visit, s *Step) {
			if len(v.Rows.Done) == v.Rows.Total {
				m.finish(v, way{state: Done, exit: "join", target: s.Join, code: "chosen", params: map[string]any{"exit": "join"}})
			}
		},
		skip: func(s *Step, _ map[string]any) (string, string) { return "join", s.Join },
	})
	register("each", &kind{
		about: About{Icon: "ListChecks", Group: "decide", Title: words("Untuk setiap baris", "For each row"), Hint: words("Langkah yang sama untuk setiap isi sebuah daftar.", "The same steps for each entry of a list."),
			Says: words("Untuk setiap {rows}", "For each {rows}"), Parts: []Part{
				{At: "rows", Kind: "value", Title: words("Daftar", "List"), Required: true},
				{At: "atOnce", Kind: "choice", Title: words("Berapa sekaligus", "How many at once")}},
			Exits: []AboutExit{{At: "do", Inside: true}, {At: "join", Main: true}}},
		exits: func(s *Step) []Exit {
			return []Exit{{At: "do", Target: s.Do, Inside: true, Needed: true}, {At: "join", Target: s.Join, Needed: true}}
		},
		reads: func(s *Step) []read { return []read{{at: "rows", path: s.Rows}} },
		check: func(c *checker, s *Step) {
			if s.Rows == "" {
				c.bad(s, "rows", "input-required", map[string]any{"title": c.said("Daftar", "List")})
				return
			}
			if v, ok := c.At(s.Rows, c.place(s)); ok && v.Type != "list" {
				c.bad(s, "rows", "input-type", map[string]any{"title": v.Title})
			}
		},
		enter: func(m *Machine, v *Visit, s *Step) {
			items := when.Resolve(m.scope(v.Place).Data, s.Rows)
			if len(items) > maxRows {
				m.stick(v, "too-long", map[string]any{"rows": len(items)})
				return
			}
			v.State, v.Rows = WaitsFor, &Rows{Items: items, Total: len(items)}
			nextRows(m, v, s)
		},
		arrived: nextRows,
		skip:    func(s *Step, _ map[string]any) (string, string) { return "join", s.Join },
	})
}

// into goes into a branch or row.
func (m *Machine) into(v *Visit, s *Step, index int, target string) {
	if target == ToAttention {
		m.stick(v, "chosen", map[string]any{"exit": s.ID})
		return
	}
	m.follow(&Visit{Seq: v.Seq, Step: s.ID, Place: inside(v.Place, s.ID, index)}, way{exit: "branch", target: target})
}

// nextRows begins as many rows as may run at once, and ends the step after the last.
func nextRows(m *Machine, v *Visit, s *Step) {
	for v.Active() && v.Rows.Begun < v.Rows.Total && v.Rows.Begun-len(v.Rows.Done) < max(1, s.AtOnce) {
		if m.Run.Undo != nil || m.Run.Ended != nil {
			return
		}
		v.Rows.Begun++
		m.into(v, s, v.Rows.Begun-1, s.Do)
	}
	if v.Active() && len(v.Rows.Done) == v.Rows.Total {
		m.finish(v, way{state: Done, exit: "join", target: s.Join, code: "chosen", params: map[string]any{"exit": "join"}})
	}
}
