package when

import (
	"maps"
	"regexp"
	"slices"
	"strings"
)

// Value is what an input says: { from }, { text }, { value }, { each, when, as }, an object of inputs,
// or plainly what is written. nil is nothing; false is that it cannot be told.
func Value(expression any, s Scope) (v any, clear bool) {
	m, ok := expression.(map[string]any)
	if !ok {
		return expression, true
	}
	if _, ok := m["from"]; ok {
		v, clear = find(m, s, false)
		if n, counted := v.(Number); counted {
			v = n.JSON()
		}
		return v, clear
	}
	if text, ok := m["text"].(string); ok {
		return sentence(text, s), true
	}
	if v, ok := m["value"]; ok {
		return v, true
	}
	if each, ok := m["each"].(string); ok {
		return rows(each, m["when"], m["as"], s)
	}
	out, unclear := Inputs(m, s)
	if unclear != "" || len(out) == 0 {
		return nil, unclear == ""
	}
	return out, true
}

// Inputs are the values of several inputs by name, without those that say nothing. unclear is the
// first one that cannot be told.
func Inputs(in map[string]any, s Scope) (out map[string]any, unclear string) {
	out = map[string]any{}
	for _, key := range slices.Sorted(maps.Keys(in)) {
		v, clear := Value(in[key], s)
		if !clear {
			return nil, key
		}
		if !Empty(v) {
			out[key] = v
		}
	}
	return out, ""
}

func rows(each string, when, as any, s Scope) (any, bool) {
	var out []any
	for _, item := range Resolve(s.Data, each) {
		inner, fits := s.With("item", item), Yes
		if when != nil {
			fits = holds(when, inner)
		}
		if fits == Unclear {
			return nil, false
		}
		if fits == No {
			continue
		}
		v, clear := Value(as, inner)
		if !clear {
			return nil, false
		}
		if !Empty(v) {
			out = append(out, v)
		}
	}
	if len(out) == 0 {
		return nil, true
	}
	return out, true
}

var slot = regexp.MustCompile(`\{([^{}]+)\}`)

// sentence fills the paths between braces in; nil when nothing is said.
func sentence(text string, s Scope) any {
	said := slot.ReplaceAllStringFunc(text, func(all string) string {
		path := all[1 : len(all)-1]
		if _, ok := ParsePath(path); !ok {
			return all
		}
		return join(Resolve(s.Data, path), ", ", say)
	})
	if Empty(said) {
		return nil
	}
	return said
}

// Slots are the paths between braces in a sentence.
func Slots(text string) []string {
	var out []string
	for _, m := range slot.FindAllStringSubmatch(text, -1) {
		if _, ok := ParsePath(m[1]); ok {
			out = append(out, m[1])
		}
	}
	return out
}

// say is a value in a sentence: a reference by its name, money and quantities with their unit.
func say(v any) string {
	m, ok := v.(map[string]any)
	if !ok {
		return word(v)
	}
	if name := m["name"]; !Empty(name) {
		return word(name)
	}
	if id := m["id"]; !Empty(id) {
		return word(id)
	}
	if n, ok := NumberOf(m); ok {
		return strings.TrimSuffix(n.String()+" "+n.Unit, " ")
	}
	return join([]any{m["startDateTime"], m["endDateTime"]}, " – ", word)
}

func join(values []any, between string, text func(any) string) string {
	var out []string
	for _, v := range values {
		if t := text(v); t != "" {
			out = append(out, t)
		}
	}
	return strings.Join(out, between)
}
