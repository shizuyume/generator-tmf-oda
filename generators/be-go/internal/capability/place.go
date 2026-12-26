package capability

import (
	"encoding/json"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// A place is where a value is in JSON: a.b, list[0], list[key=value] (the first row that has it)
// and list[] (every row). Package when reads the same places; this file writes at them.
type step struct {
	key      string
	index    int // list[0]; -1 = none
	name, is string
	every    bool
}

// Step is one part of a place, for whoever looks up what is there.
type Step struct {
	Key  string
	Rows string // what the brackets say about a list: "" = there are none; else every, or one
}

// What Step.Rows says.
const (
	EveryRow = "every" // list[]
	OneRow   = "one"   // list[0], list[key=value]
)

// Steps are the parts of a place; By is the attribute of the rows that chooses one.
func Steps(place string) (out []Step, by map[int]string, err error) {
	steps, err := parsePlace(place)
	by = map[int]string{}
	for i, s := range steps {
		x := Step{Key: s.key}
		switch {
		case s.every:
			x.Rows = EveryRow
		case s.index >= 0 || s.name != "":
			x.Rows = OneRow
			if s.name != "" {
				by[i] = s.name
			}
		}
		out = append(out, x)
	}
	return out, by, err
}

var segment = regexp.MustCompile(`^([@A-Za-z_][@A-Za-z0-9_-]*)(?:\[(?:([0-9]*)|([^\]=]+)=([^\]]+))\])?(?:\.|$)`)

func parsePlace(text string) ([]step, error) {
	var out []step
	for rest := text; rest != "" || len(out) == 0; {
		m := segment.FindStringSubmatch(rest)
		if m == nil || (len(m[0]) == len(rest) && strings.HasSuffix(rest, ".")) {
			return nil, fmt.Errorf("%q is no place", text)
		}
		s := step{key: m[1], index: -1, name: m[3], is: m[4], every: strings.Contains(m[0], "[]")}
		if m[2] != "" {
			n, err := strconv.Atoi(m[2])
			if err != nil {
				return nil, fmt.Errorf("%q is no place", text)
			}
			s.index = n
		}
		out = append(out, s)
		rest = rest[len(m[0]):]
	}
	return out, nil
}

// Put writes a value at a place. What is on the way and not there yet is made, but no rows of
// list[]: those are written where they are. nil takes away what is there.
func Put(doc map[string]any, place string, value any) error {
	return put(doc, place, true, func(int) any { return value })
}

// PutThere is Put that makes nothing on the way. value is asked for each row, counted from 1.
func PutThere(doc map[string]any, place string, value func(row int) any) error {
	return put(doc, place, false, value)
}

func put(doc map[string]any, place string, make bool, value func(row int) any) error {
	steps, err := parsePlace(place)
	if err != nil {
		return err
	}
	w := writer{make: make, value: value}
	w.object(doc, steps, 1)
	return nil
}

type writer struct {
	make  bool
	value func(row int) any
}

// object writes in an object, for the row it belongs to.
func (w writer) object(o map[string]any, steps []step, row int) {
	s, rest := steps[0], steps[1:]
	switch {
	case s.every || s.index >= 0 || s.name != "":
		w.list(o, s, rest, row)
	case len(rest) == 0:
		w.leaf(o, s.key, row)
	default:
		inner, ok := o[s.key].(map[string]any)
		if !ok {
			if !w.make || w.value(row) == nil {
				return
			}
			inner = map[string]any{}
			o[s.key] = inner
		}
		w.object(inner, rest, row)
	}
}

func (w writer) leaf(o map[string]any, key string, row int) {
	if v := w.value(row); v != nil {
		o[key] = v
	} else {
		delete(o, key)
	}
}

// list writes in the rows of a list that a step means.
func (w writer) list(o map[string]any, s step, rest []step, row int) {
	rows, _ := o[s.key].([]any)
	if s.every {
		for i := range rows {
			w.row(rows, i, rest, i+1)
		}
		return
	}
	at := s.find(rows)
	if at < 0 || at >= len(rows) {
		if !w.make || w.value(row) == nil {
			return
		}
		made := map[string]any{}
		if s.name != "" {
			made[s.name] = s.is
		}
		rows, at = append(rows, made), len(rows)
		o[s.key] = rows
	}
	w.row(rows, at, rest, at+1)
}

// find is the index of the row a step means; -1 = there is none.
func (s step) find(rows []any) int {
	if s.name == "" {
		return s.index
	}
	for i, r := range rows {
		if m, ok := r.(map[string]any); ok && m[s.name] != nil && fmt.Sprint(m[s.name]) == s.is {
			return i
		}
	}
	return -1
}

func (w writer) row(rows []any, i int, rest []step, n int) {
	inner, ok := rows[i].(map[string]any)
	if len(rest) > 0 {
		if ok {
			w.object(inner, rest, n)
		}
		return
	}
	v := w.value(n)
	given, both := v.(map[string]any)
	if !ok || !both {
		rows[i] = v
		return
	}
	for k, x := range given { // a row that is made keeps what it was found by
		inner[k] = x
	}
}

// Places are the places a place with list[] stands for in doc, one for each row, with every row named
// by its number: item[].state is item[0].state, item[1].state, … Others stand for themselves.
func Places(doc map[string]any, place string) ([]string, error) {
	steps, err := parsePlace(place)
	if err != nil {
		return nil, err
	}
	return places(doc, steps, ""), nil
}

func places(at any, steps []step, before string) []string {
	if len(steps) == 0 {
		return []string{before}
	}
	s, rest := steps[0], steps[1:]
	if before != "" {
		before += "."
	}
	before += s.key
	o, _ := at.(map[string]any)
	next := o[s.key]
	rows, _ := next.([]any)
	switch {
	case s.every:
		var out []string
		for i, row := range rows {
			out = append(out, places(row, rest, fmt.Sprintf("%s[%d]", before, i))...)
		}
		return out
	case s.index >= 0 || s.name != "":
		i := s.find(rows)
		if i < 0 { // there will be one, and it is found the same way then
			return places(nil, rest, fmt.Sprintf("%s[%s=%s]", before, s.name, s.is))
		}
		var row any
		if i < len(rows) {
			row = rows[i]
		}
		return places(row, rest, fmt.Sprintf("%s[%d]", before, i))
	}
	return places(next, rest, before)
}

// Filters are conditions as filter= takes them (TMF630), one for each scope: place → the value there.
func Filters(where map[string]any) ([]string, error) {
	var own, out []string
	for _, place := range slices.Sorted(maps.Keys(where)) {
		steps, err := parsePlace(place)
		if err != nil {
			return nil, err
		}
		list, test, ok := condition(steps, where[place])
		switch {
		case !ok:
			return nil, fmt.Errorf("%q cannot be looked for", place)
		case list == "":
			own = append(own, test)
		default:
			out = append(out, list+"[?("+test+")]")
		}
	}
	if len(own) > 0 {
		out = slices.Insert(out, 0, "$[?("+strings.Join(own, " && ")+")]")
	}
	return out, nil
}

// CanFilter reports whether what is at a place can be looked for: not in the first row of a list
// (list[0]), nor in a list in a list.
func CanFilter(place string) bool {
	steps, err := parsePlace(place)
	if err != nil {
		return false
	}
	_, _, ok := condition(steps, "")
	return ok
}

// condition is the test for the value at a place, and the list whose rows it is about: "" = the
// record itself. false: it cannot be looked for.
func condition(steps []step, value any) (list, test string, ok bool) {
	var names []string
	fixed := ""
	for _, s := range steps {
		names = append(names, s.key)
		if s.index >= 0 || (list != "" && (s.every || s.name != "")) {
			return "", "", false
		}
		if s.every || s.name != "" {
			list, names = strings.Join(names, "."), nil
			if s.name != "" {
				fixed = "@." + s.name + "==" + literal(s.is) + " && "
			}
		}
	}
	return list, fixed + "@." + strings.Join(names, ".") + "==" + word(value), len(names) > 0
}

// word is a value as a condition has it: a text in quotes, a number or true as it is.
func word(v any) string {
	switch x := v.(type) {
	case bool, json.Number:
		return fmt.Sprint(x)
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	}
	return literal(fmt.Sprint(v))
}

func literal(s string) string {
	return "'" + strings.NewReplacer(`\`, `\\`, `'`, `\'`).Replace(s) + "'"
}
