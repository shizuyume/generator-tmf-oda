package gen

import (
	"bytes"
	"encoding/json"
	"slices"

	"tmfoda/internal/when"
)

// when takes over a condition: its shape is that of flows (package when), and its fields have to be
// there.
func (w *behaving) when(where string, raw json.RawMessage, s scoped) map[string]any {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var c map[string]any
	if err := dec.Decode(&c); err != nil {
		w.wrong(where, "%v", err)
		return nil
	}
	w.condition(where, c, s)
	return c
}

func (w *behaving) condition(where string, c map[string]any, s scoped) {
	for _, group := range []string{"all", "any"} {
		if parts, ok := c[group].([]any); ok {
			for _, part := range parts {
				inner, ok := part.(map[string]any)
				if !ok {
					w.wrong(where, "%s has conditions in it", group)
					continue
				}
				w.condition(where, inner, s)
			}
			return
		}
	}
	for _, each := range []string{"some", "every", "none"} {
		if path, ok := c[each].(string); ok {
			w.rowsOf(where, each, path, c, s)
			return
		}
	}
	field, _ := c["field"].(string)
	if field == "" {
		w.wrong(where, "a condition is {field, <comparison>}, or all, any, some, every, none")
		return
	}
	if i := slices.IndexFunc(when.Operators, func(op string) bool { _, ok := c[op]; return ok }); i < 0 {
		w.wrong(where, "%s is not compared with anything", field)
	}
	w.path(where, field, s)
}

func (w *behaving) rowsOf(where, each, path string, c map[string]any, s scoped) {
	spot := w.spot(where, s.res, path)
	if spot == nil {
		return
	}
	inner, ok := c["where"].(map[string]any)
	if spot.Kind() != KindList || !ok {
		w.wrong(where, "%s is for the rows of a list, with where", each)
		return
	}
	s.item = spot.Model()
	w.condition(where, inner, s)
}
