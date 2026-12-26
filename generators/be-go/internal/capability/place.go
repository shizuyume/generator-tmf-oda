package capability

import (
	"fmt"
	"regexp"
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
