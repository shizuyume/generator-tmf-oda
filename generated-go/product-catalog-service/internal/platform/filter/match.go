package filter

import (
	"encoding/json"
	"strconv"
	"strings"
)

// Match evaluates a parsed filter against a decoded JSON object (map[string]any from
// encoding/json), with the semantics of the SQL translation but without a schema:
//   - a path walks nested objects; an array met on the way (or at the end) matches when any
//     element does — `@.relatedParty.id=='p1'` holds if some relatedParty has id p1;
//   - a *Scope with an Array needs ONE element of doc[Array] to satisfy every condition;
//   - an absent attribute and JSON null are both "null": `== null` holds, `!= 'x'` holds,
//     every other comparison fails;
//   - the filter value is compared as the type of the document's value: a number against a
//     numeric string, "true"/"false" against a boolean, two RFC 3339 / YYYY-MM-DD strings as
//     instants, other strings by bytes; contains applies to strings only.
//
// A nil node matches everything.
func Match(n Node, doc map[string]any) bool {
	switch n := n.(type) {
	case nil:
		return true
	case *Scope:
		if n.Array == "" {
			return Match(n.Expr, doc)
		}
		for _, el := range expand(doc[n.Array]) {
			if m, ok := el.(map[string]any); ok && Match(n.Expr, m) {
				return true
			}
		}
		return false
	case *And:
		for _, it := range n.Items {
			if !Match(it, doc) {
				return false
			}
		}
		return true
	case *Or:
		for _, it := range n.Items {
			if Match(it, doc) {
				return true
			}
		}
		return false
	case *Not:
		return !Match(n.Item, doc)
	case *Cond:
		return matchCond(n, leaves(doc, n.Path))
	}
	return false
}

func expand(v any) []any {
	switch x := v.(type) {
	case nil:
		return nil
	case []any:
		return x
	case []map[string]any:
		out := make([]any, len(x))
		for i, m := range x {
			out[i] = m
		}
		return out
	}
	return []any{v}
}

// leaves collects the non-null values reached by path, arrays expanded at every step.
func leaves(doc map[string]any, path []string) []any {
	cur := []any{doc}
	for _, seg := range path {
		var next []any
		for _, v := range cur {
			if m, ok := v.(map[string]any); ok {
				next = append(next, expand(m[seg])...)
			}
		}
		cur = next
	}
	out := cur[:0]
	for _, v := range cur {
		if v != nil {
			out = append(out, v)
		}
	}
	return out
}

func matchCond(c *Cond, vals []any) bool {
	if c.Value == nil {
		if c.Op == OpEq {
			return len(vals) == 0
		}
		return len(vals) > 0
	}
	if c.Op == OpNe && len(vals) == 0 {
		return true
	}
	for _, v := range vals {
		if matchOne(c, v) {
			return true
		}
	}
	return false
}

func matchOne(c *Cond, v any) bool {
	if c.Op == OpContains {
		s, ok := v.(string)
		want, _ := c.Value.(string)
		if !ok {
			return false
		}
		if c.IgnoreCase {
			return strings.Contains(strings.ToLower(s), strings.ToLower(want))
		}
		return strings.Contains(s, want)
	}
	if _, isBool := v.(bool); isBool && c.Op != OpEq && c.Op != OpNe {
		return false
	}
	cmp, ok := compare(v, c.Value)
	if !ok {
		// incomparable (e.g. a boolean against a number): only != holds
		return c.Op == OpNe
	}
	switch c.Op {
	case OpEq:
		return cmp == 0
	case OpNe:
		return cmp != 0
	case OpLt:
		return cmp < 0
	case OpLte:
		return cmp <= 0
	case OpGt:
		return cmp > 0
	case OpGte:
		return cmp >= 0
	}
	return false
}

func docNumber(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		return x, true
	case float32:
		return float64(x), true
	case int:
		return float64(x), true
	case int32:
		return float64(x), true
	case int64:
		return float64(x), true
	case json.Number:
		f, err := x.Float64()
		return f, err == nil
	}
	return 0, false
}

func filterNumber(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		return x, true
	case string:
		if isNumber(x) {
			f, err := strconv.ParseFloat(x, 64)
			return f, err == nil
		}
	}
	return 0, false
}

func cmpFloat(a, b float64) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

// compare orders a document value against a filter value (string, float64 or bool), in the
// document value's type; ok is false when they cannot be compared. Booleans are equal or not
// (ordering is refused for them by the SQL side, here it is a mismatch).
func compare(doc, want any) (int, bool) {
	if d, ok := docNumber(doc); ok {
		w, ok := filterNumber(want)
		if !ok {
			return 0, false
		}
		return cmpFloat(d, w), true
	}
	switch d := doc.(type) {
	case bool:
		var w bool
		switch x := want.(type) {
		case bool:
			w = x
		case string:
			if x != "true" && x != "false" {
				return 0, false
			}
			w = x == "true"
		default:
			return 0, false
		}
		if d == w {
			return 0, true
		}
		return 1, true
	case string:
		var w string
		switch x := want.(type) {
		case string:
			w = x
		case float64:
			if f, ok := filterNumber(d); ok {
				return cmpFloat(f, x), true
			}
			w = numberText(x)
		case bool:
			w = strconv.FormatBool(x)
		}
		if dt, ok := parseDate(d); ok {
			if wt, ok := parseDate(w); ok {
				return dt.Compare(wt), true
			}
		}
		return strings.Compare(d, w), true
	}
	return 0, false
}
