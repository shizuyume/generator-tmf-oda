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
	if f := r.Root.FieldByRole(RoleType); f != nil && f.OnWire() {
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
		if rf.Resource {
			out[rf.Wire] = map[string]any{"id": "00000000-0000-4000-8000-000000000001"}
		} else {
			out[rf.Wire] = sample(rf.Model, nil, depth+1)
		}
	}
	for _, ch := range m.Children {
		if ch.MinItems > 0 && ok(ch.Wire) {
			items := make([]any, ch.MinItems)
			for i := range items {
				items[i] = sample(ch.Model, nil, depth+1)
			}
			out[ch.Wire] = items
		}
	}
	return out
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
	return "sample " + f.Wire
}
