package gen

import (
	"slices"

	"tmfoda/internal/capability"
	"tmfoda/internal/ir"
)

// findable checks that records can be looked for by what is at a place, and gives the table an
// index for it.
func (w *behaving) findable(where string, r *Resource, place string) {
	if !capability.CanFilter(place) {
		w.wrong(where, "%s: the first row, or a list in a list, cannot be looked for", place)
		return
	}
	if s, err := r.Root.Spot(place); err == nil {
		s.index()
	}
}

// index keeps rows quick to find by a value: that of a row or an object that belongs to a record.
// Those of the record itself are left as they are, but for the id of what it refers to.
func (s *Spot) index() {
	f, m := s.Field, s.In
	if f == nil || m == nil || m.Kind == "root" || f.Base == TJSON {
		return
	}
	key := []string{f.Column}
	if !slices.ContainsFunc(m.LookUps, func(have []string) bool { return slices.Equal(have, key) }) {
		m.LookUps = append(m.LookUps, key)
	}
}

// joins is what a component of a solution has beside what its spec says: people find records by
// what these refer to in other components (all orders of a customer, all stock of a product), and an
// example can be at any point of its life, so it may have every attribute there is.
func (c *Component) joins(refs []ir.Reference) {
	for _, r := range c.Resources {
		for _, ref := range refs {
			if ref.Resource != r.Camel() {
				continue
			}
			if s, err := r.Root.Spot(ref.Path + ".id"); err == nil {
				s.index()
			}
		}
		if r.CreateProps != nil && r.SeedProps == nil {
			r.SeedProps = r.Root.wires()
		}
	}
}

// wires are the attributes of a model that a request can have.
func (m *Model) wires() []string {
	var out []string
	for _, f := range m.WireFields() {
		out = append(out, f.Wire)
	}
	for _, x := range m.Mixed {
		out = append(out, x.Wire)
	}
	for _, rf := range m.Refs {
		out = append(out, rf.Wire)
	}
	for _, ch := range m.WireChildren() {
		out = append(out, ch.Wire)
	}
	if m.Nest != nil {
		out = append(out, m.Nest.Wire)
	}
	return out
}
