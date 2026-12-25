package gen

import (
	"fmt"
	"maps"
	"slices"
	"strings"

	"tmfoda/internal/naming"
)

// WireType is the Go type a property is decoded into (jsonx.Get[T]).
func (f *Field) WireType() string {
	switch f.Base {
	case TString:
		return "string"
	case TInt:
		return "int64"
	case TFloat:
		return "float64"
	case TBool:
		return "bool"
	case TTime:
		return "time.Time"
	case TDecimal:
		return "tmf.Decimal"
	default:
		return "json.RawMessage"
	}
}

// RespType is the Go type of the property in a response struct.
func (f *Field) RespType() string {
	if f.Role == RolePK {
		return "*string"
	}
	return f.GoType
}

// MaxLength is the number of characters the column holds, 0 when unlimited.
func (f *Field) MaxLength() int {
	n := 0
	_, _ = fmt.Sscanf(f.DBType, "varchar(%d)", &n)
	return n
}

// Precision and Scale of a decimal column.
func (f *Field) Precision() int { p, _ := f.numeric(); return p }
func (f *Field) Scale() int     { _, s := f.numeric(); return s }

func (f *Field) numeric() (p, s int) {
	_, _ = fmt.Sscanf(f.DBType, "numeric(%d,%d)", &p, &s)
	return p, s
}

// Immutable fields are accepted on PATCH but ignored (parity B-23).
func (f *Field) Immutable() bool {
	switch f.Role {
	case RolePK, RoleType, RoleSchemaLoc, RoleBaseType:
		return true
	}
	return f.IsVersion
}

// Patchable reports whether PATCH may change the field.
func (f *Field) Patchable() bool { return f.OnWire() && !f.Immutable() }

// InputName is the unexported decoded-payload type of a model.
func (m *Model) InputName() string { return naming.Unexported(m.Class) + "Input" }

// SynthHref reports whether the response carries a generated href: roots and
// owned (non-reference) children, unless the model stores an href itself.
func (m *Model) SynthHref() bool {
	for _, f := range m.Fields {
		if f.Wire == "href" {
			return false
		}
	}
	return m.Kind == "root" || (m.Kind == "child" && !m.RefLike)
}

// WireID is the field carrying the wire "id" (root PK or refId), or nil.
func (m *Model) WireID() *Field {
	if m.Kind == "root" {
		return m.FieldByRole(RolePK)
	}
	return m.FieldByRole(RoleWireID)
}

// HasRole reports whether a model has a field with the role.
func (m *Model) HasRole(role string) bool { return m.FieldByRole(role) != nil }

// VersionField returns the server-managed ref version field, or nil.
func (m *Model) VersionField() *Field {
	for _, f := range m.Fields {
		if f.IsVersion {
			return f
		}
	}
	return nil
}

// HasResourceRefs reports whether any model of the resource references another
// resource.
func (r *Resource) HasResourceRefs() bool {
	for _, m := range r.Models {
		for _, rf := range m.Refs {
			if rf.Resource {
				return true
			}
		}
	}
	return false
}

// PreloadGroup is what has to be loaded for one top-level attribute.
type PreloadGroup struct {
	Wire     string
	Preloads []Preload
}

// PreloadGroups groups the preloads by attribute, in their order.
func (r *Resource) PreloadGroups() []PreloadGroup {
	var out []PreloadGroup
	for _, p := range r.Preloads {
		if n := len(out); n > 0 && out[n-1].Wire == p.Wire {
			out[n-1].Preloads = append(out[n-1].Preloads, p)
			continue
		}
		out = append(out, PreloadGroup{Wire: p.Wire, Preloads: []Preload{p}})
	}
	return out
}

// LastUpdate is the attribute the server keeps at the time of the last change.
func (m *Model) LastUpdate() *Field {
	if f := m.WireField("lastUpdate"); f != nil && f.Base == TTime {
		return f
	}
	return nil
}

// ApplyUnique marks attributes whose value belongs to one live record only.
// rules: page of the frontend (the resource in camel case, or its collection) →
// attributes. A page that is none of these is an error: the rule would promise
// something nobody keeps.
func (c *Component) ApplyUnique(rules map[string][]string) error {
	left := maps.Clone(rules)
	for _, r := range c.Resources {
		for _, page := range slices.Compact([]string{r.Camel(), r.Segment}) {
			for _, wire := range left[page] {
				f := r.Root.WireField(wire)
				if f == nil || f.Base != TString {
					return fmt.Errorf("%s.%s: only a text attribute of the resource itself can be unique", r.Name, wire)
				}
				if !slices.Contains(r.Root.Unique, f) {
					r.Root.Unique = append(r.Root.Unique, f)
				}
			}
			delete(left, page)
		}
	}
	if len(left) > 0 {
		return fmt.Errorf("unique: there is no resource for %s", strings.Join(slices.Sorted(maps.Keys(left)), ", "))
	}
	return nil
}

// TakesID reports whether a client may choose the id of a new record.
func (r *Resource) TakesID() bool {
	return r.CreateProps == nil || slices.Contains(r.CreateProps, "id")
}

// VersionAttribute is the wire name of the version a client may change, or "".
func (r *Resource) VersionAttribute() string {
	for _, f := range r.Root.Fields {
		if f.Wire == "version" && f.Initial != "" && f.Base == TString && f.Patchable() && (r.UpdateProps == nil || slices.Contains(r.UpdateProps, f.Wire)) {
			return f.Wire
		}
	}
	return ""
}

// Camel is the resource name in camel case (the key inside a TMF event).
func (r *Resource) Camel() string {
	if r.Name == "" {
		return ""
	}
	return strings.ToLower(r.Name[:1]) + r.Name[1:]
}

// EventType returns the TMF eventType for an event kind ("" if the spec does
// not declare it): the listener name with an upper-case first letter, e.g.
// PartyRevSharingAlgorithmCreateEvent.
func (r *Resource) EventType(kind string) string {
	n := r.Events[kind]
	if n == "" {
		return ""
	}
	return strings.ToUpper(n[:1]) + n[1:]
}

// SortedEventKinds lists the declared event kinds in a fixed order.
func (r *Resource) SortedEventKinds() []string {
	var out []string
	for _, k := range []string{"Create", "AttributeValueChange", "StateChange", "Delete"} {
		if r.Events[k] != "" {
			out = append(out, k)
		}
	}
	return out
}

// Permission is the RBAC permission of an action on this resource.
func (r *Resource) Permission(component, action string) string {
	return component + ":" + r.Segment + ":" + action
}

// FilterFields are the root fields usable in filters and sort: wire scalars
// (not JSON) plus the creation and update timestamps.
func (m *Model) FilterFields() []*Field {
	var out []*Field
	for _, f := range m.Fields {
		if f.Base == TJSON {
			continue
		}
		if f.OnWire() || f.Role == RoleCreated || f.Role == RoleUpdated {
			out = append(out, f)
		}
	}
	return out
}

// FilterKey is the name a field is filtered by: its wire name, or createdDate /
// lastUpdate for the timestamps.
func (f *Field) FilterKey() string {
	switch {
	case f.OnWire():
		return f.Wire
	case f.Role == RoleCreated:
		return "createdDate"
	case f.Role == RoleUpdated:
		return "lastUpdate"
	}
	return f.Column
}

// FilterType is the filter.Type constant name of a field.
func (f *Field) FilterType() string {
	switch f.Base {
	case TInt, TFloat, TDecimal:
		if f.Base == TInt {
			return "filter.Integer"
		}
		return "filter.Number"
	case TBool:
		return "filter.Boolean"
	case TTime:
		return "filter.Date"
	default:
		return "filter.String"
	}
}

// WireField returns the field with a wire name, or nil.
func (m *Model) WireField(wire string) *Field {
	for _, f := range m.Fields {
		if f.Wire == wire {
			return f
		}
	}
	return nil
}

// ModelsReversed lists the models in reverse class order (for DROP TABLE).
func (c *Component) ModelsReversed() []*Model {
	out := make([]*Model, len(c.Models))
	for i, m := range c.Models {
		out[len(c.Models)-1-i] = m
	}
	return out
}

// RequiresResourceRefs reports whether a create payload must reference other
// resources (so a sample payload alone cannot be created).
func (r *Resource) RequiresResourceRefs() bool {
	for _, rf := range r.Root.Refs {
		if rf.Resource && rf.Required {
			return true
		}
	}
	return false
}
