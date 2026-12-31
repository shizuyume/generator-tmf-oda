package rules

import "tmfoda/internal/when"

// A search: it reads records and changes nothing.
func init() {
	register("find", &kind{
		about: About{Icon: "Search", Group: "do", Title: words("Cari data", "Find data"), Hint: words("Membaca data terbaru tanpa mengubahnya.", "Reads the newest data without changing it."),
			Says: words("{find}", "{find}"), Parts: []Part{
				{At: "find", Kind: "find", Title: words("Yang dicari", "What to find"), Required: true},
				{At: "where", Kind: "value", Title: words("Yang cocok dengan", "Matching")},
				{At: "take", Kind: "choice", Title: words("Diambil", "Taken"), Options: []AboutOption{{Value: "one", Title: words("Satu data", "One record")}, {Value: "list", Title: words("Semua yang cocok", "All that match")}}}},
			Exits: []AboutExit{{At: "next", Main: true}, {At: "none"}, {At: "failed"}}},
		exits: func(s *Step) []Exit {
			return optional(optional(next(s), "none", s.None), "failed", s.Failed)
		},
		reads: func(s *Step) []read { return inputs("where", s.Where) },
		check: func(c *checker, s *Step) {
			q := c.query(s)
			if q == nil {
				return
			}
			c.filters(s, q)
			c.span(s, "retry.for", retryFor(s), "30d")
		},
		enter: func(m *Machine, v *Visit, s *Step) {
			v.Call = &Call{Action: s.Find, Component: ComponentOf(s.Find)}
			m.call(v)
		},
		result: func(t Typing, s *Step, rest []when.Step) (Typed, bool) {
			q := t.Cat.Query(s.Find)
			if q == nil {
				return Typed{}, false
			}
			r := t.Cat.Resource(q.Resource)
			if s.Take != "list" {
				return t.record(r, rest)
			}
			if r == nil || len(rest) == 0 || rest[0].Key != "rows" {
				return Typed{}, false
			}
			return t.pick(Typed{Field: &Field{Type: "list", Title: r.Title, To: Names{r.Name}, Of: r.withID()}}, rest[0], rest[1:])
		},
		skip: skipToNext,
	})
}

// withID are the fields of a record as a row has them: with its id and name.
func (r *Resource) withID() *Fields {
	names := append([]string{"id", "name"}, r.Fields.Names...)
	by := map[string]*Field{"id": text, "name": text}
	for name, f := range r.Fields.byName {
		by[name] = f
	}
	return NewFields(names, by)
}

// found ends a search with what was found.
func (m *Machine) found(v *Visit, s *Step, rows []any) {
	if s.Take == "list" {
		v.Output = map[string]any{"rows": rows}
		m.finish(v, way{state: Done, exit: "next", target: s.Next})
		return
	}
	switch len(rows) {
	case 0:
		m.finish(v, way{state: Done, exit: "none", target: either(s.None, ToAttention), code: "chosen", params: map[string]any{"exit": "none"}})
	case 1:
		v.Output, _ = rows[0].(map[string]any)
		m.finish(v, way{state: Done, exit: "next", target: s.Next})
	default: // nobody said which one
		m.stick(v, "unclear", map[string]any{"title": s.Called(), "count": len(rows)})
	}
}
