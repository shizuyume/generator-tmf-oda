package gen

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
)

// FullPayload is a create payload with every attribute there is, down to the last table: each value
// is another one, a list has a second element, a list of itself is two levels deep, and a value of
// several kinds is there in each of them. A record that comes back as this was sent has lost nothing
// and mixed nothing up. An id that has to be the one of a record reads @@<Resource>@@.
//
// Another variant has other values for the same attributes.
func (r *Resource) FullPayload(variant int) string {
	f := &filler{n: variant * 5000}
	v := f.object(r.Root, 0)
	id := r.Root.FieldByRole(RolePK)
	for k := range v {
		if k == "id" && !id.Required || k == "href" || (r.CreateProps != nil && !slices.Contains(r.CreateProps, k)) {
			delete(v, k)
		}
	}
	if t := r.Root.FieldByRole(RoleType); v[t.Wire] != nil {
		v[t.Wire] = r.Name
	}
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", " ")
	_ = enc.Encode(v)
	return out.String()
}

// filler makes values up; n makes each of them another one.
type filler struct{ n int }

// maxNest is how many rows of the same table are inside of each other.
const maxNest = 2

func (f *filler) object(m *Model, nested int) map[string]any {
	out := f.plain(m, 0)
	for _, rf := range m.Refs {
		out[rf.Wire] = f.object(rf.Model, nested)
		if rf.Checks != nil {
			out[rf.Wire].(map[string]any)["id"] = "@@" + rf.Checks.Class + "@@"
		}
	}
	for _, ch := range m.WireChildren() {
		out[ch.Wire] = f.list(ch, nested)
	}
	if m.Nest != nil && nested < maxNest {
		out[m.Nest.Wire] = []any{f.object(m, nested+1), f.plain(m, 1)}
	}
	return out
}

func (f *filler) list(ch *Child, nested int) []any {
	m := ch.Model
	switch {
	case m.Several() != nil:
		out := f.each(m.Several())
		for len(out) < ch.MinItems {
			out = append(out, f.each(m.Several())...)
		}
		return out
	case m.List:
		var out []any
		for len(out) < max(2, ch.MinItems) {
			out = append(out, f.value(m.Value(), m))
		}
		return out
	}
	out := []any{f.object(m, nested)}
	for len(out) < max(2, ch.MinItems, kinds(m)) {
		out = append(out, f.plain(m, len(out)))
	}
	return out
}

// kinds is how many elements it takes for each mixed attribute to be there in every kind.
func kinds(m *Model) int {
	n := 0
	for _, x := range m.Mixed {
		n = max(n, len(x.Kinds()))
	}
	return n
}

// plain has the attributes of m that are in its own row, and those of several kinds, in the i-th.
func (f *filler) plain(m *Model, i int) map[string]any {
	out := map[string]any{}
	for _, field := range m.WireFields() {
		out[field.Wire] = f.value(field, m)
	}
	for _, x := range m.Mixed {
		k := x.Kinds()
		if kind := k[i%len(k)]; kind == "List" {
			out[x.Wire] = f.each(x.List.Model.Several())
		} else {
			out[x.Wire] = f.kind(kind)
		}
	}
	return out
}

// each has one value of every kind.
func (f *filler) each(x *Mixed) []any {
	var out []any
	for _, k := range x.Kinds() {
		out = append(out, f.kind(k))
	}
	return out
}

func (f *filler) kind(kind string) any {
	f.n++
	switch kind {
	case "Text":
		return fmt.Sprintf("value %d", f.n)
	case "Number":
		return float64(f.n) + 0.125
	case "Boolean":
		return f.n%2 == 0
	}
	return map[string]any{"n": f.n, "in": map[string]any{"list": []any{1.5, "two", nil, true}}}
}

func (f *filler) value(field *Field, m *Model) any {
	f.n++
	if len(field.Enum) > 0 && field.Base == TString {
		return field.Enum[f.n%len(field.Enum)]
	}
	switch field.Base {
	case TInt:
		return f.n
	case TFloat:
		return float64(f.n) + 0.25
	case TDecimal:
		return float64(f.n) + 0.5
	case TBool:
		return f.n%2 == 0
	case TTime:
		return time.Date(2024, 1, 1, 0, 0, f.n*61, 0, time.UTC).Format(time.RFC3339)
	case TJSON:
		if field.JSONArray {
			return []any{[]any{f.n, 1.5}, []any{2, 3}}
		}
		return f.kind("Object")
	}
	text := fmt.Sprintf("%s %d", field.Wire, f.n)
	switch field.Role {
	case RoleType:
		text = m.Class
	case RoleWireID, RolePK:
		text = fmt.Sprintf("id-%d", f.n)
	case RoleSchemaLoc:
		text = fmt.Sprintf("https://example.com/%d.schema.json", f.n)
	}
	if n := field.MaxLength(); n > 0 && len(text) > n {
		return strings.TrimSpace(text[len(text)-n:]) // the end is what differs
	}
	return text
}

// CutOff is where only a reference is kept, below a record, and something that is refused there.
type CutOff struct{ Path, Attribute string }

// CutOffs are the places of r a create payload can lead to.
func (r *Resource) CutOffs() []CutOff {
	var out []CutOff
	seen := map[*Model]bool{}
	var walk func(m *Model, path string)
	walk = func(m *Model, path string) {
		if seen[m] {
			return
		}
		seen[m] = true
		visit := func(to *Model, wire string, refused []string) {
			if m == r.Root && r.CreateProps != nil && !slices.Contains(r.CreateProps, wire) {
				return
			}
			at := join(path, wire)
			if len(refused) > 0 {
				out = append(out, CutOff{at, refused[0]})
			}
			walk(to, at)
		}
		for _, rf := range m.Refs {
			visit(rf.Model, rf.Wire, rf.Refused)
		}
		for _, ch := range m.WireChildren() {
			visit(ch.Model, ch.Wire, ch.Refused)
		}
	}
	walk(r.Root, "")
	return out
}

// TreePart is an attribute of a record with a table of its own.
type TreePart struct {
	Wire  string
	Empty bool // it can be taken away
}

// TreeParts are those of them that both a new record and PATCH take.
func (r *Resource) TreeParts() []TreePart {
	var out []TreePart
	add := func(wire string, needed bool) {
		if (r.UpdateProps == nil || slices.Contains(r.UpdateProps, wire)) && (r.CreateProps == nil || slices.Contains(r.CreateProps, wire)) {
			out = append(out, TreePart{wire, !needed})
		}
	}
	for _, rf := range r.Root.Refs {
		add(rf.Wire, rf.Required)
	}
	for _, x := range r.Root.Mixed {
		add(x.Wire, false)
	}
	for _, ch := range r.Root.WireChildren() {
		add(ch.Wire, false)
	}
	return out
}

// CheckedRecords are the resources a record of r refers to, where they have to be there.
func (r *Resource) CheckedRecords() []*Model {
	var out []*Model
	for _, m := range r.Models {
		for _, rf := range m.Refs {
			if rf.Checks != nil && !slices.Contains(out, rf.Checks) {
				out = append(out, rf.Checks)
			}
		}
	}
	return out
}

// FilterPaths leads to every attribute of every table of a record, each once.
func (r *Resource) FilterPaths() []string {
	var out []string
	seen := map[*Model]bool{}
	var walk func(m *Model, path string)
	walk = func(m *Model, path string) {
		if seen[m] {
			return
		}
		seen[m] = true
		if f := m.Value(); f != nil && f.Base != TJSON || m.Several() != nil {
			out = append(out, path)
			return
		}
		for _, f := range m.FilterFields() {
			if f.OnWire() {
				out = append(out, join(path, f.Wire))
			}
		}
		for _, x := range m.Mixed {
			out = append(out, join(path, x.Wire))
		}
		if m.Nest != nil {
			out = append(out, join(path, m.Nest.Wire+"."+m.WireFields()[0].Wire))
		}
		for _, rf := range m.Refs {
			walk(rf.Model, join(path, rf.Wire))
		}
		for _, ch := range m.WireChildren() {
			walk(ch.Model, join(path, ch.Wire))
		}
	}
	walk(r.Root, "")
	return out
}

// RefTable is a table whose rows are only referred to, and from where: conditions for a row x of it.
type RefTable struct {
	Table string
	From  []string
}

// RefTables are all of them.
func (c *Component) RefTables() []RefTable {
	from := map[*Model][]string{}
	for _, m := range c.Models {
		for _, rf := range m.Refs {
			from[rf.Model] = append(from[rf.Model], fmt.Sprintf("EXISTS (SELECT 1 FROM %q WHERE %q = x.\"id\")", m.Table, rf.FK.Column))
		}
	}
	var out []RefTable
	for _, m := range c.Models {
		if m.Kind != "ref" {
			continue
		}
		if m.Nest != nil {
			from[m] = append(from[m], fmt.Sprintf("x.%q IS NOT NULL", m.Nest.Parent.Column))
		}
		out = append(out, RefTable{m.Table, from[m]})
	}
	return out
}
