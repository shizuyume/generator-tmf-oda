// Package when has the rules of flow/v1 that need no database, clock or network: where a value is,
// whether a condition holds, and what an input says. Flows, the effects of actions and simple actions
// all decide with it, so a condition means the same everywhere.
//
// The browser has the same rules (generators/shared/flow/rules.mjs). Both are tested with
// testdata/vectors.json, and compared on random input (generators/shared/tools/flow-check.mjs --random).
//
// Data is JSON as encoding/json reads it: map[string]any, []any, string, bool, and numbers best as
// json.Number. Nobody guesses here: what cannot be told is said to be so.
package when

import (
	"encoding/json"
	"maps"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Scope is what paths are looked up in.
type Scope struct {
	// Data has the roots a path starts at: start, steps, item, event, run, now, or those of another caller.
	Data map[string]any
	// Zone is the time zone of the application; nil is UTC.
	Zone *time.Location
}

// With is the scope with one more root.
func (s Scope) With(root string, v any) Scope {
	data := maps.Clone(s.Data)
	if data == nil {
		data = map[string]any{}
	}
	data[root] = v
	return Scope{Data: data, Zone: s.Zone}
}

func (s Scope) zone() *time.Location {
	if s.Zone == nil {
		return time.UTC
	}
	return s.Zone
}

// Verdict is the answer to a condition.
type Verdict int

const (
	No Verdict = iota
	Yes
	// Unclear is a condition nobody can judge: two currencies, a number that is none, several values.
	Unclear
)

func of(b bool) Verdict {
	if b {
		return Yes
	}
	return No
}

// Operators are what a field can be compared with, in the order they are looked for.
var Operators = []string{"filled", "is", "isNot", "in", "notIn", "contains", "atLeast", "atMost", "moreThan", "lessThan", "between", "before", "after", "on"}

// Holds judges a condition. Every part is judged, so the order does not matter, and one that cannot
// be told makes all of it untold.
func Holds(c map[string]any, s Scope) Verdict {
	for _, group := range []string{"all", "any"} {
		if parts, ok := c[group].([]any); ok {
			yes, unclear := count(parts, func(x any) Verdict { return holds(x, s) })
			switch {
			case unclear:
				return Unclear
			case group == "all":
				return of(yes == len(parts))
			}
			return of(yes > 0)
		}
	}
	for _, each := range []string{"some", "every", "none"} {
		if path, ok := c[each].(string); ok {
			rows := Resolve(s.Data, path)
			yes, unclear := count(rows, func(item any) Verdict { return holds(c["where"], s.With("item", item)) })
			switch {
			case unclear:
				return Unclear
			case each == "some":
				return of(yes > 0)
			case each == "none":
				return of(yes == 0)
			}
			return of(len(rows) > 0 && yes == len(rows))
		}
	}
	return leaf(c, s)
}

func holds(c any, s Scope) Verdict {
	m, ok := c.(map[string]any)
	if !ok {
		return Unclear
	}
	return Holds(m, s)
}

func count(all []any, judge func(any) Verdict) (yes int, unclear bool) {
	for _, x := range all {
		switch judge(x) {
		case Unclear:
			return 0, true
		case Yes:
			yes++
		}
	}
	return yes, false
}

// leaf judges { field, take, <operator> }.
func leaf(c map[string]any, s Scope) Verdict {
	i := slices.IndexFunc(Operators, func(o string) bool { _, ok := c[o]; return ok })
	if i < 0 {
		return Unclear
	}
	op := Operators[i]
	field, _ := c["field"].(string)
	how, _ := c["take"].(string)
	values, ok := take(Resolve(s.Data, field), how)
	switch {
	case !ok:
		return Unclear
	case op == "filled":
		return of((len(values) > 0) == (c[op] == true))
	case len(values) == 0:
		return No
	case op == "contains":
		want, clear := right(c[op], s)
		return contains(values, want, clear)
	case len(values) > 1:
		return Unclear // which one? take, some or every says so
	case op == "in" || op == "notIn":
		list, _ := c[op].([]any)
		return of(slices.ContainsFunc(list, func(x any) bool { return same(values[0], x) == Yes }) == (op == "in"))
	case op == "between":
		sides, _ := c[op].([]any)
		return compare(op, values[0], sides, s)
	}
	return compare(op, values[0], []any{c[op]}, s)
}

func contains(values []any, want any, clear bool) Verdict {
	if !clear {
		return Unclear
	}
	if want == nil {
		return No
	}
	if text, ok := values[0].(string); ok && len(values) == 1 {
		return of(strings.Contains(text, word(want)))
	}
	return of(slices.ContainsFunc(values, func(v any) bool { return same(v, want) == Yes }))
}

func compare(op string, v any, given []any, s Scope) Verdict {
	sides, missing := make([]any, len(given)), false
	for i, g := range given {
		side, clear := right(g, s)
		if !clear {
			return Unclear
		}
		sides[i], missing = side, missing || side == nil
	}
	if missing || len(sides) == 0 {
		return No
	}
	switch op {
	case "is":
		return same(v, sides[0])
	case "isNot":
		return [...]Verdict{No: Yes, Yes: No, Unclear: Unclear}[same(v, sides[0])]
	case "before", "after", "on":
		c, ok := compareTime(v, sides[0], s.zone())
		if !ok {
			return Unclear
		}
		return of(c == map[string]int{"before": -1, "on": 0, "after": 1}[op])
	}
	return order(op, v, sides)
}

func order(op string, v any, sides []any) Verdict {
	n, ok := NumberOf(v)
	if !ok {
		return Unclear
	}
	at := make([]int, len(sides))
	for i, side := range sides {
		to, ok := NumberOf(side)
		if !ok {
			return Unclear
		}
		if at[i], ok = n.Compare(to); !ok {
			return Unclear
		}
	}
	switch op {
	case "atLeast":
		return of(at[0] >= 0)
	case "atMost":
		return of(at[0] <= 0)
	case "moreThan":
		return of(at[0] > 0)
	case "lessThan":
		return of(at[0] < 0)
	}
	return of(len(at) == 2 && at[0] >= 0 && at[1] <= 0)
}

// word is a value as text to compare with: a reference is its id.
func word(v any) string {
	switch x := v.(type) {
	case Number:
		return x.String()
	case map[string]any:
		return word(x["id"])
	case bool:
		return strconv.FormatBool(x)
	case string:
		return x
	}
	text, isNumber := numeral(v)
	if n, ok := NumberOf(v); isNumber && ok {
		return n.String()
	}
	return text
}

func isNumber(v any) bool {
	switch x := v.(type) {
	case Number:
		return true
	case map[string]any:
		_, hasID := x["id"]
		inner, _, _ := measure(x)
		return !hasID && inner != nil
	}
	_, ok := numeral(v)
	return ok
}

func same(a, b any) Verdict {
	if isNumber(a) || isNumber(b) {
		x, okx := NumberOf(a)
		y, oky := NumberOf(b)
		if okx && oky {
			c, clear := x.Compare(y)
			if !clear {
				return Unclear
			}
			return of(c == 0)
		}
	}
	return of(word(a) == word(b))
}

// take chooses one value of several. false: nobody can add these.
func take(values []any, how string) ([]any, bool) {
	switch how {
	case "first":
		return values[:min(1, len(values))], true
	case "last":
		return values[max(0, len(values)-1):], true
	case "count":
		n, _ := NumberOf(json.Number(strconv.Itoa(len(values))))
		return []any{n}, true
	case "sum", "min", "max":
		return reckon(values, how)
	}
	return values, true
}

func reckon(values []any, how string) ([]any, bool) {
	all := make([]Number, len(values))
	for i, v := range values {
		n, ok := NumberOf(v)
		if !ok {
			return nil, false
		}
		all[i] = n
	}
	if mixed(all...) {
		return nil, false
	}
	if how == "sum" {
		var sum Number
		for _, n := range all {
			sum, _ = sum.Plus(n)
		}
		return []any{sum}, true
	}
	if len(all) == 0 {
		return nil, true
	}
	best := all[0]
	for _, n := range all[1:] {
		if c, _ := n.Compare(best); c < 0 && how == "min" || c > 0 && how == "max" {
			best = n
		}
	}
	return []any{best}, true
}

// right is what a field is compared with: written down, or found in the data.
func right(side any, s Scope) (v any, clear bool) {
	m, ok := side.(map[string]any)
	if !ok {
		return side, true
	}
	if v, fixed := m["value"]; fixed {
		return v, true
	}
	return find(m, s, true)
}

// find is what { from, take, or, plus, minus } finds; nil is nothing. one: several values cannot be
// told apart, so there is no answer.
func find(side map[string]any, s Scope, one bool) (v any, clear bool) {
	from, _ := side["from"].(string)
	how, _ := side["take"].(string)
	if one || how != "" {
		values, ok := take(Resolve(s.Data, from), how)
		if !ok || len(values) > 1 {
			return nil, false
		}
		if len(values) == 1 {
			v = values[0]
		}
	} else {
		v = Read(s.Data, from)
	}
	if Empty(v) {
		return side["or"], true
	}
	for _, move := range []struct {
		key  string
		sign time.Duration
	}{{"plus", 1}, {"minus", -1}} {
		if by, ok := side[move.key].(string); ok && by != "" {
			if v, ok = shift(v, by, move.sign); !ok {
				return nil, false
			}
		}
	}
	return v, true
}
