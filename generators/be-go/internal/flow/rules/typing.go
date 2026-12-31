package rules

import (
	"encoding/json"
	"slices"
	"strings"

	"tmfoda/internal/when"
)

// Typing says what kind of value is at a path in a flow, without a process.
type Typing struct {
	Doc      *Document
	Cat      *Catalog
	Language string // of the titles that no component gives
}

// Typed is what is at a path.
type Typed struct {
	*Field
	// Many: a list is on the way, and no row of it is chosen.
	Many bool
	// Optional: the value can be empty.
	Optional bool
	// Record is the resource when the value is a whole record.
	Record *Resource
}

// Codes of what is wrong with a path.
const (
	unknownField = "field-unknown"
	unknownStep  = "step"
)

var (
	text     = &Field{Type: "text"}
	datetime = &Field{Type: "datetime"}
	number   = &Field{Type: "number"}
)

// parts are what a value with parts consists of.
var parts = map[string]map[string]*Field{
	"money":     {"value": number, "unit": text},
	"quantity":  {"amount": number, "units": text},
	"period":    {"startDateTime": datetime, "endDateTime": datetime},
	"reference": {"id": text, "name": text, "@referredType": text, "href": text},
	"record":    {"id": text, "name": text, "@type": text, "href": text},
}

// Place says where an expression stands: in which step, and what item and event are there.
type Place struct {
	Step  *Step
	Item  *Typed
	Event string // the event that is judged, in stop and waitEvent
}

// At is what is at a path; ok is false when nothing in the application is called that.
func (t Typing) At(path string, at Place) (out Typed, ok bool) {
	steps, valid := when.ParsePath(path)
	if !valid {
		return Typed{}, false
	}
	root, rest := steps[0].Key, steps[1:]
	switch root {
	case "now":
		return Typed{Field: datetime}, len(rest) == 0
	case "run":
		if len(rest) == 1 && rest[0].Key == "number" {
			return Typed{Field: number}, true
		}
		return Typed{Field: datetime}, len(rest) == 1 && rest[0].Key == "startedAt"
	case "start":
		return t.start(rest)
	case "item":
		if at.Item == nil {
			return Typed{}, false
		}
		return t.inside(Typed{Field: at.Item.Field, Record: at.Item.Record}, rest)
	case "event":
		return t.event(at.Event, rest)
	case "steps":
		if len(rest) == 0 {
			return Typed{}, false
		}
		s := t.Doc.Step(rest[0].Key)
		if s == nil {
			return Typed{}, false
		}
		return t.result(s, rest[1:])
	}
	return Typed{}, false
}

func (t Typing) event(name string, rest []when.Step) (Typed, bool) {
	e := t.Cat.Event(name)
	if e == nil {
		return Typed{}, false
	}
	return t.record(t.Cat.Resource(e.Resource), rest)
}

func (t Typing) start(rest []when.Step) (Typed, bool) {
	if len(rest) > 0 && rest[0].Key == "by" {
		by := &Field{Type: "reference", Title: words("Diajukan oleh", "Submitted by").In(t.Language)}
		return t.inside(Typed{Field: by, Optional: true}, rest[1:])
	}
	if t.Doc.Start.Event != "" {
		return t.event(t.Doc.Start.Event, rest)
	}
	if t.Doc.Start.Manual == nil || len(rest) == 0 {
		return Typed{}, false
	}
	for i := range t.Doc.Start.Manual.Ask {
		if a := &t.Doc.Start.Manual.Ask[i]; a.Name == rest[0].Key {
			return t.pick(Typed{Field: &a.Field, Optional: !a.Required}, rest[0], rest[1:])
		}
	}
	return Typed{}, false
}

// result is what a step leaves behind.
func (t Typing) result(s *Step, rest []when.Step) (Typed, bool) {
	k := kinds[s.Type]
	if k == nil || k.result == nil {
		return Typed{}, false
	}
	return k.result(t, s, rest)
}

// record is a whole record, or something in it.
func (t Typing) record(r *Resource, rest []when.Step) (Typed, bool) {
	if r == nil {
		return Typed{}, false
	}
	return t.inside(Typed{Field: &Field{Type: "record", Title: r.Title, To: Names{r.Name}}, Record: r}, rest)
}

// fields finds a value among fields. A name can have dots itself, so the longest one that fits counts.
func (t Typing) fields(f *Fields, rest []when.Step) (Typed, bool) {
	for n := len(rest); n > 0; n-- {
		keys := make([]string, n)
		for i, s := range rest[:n] {
			keys[i] = s.Key
		}
		if field := f.Get(strings.Join(keys, ".")); field != nil {
			return t.pick(Typed{Field: field, Optional: !field.Required}, rest[n-1], rest[n:])
		}
	}
	return Typed{}, false
}

// pick is a value of which a step on the path may have chosen a row.
func (t Typing) pick(v Typed, chosen when.Step, rest []when.Step) (Typed, bool) {
	if v.Type != "list" {
		return t.insideOf(v, rest, chosen.Index < 0 && chosen.Name == "")
	}
	if chosen.Index >= 0 || chosen.Name != "" {
		row := rowOf(v)
		row.Optional = true
		return t.inside(row, rest)
	}
	return t.inside(v, rest)
}

func (t Typing) insideOf(v Typed, rest []when.Step, ok bool) (Typed, bool) {
	if !ok {
		return Typed{}, false
	}
	return t.inside(v, rest)
}

// inside goes on from a value: into its parts, the fields of its record, or the rows of a list.
func (t Typing) inside(v Typed, rest []when.Step) (Typed, bool) {
	if len(rest) == 0 {
		return v, true
	}
	switch v.Type {
	case "list", "row":
		out, ok := t.fields(v.Of, rest)
		out.Many = out.Many || v.Type == "list"
		return out, ok
	case "record":
		r := v.Record
		if r == nil && len(v.To) == 1 {
			r = t.Cat.Resource(v.To[0])
		}
		if r != nil {
			if out, ok := t.fields(r.Fields, rest); ok {
				if r.States != nil && len(rest) == 1 && rest[0].Key == r.States.Field {
					out.Optional = false // every record has a state
				}
				return out, true
			}
		}
	}
	part := parts[v.Type][rest[0].Key]
	if part == nil || len(rest) > 1 {
		return Typed{}, false
	}
	named := *part
	named.Title = v.Title
	return Typed{Field: &named, Optional: v.Optional || rest[0].Key != "id", Many: v.Many}, true
}

// itemOf is what item is in the rows of a list.
func (t Typing) itemOf(path string, at Place) *Typed {
	list, ok := t.At(path, at)
	if !ok || list.Type != "list" {
		return nil
	}
	row := rowOf(list)
	return &row
}

// value is the type an input gives, for what is known of it. nil: it says nothing about its type.
func (t Typing) value(expression any, at Place) *Typed {
	switch x := expression.(type) {
	case string:
		return &Typed{Field: text}
	case bool:
		return &Typed{Field: &Field{Type: "boolean"}}
	case json.Number:
		return &Typed{Field: number}
	case map[string]any:
		if from, ok := x["from"].(string); ok {
			return t.found(from, x, at)
		}
		if _, ok := x["text"].(string); ok {
			return &Typed{Field: text}
		}
		if _, ok := x["each"]; ok {
			return &Typed{Field: &Field{Type: "list"}}
		}
	}
	return nil
}

// found is the type of { from, take, or }.
func (t Typing) found(from string, x map[string]any, at Place) *Typed {
	v, ok := t.At(from, at)
	if !ok {
		return nil
	}
	if _, ok := x["or"]; ok {
		v.Optional = false
	}
	switch x["take"] {
	case "count":
		return &Typed{Field: number}
	case nil:
	default:
		v.Many = false
	}
	return &v
}

// accepts says whether an input of one type takes a value of another.
func accepts(want, got string) bool {
	if want == got {
		return true
	}
	like := map[string][]string{
		"text":      {"number", "integer", "choice", "date", "datetime", "time", "boolean", "reference", "record"},
		"number":    {"integer", "text", "money", "quantity"},
		"integer":   {"number", "text"},
		"choice":    {"text", "number", "boolean"},
		"date":      {"datetime", "text"},
		"datetime":  {"date", "text"},
		"time":      {"text"},
		"money":     {"number"},
		"quantity":  {"number"},
		"reference": {"record", "text"},
		"record":    {"reference", "text"},
	}
	return slices.Contains(like[want], got)
}

// rowOf is one row of a list: a record itself where the list is of records that were found.
func rowOf(list Typed) Typed {
	if len(list.To) == 1 {
		return Typed{Field: &Field{Type: "record", Title: list.Title, To: list.To}}
	}
	return Typed{Field: &Field{Type: "row", Title: list.Title, Of: list.Of}}
}
