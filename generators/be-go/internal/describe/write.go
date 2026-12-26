package describe

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
)

// object is a JSON object that keeps the order its members were given in.
type object struct {
	keys   []string
	values map[string]any
}

func newObject() *object { return &object{values: map[string]any{}} }

// set adds a member, or replaces it. What says nothing is left out.
func (o *object) set(key string, value any) *object {
	switch v := value.(type) {
	case nil:
		return o
	case string:
		if v == "" {
			return o
		}
	case bool:
		if !v {
			return o
		}
	case []string:
		if v == nil {
			return o
		}
	case *object:
		if v == nil {
			return o
		}
	}
	return o.force(key, value)
}

// force adds a member whatever it says.
func (o *object) force(key string, value any) *object {
	if _, there := o.values[key]; !there {
		o.keys = append(o.keys, key)
	}
	o.values[key] = value
	return o
}

func (o *object) has(key string) bool { _, ok := o.values[key]; return ok }

// width is how long a line gets before what is on it is written below each other.
const width = 140

// text writes JSON to be read by people as well: short things on one line.
func text(v any) string { return lines(v, "", 0) + "\n" }

func lines(v any, indent string, used int) string {
	flat := oneLine(v)
	if len(flat)+len(indent)+used <= width {
		return flat
	}
	next := indent + "  "
	var parts []string
	open, end := "{", "}"
	switch x := v.(type) {
	case *object:
		for _, k := range x.keys {
			parts = append(parts, next+quote(k)+": "+lines(x.values[k], next, len(k)+4))
		}
	case []any:
		open, end = "[", "]"
		for _, e := range x {
			parts = append(parts, next+lines(e, next, 0))
		}
	case []string:
		open, end = "[", "]"
		for _, e := range x {
			parts = append(parts, next+quote(e))
		}
	default:
		return flat
	}
	return open + "\n" + strings.Join(parts, ",\n") + "\n" + indent + end
}

func oneLine(v any) string {
	var parts []string
	switch x := v.(type) {
	case *object:
		for _, k := range x.keys {
			parts = append(parts, quote(k)+": "+oneLine(x.values[k]))
		}
		if len(parts) == 0 {
			return "{}"
		}
		return "{ " + strings.Join(parts, ", ") + " }"
	case []any:
		for _, e := range x {
			parts = append(parts, oneLine(e))
		}
		return "[" + strings.Join(parts, ", ") + "]"
	case []string:
		for _, e := range x {
			parts = append(parts, quote(e))
		}
		return "[" + strings.Join(parts, ", ") + "]"
	}
	return quote(v)
}

func quote(v any) string {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if err := e.Encode(v); err != nil {
		return fmt.Sprintf("%q", fmt.Sprint(v)) // nothing here that JSON does not know
	}
	return strings.TrimSuffix(b.String(), "\n")
}

// given is a JSON value as this file writes one, with the members of its objects in order.
func given(raw json.RawMessage) any {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil
	}
	return ordered(v)
}

func ordered(v any) any {
	switch x := v.(type) {
	case map[string]any:
		out := newObject()
		for _, k := range slices.Sorted(maps.Keys(x)) {
			out.force(k, ordered(x[k]))
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = ordered(e)
		}
		return out
	}
	return v
}
