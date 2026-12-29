package rules

import (
	"fmt"
	"strings"
	"time"

	"tmfoda/internal/when"
)

const (
	mostRows    = 50 // of a list that is shown; the rest is counted
	mostColumns = 6
)

// Shown is a value with what people call it: { title, type, value }. Personal values are only shown to
// somebody who has to decide about them.
func (c *Catalog) Shown(v any, f *Field, personal bool) map[string]any {
	if f == nil || f.Hidden || when.Empty(v) {
		return nil
	}
	out := map[string]any{"title": f.Title, "type": shownType(f)}
	if f.Personal && !personal {
		out["personal"] = true
		return out
	}
	if f.Type == "list" {
		rows, _ := v.([]any)
		out["value"], out["more"] = c.shownRows(rows, f.Of, nil, personal), max(0, len(rows)-mostRows)
		return out
	}
	out["value"] = c.shownValue(v, f)
	return out
}

func shownType(f *Field) string {
	if f.Type == "row" {
		return "list"
	}
	return f.Type
}

func (c *Catalog) shownValue(v any, f *Field) any {
	switch f.Type {
	case "choice":
		title := fmt.Sprint(v)
		for _, o := range f.Options {
			if o.Value == v {
				title = o.Title
			}
		}
		return map[string]any{"value": v, "title": title}
	case "reference", "record":
		m, ok := v.(map[string]any)
		if !ok {
			return v
		}
		out := map[string]any{"resource": nil, "id": m["id"], "name": m["name"]}
		if to := c.meant(f.To, m["@referredType"]); to != "" {
			out["resource"] = to
		}
		return out
	}
	return v
}

// meant is which of several kinds of record a reference is to. Empty: nobody here has it.
func (c *Catalog) meant(to Names, referred any) string {
	kind, _ := referred.(string)
	for _, name := range to {
		last := name[strings.LastIndex(name, ".")+1:]
		if (len(to) == 1 || strings.EqualFold(last, kind)) && c.Component(ComponentOf(name)) != nil {
			return name
		}
	}
	return ""
}

// shownRows gives every row the same columns in the same order, so an empty one has a place too.
func (c *Catalog) shownRows(rows []any, of *Fields, columns []string, personal bool) []any {
	if of == nil {
		return rows[:min(len(rows), mostRows)]
	}
	if columns == nil {
		for _, name := range of.Names {
			if f := of.Get(name); !f.Hidden && f.Type != "list" && len(columns) < mostColumns {
				columns = append(columns, name)
			}
		}
	}
	out := []any{}
	for _, row := range rows[:min(len(rows), mostRows)] {
		line := make([]any, 0, len(columns))
		for _, name := range columns {
			f := of.Get(name)
			if f == nil {
				continue
			}
			cell := c.Shown(when.Read(row, name), f, personal)
			if cell == nil {
				cell = map[string]any{"title": f.Title, "type": f.Type, "value": nil}
			}
			line = append(line, cell)
		}
		out = append(out, line)
	}
	return out
}

// ShownAll are several values, in the order of their fields.
func (c *Catalog) ShownAll(values map[string]any, fields *Fields, personal bool) []any {
	out := []any{}
	if fields == nil {
		return out
	}
	for _, name := range fields.Names {
		if one := c.Shown(when.Read(values, name), fields.Get(name), personal); one != nil {
			out = append(out, one)
		}
	}
	return out
}

// Facts are what somebody who decides sees: what the step says to show, and nothing else.
func (m *Machine) Facts(v *Visit, language string) []any {
	s := m.Doc.Step(v.Step)
	t := Typing{Doc: m.Doc, Cat: m.Cat, Language: language}
	graph := newGraph(m.Doc)
	c := &checker{Typing: t, graph: graph}
	place, data := c.place(s), m.scope(v.Place).Data
	out := []any{}
	for _, show := range s.Show {
		f, ok := t.At(show.Field, place)
		if !ok {
			continue
		}
		value := when.Read(data, show.Field)
		field := *f.Field
		if f.Many {
			field = Field{Type: "list", Title: f.Title}
		}
		if f.Record != nil && field.Type == "record" {
			field.Title = either(field.Title, f.Record.Title)
		}
		one := m.Cat.Shown(value, &field, true)
		if rows, ok := value.([]any); ok && one != nil && show.Of != nil {
			one["value"] = m.Cat.shownRows(rows, field.Of, show.Of, true)
		}
		if one != nil {
			out = append(out, one)
		}
	}
	return out
}

// Fields are what an action, a search or another flow is given, and what it gives back.
func (m *Machine) Fields(s *Step) (in, out *Fields) {
	if a := m.Cat.Action(s.Action); a != nil {
		return a.Input, a.Output
	}
	if q := m.Cat.Query(s.Find); q != nil {
		if r := m.Cat.Resource(q.Resource); r != nil {
			return r.withID(), r.withID()
		}
	}
	if info, ok := m.Cat.Flows[s.Flow]; ok {
		names, by := make([]string, len(info.Ask)), map[string]*Field{}
		for i := range info.Ask {
			names[i], by[info.Ask[i].Name] = info.Ask[i].Name, &info.Ask[i].Field
		}
		return NewFields(names, by), nil
	}
	return nil, nil
}

// Chosen is why a decision went the way it did, with titles.
func (m *Machine) Chosen(v *Visit, language string) map[string]any {
	s := m.Doc.Step(v.Step)
	if s.Type != "decision" || v.Output == nil {
		return nil
	}
	i := index(v.Output["branch"])
	title := words("Lainnya", "Otherwise").In(language)
	if s.Otherwise != nil && s.Otherwise.Title != "" {
		title = s.Otherwise.Title
	}
	if i >= 0 && i < len(s.Branches) {
		title = s.Branches[i].Title
	}
	c := &checker{Typing: Typing{Doc: m.Doc, Cat: m.Cat, Language: language}, graph: newGraph(m.Doc)}
	list, _ := v.Output["because"].([]any)
	because := make([]any, 0, len(list))
	for _, x := range list {
		one, _ := x.(map[string]any)
		field, _ := one["field"].(string)
		shown := map[string]any{"title": field, "is": one["is"], "than": one["than"], "holds": one["holds"]}
		if f, ok := c.At(field, c.place(s)); ok {
			shown["title"], shown["type"] = either(f.Title, field), f.Type
			if f.Personal {
				shown["personal"] = true
				because = append(because, shown)
				continue
			}
			if value := m.Cat.Shown(one["value"], f.Field, false); value != nil {
				shown["value"] = value["value"]
			}
		}
		because = append(because, shown)
	}
	return map[string]any{"branch": i, "title": title, "because": because}
}

// Span is a length of time as ISO 8601 writes it.
func Span(d time.Duration) string {
	if d < time.Second {
		return "PT0S"
	}
	days := int(d / (24 * time.Hour))
	d -= time.Duration(days) * 24 * time.Hour
	out := "P"
	if days > 0 {
		out += fmt.Sprintf("%dD", days)
	}
	if d < time.Second {
		return out
	}
	out += "T"
	for _, part := range []struct {
		unit time.Duration
		name string
	}{{time.Hour, "H"}, {time.Minute, "M"}, {time.Second, "S"}} {
		if n := int(d / part.unit); n > 0 {
			out += fmt.Sprintf("%d%s", n, part.name)
			d -= time.Duration(n) * part.unit
		}
	}
	return out
}
