package gen

import (
	"slices"

	"tmfoda/internal/capability"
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

// indexReferences lets people find records by what they refer to in other components: all orders
// of a customer, all stock of a product.
func (c *Component) indexReferences(places map[string][]string) {
	for _, r := range c.Resources {
		for _, place := range places[r.Camel()] {
			if s, err := r.Root.Spot(place + ".id"); err == nil {
				s.index()
			}
		}
	}
}
