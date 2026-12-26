package when

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
)

var segment = regexp.MustCompile(`^([@A-Za-z_][@A-Za-z0-9_-]*)(?:\[(?:([0-9]*)|([^\]=]+)=([^\]]+))\])?(?:\.|$)`)

// Step is one part of a path: a key, and which row when there is a list at it.
type Step struct {
	Key string
	// Index is the row in list[0]; -1 when no row is named.
	Index int
	// Name and Value choose the first row that has it, in list[name=value].
	Name, Value string
}

// ParsePath reads a.b, list[] (every row), list[0] and list[key=value]. false: this is no path.
func ParsePath(text string) ([]Step, bool) {
	var out []Step
	for {
		m := segment.FindStringSubmatch(text)
		if m == nil {
			return nil, false
		}
		s := Step{Key: m[1], Index: -1, Name: m[3], Value: m[4]}
		if m[2] != "" {
			n, err := strconv.Atoi(m[2])
			if err != nil {
				n = int(^uint(0) >> 1) // a row no list has
			}
			s.Index = n
		}
		out = append(out, s)
		text = text[len(m[0]):]
		if text == "" {
			return out, !strings.HasSuffix(m[0], ".")
		}
	}
}

// Resolve gives every value at a path that is there, lists taken apart.
func Resolve(data any, path string) []any {
	now, _ := walk(data, path)
	return slices.DeleteFunc(spread(now), Empty)
}

// Read gives what is at a path as it is: a list stays a list. Behind a list on the way it is the
// values of all rows. nil: nothing.
func Read(data any, path string) any {
	now, many := walk(data, path)
	if many {
		return slices.DeleteFunc(spread(now), Empty)
	}
	if len(now) == 0 {
		return nil
	}
	return now[0]
}

// walk follows a path. A list on the way means each of its rows; many says that there was one.
func walk(data any, path string) (now []any, many bool) {
	steps, ok := ParsePath(path)
	if !ok {
		return nil, false
	}
	now = []any{data}
	for _, s := range steps {
		if slices.ContainsFunc(now, isList) {
			many, now = true, spread(now)
		}
		next := make([]any, len(now))
		for i, v := range now {
			m, _ := v.(map[string]any)
			next[i] = s.row(m[s.Key])
		}
		now = next
	}
	return now, many
}

// row is the row of v a step names, or v itself when it names none.
func (s Step) row(v any) any {
	if s.Index < 0 && s.Name == "" {
		return v
	}
	list, _ := v.([]any)
	if s.Index >= 0 {
		if s.Index < len(list) {
			return list[s.Index]
		}
		return nil
	}
	for _, row := range list {
		if there := Resolve(row, s.Name); len(there) > 0 && word(there[0]) == s.Value {
			return row
		}
	}
	return nil
}

func isList(v any) bool { _, ok := v.([]any); return ok }

func spread(in []any) []any {
	out := make([]any, 0, len(in))
	for _, v := range in {
		if list, ok := v.([]any); ok {
			out = append(out, list...)
		} else {
			out = append(out, v)
		}
	}
	return out
}

// Empty is nothing there: absent, null, only spaces, a list or an object without content.
func Empty(v any) bool {
	switch x := v.(type) {
	case nil:
		return true
	case string:
		return trim(x) == ""
	case []any:
		return len(x) == 0
	case map[string]any:
		return len(x) == 0
	}
	return false
}

// trim takes away what a browser calls white space, so both sides agree on what is empty.
func trim(s string) string {
	return strings.TrimFunc(s, func(r rune) bool {
		return r >= 0x2000 && r <= 0x200a || strings.ContainsRune("\t\n\v\f\r \u00a0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff", r)
	})
}
