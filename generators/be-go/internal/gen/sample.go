package gen

import (
	"encoding/json"
	"slices"
)

// SamplePayload is a minimal valid create payload for the resource: every
// required property with a type-correct value, required collections with one
// element. Generated tests use it (and so does the CTK payload, Stage 7).
func (r *Resource) SamplePayload() string {
	v := sample(r.Root, r.CreateProps, 0)
	if f := r.Root.FieldByRole(RoleType); f != nil && f.OnWire() && (!r.Root.Full || r.CreateProps == nil || slices.Contains(r.CreateProps, f.Wire)) {
		v[f.Wire] = r.Name
	}
	data, _ := json.Marshal(v)
	return string(data)
}

func sample(m *Model, allowed []string, depth int) map[string]any {
	out := map[string]any{}
	ok := func(wire string) bool { return allowed == nil || slices.Contains(allowed, wire) }
	for _, f := range m.Fields {
		if !f.OnWire() || !f.Required || !ok(f.Wire) {
			continue
		}
		out[f.Wire] = sampleValue(f, m)
	}
	if depth > 4 {
		return out
	}
	for _, rf := range m.Refs {
		if !rf.Required || !ok(rf.Wire) {
			continue
		}
		if rf.Resource || rf.Checks != nil {
			out[rf.Wire] = map[string]any{"id": "00000000-0000-4000-8000-000000000001"}
		} else {
			out[rf.Wire] = sample(rf.Model, nil, depth+1)
		}
	}
	for _, ch := range m.Children {
		if ch.MinItems > 0 && ok(ch.Wire) {
			items := make([]any, ch.MinItems)
			for i := range items {
				items[i] = sampleItem(ch.Model, depth+1)
			}
			out[ch.Wire] = items
		}
	}
	return out
}

// sampleItem is an element of a list: an object, or in third normal form also a plain value.
func sampleItem(m *Model, depth int) any {
	if f := m.Value(); f != nil {
		return sampleValue(f, m)
	}
	if m.List {
		return "sample"
	}
	return sample(m, nil, depth)
}

func sampleValue(f *Field, m *Model) any {
	if len(f.Enum) > 0 && f.Base == TString {
		return f.Enum[0]
	}
	switch f.Base {
	case TInt:
		return 1
	case TFloat, TDecimal:
		return 1.5
	case TBool:
		return true
	case TTime:
		return "2024-01-01T00:00:00Z"
	case TJSON:
		if f.JSONArray {
			return []any{}
		}
		return map[string]any{}
	}
	switch f.Role {
	case RoleType:
		return m.Class
	case RoleWireID, RolePK:
		return "00000000-0000-4000-8000-000000000002"
	}
	switch f.Format {
	case "date":
		return "2024-01-31"
	case "time":
		return "06:00"
	}
	text := "sample " + f.Wire
	if n := f.MaxLength(); n > 0 && len(text) > n {
		return text[:n]
	}
	return text
}

// UniqueSent are the unique attributes a client can send. One that only the service writes
// is different by itself.
func (r *Resource) UniqueSent() []*Field {
	return slices.DeleteFunc(slices.Clone(r.Root.Unique), func(f *Field) bool { return r.CreateProps != nil && !slices.Contains(r.CreateProps, f.Wire) })
}

// SampleText is an attribute tests can change at will; nil when there is none.
func (r *Resource) SampleText() *Field {
	for _, f := range r.Root.Fields {
		if n := f.MaxLength(); f.Format != "" || (n > 0 && n < 8) {
			continue // the values of the tests have to fit
		}
		if f.Patchable() && f.Base == TString && len(f.Enum) == 0 && f != r.StateField && (r.UpdateProps == nil || slices.Contains(r.UpdateProps, f.Wire)) {
			return f
		}
	}
	return nil
}

// SampleList is a collection PATCH can replace, with one element for it.
type SampleList struct{ Wire, Item string }

// SampleList returns the first one; nil when there is none.
func (r *Resource) SampleList() *SampleList {
	for _, ch := range r.Root.WireChildren() {
		if r.UpdateProps == nil || slices.Contains(r.UpdateProps, ch.Wire) {
			data, _ := json.Marshal(sampleItem(ch.Model, 1))
			return &SampleList{Wire: ch.Wire, Item: string(data)}
		}
	}
	return nil
}
