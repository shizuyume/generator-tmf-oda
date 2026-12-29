package rules

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"maps"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"
)

// The schema is the contract itself (generators/shared/flow/flow.schema.json), so what the service
// accepts is what the canvas and the generator accept.
//
//go:embed flow.schema.json
var schemaJSON []byte

var schema = sync.OnceValue(func() map[string]any {
	var out map[string]any
	if err := decode(schemaJSON, &out); err != nil {
		panic(err) // embedded at build time
	}
	return out
})

// shape checks a value against the part of JSON Schema that flow.schema.json is written in. It gives the
// places that do not fit.
func shape(v any, s any, at string) []string {
	rule, ok := s.(map[string]any)
	if !ok {
		if s == false {
			return []string{at}
		}
		return nil
	}
	if ref, ok := rule["$ref"].(string); ok {
		if bad := shape(v, definition(ref), at); len(bad) > 0 {
			return bad
		}
	}
	if !typed(v, rule["type"]) || !fits(v, rule) {
		return []string{at}
	}
	var bad []string
	switch x := v.(type) {
	case map[string]any:
		bad = members(x, rule, at)
	case []any:
		bad = items(x, rule, at)
	}
	return append(bad, combined(v, rule, at)...)
}

func definition(ref string) any {
	defs, _ := schema()["$defs"].(map[string]any)
	return defs[strings.TrimPrefix(ref, "#/$defs/")]
}

func typed(v, want any) bool {
	switch w := want.(type) {
	case string:
		return isType(v, w)
	case []any:
		return slices.ContainsFunc(w, func(t any) bool { return typed(v, t) })
	}
	return true
}

func isType(v any, name string) bool {
	switch x := v.(type) {
	case map[string]any:
		return name == "object"
	case []any:
		return name == "array"
	case string:
		return name == "string"
	case bool:
		return name == "boolean"
	case json.Number:
		f, err := x.Float64()
		return err == nil && (name == "number" || name == "integer" && f == float64(int64(f)))
	}
	return false
}

// fits checks what a rule says about the value itself.
func fits(v any, rule map[string]any) bool {
	if want, ok := rule["const"]; ok && !reflect.DeepEqual(v, want) {
		return false
	}
	if list, ok := rule["enum"].([]any); ok && !slices.ContainsFunc(list, func(x any) bool { return reflect.DeepEqual(v, x) }) {
		return false
	}
	switch x := v.(type) {
	case string:
		pattern, ok := rule["pattern"].(string)
		return within(utf8.RuneCountInString(x), rule, "minLength", "maxLength") && (!ok || compiled(pattern).MatchString(x))
	case []any:
		return within(len(x), rule, "minItems", "maxItems") && (rule["uniqueItems"] != true || unique(x))
	case map[string]any:
		return within(len(x), rule, "minProperties", "maxProperties")
	case json.Number:
		f, _ := x.Float64()
		return bound(rule["minimum"], func(b float64) bool { return f >= b }) && bound(rule["maximum"], func(b float64) bool { return f <= b })
	}
	return true
}

func within(n int, rule map[string]any, least, most string) bool {
	return bound(rule[least], func(b float64) bool { return float64(n) >= b }) && bound(rule[most], func(b float64) bool { return float64(n) <= b })
}

func bound(limit any, ok func(float64) bool) bool {
	n, is := limit.(json.Number)
	if !is {
		return true
	}
	f, _ := n.Float64()
	return ok(f)
}

func unique(list []any) bool {
	for i, x := range list {
		if slices.ContainsFunc(list[:i], func(y any) bool { return reflect.DeepEqual(x, y) }) {
			return false
		}
	}
	return true
}

var patterns sync.Map // text → *regexp.Regexp

func compiled(text string) *regexp.Regexp {
	if re, ok := patterns.Load(text); ok {
		return re.(*regexp.Regexp)
	}
	re := regexp.MustCompile(text)
	patterns.Store(text, re)
	return re
}

func members(x, rule map[string]any, at string) []string {
	var bad []string
	required, _ := rule["required"].([]any)
	for _, key := range required {
		if name, _ := key.(string); x[name] == nil {
			if _, there := x[name]; !there {
				bad = append(bad, under(at, name))
			}
		}
	}
	properties, _ := rule["properties"].(map[string]any)
	other, limited := rule["additionalProperties"]
	names, named := rule["propertyNames"]
	for _, key := range slices.Sorted(maps.Keys(x)) {
		if named && len(shape(key, names, "")) > 0 {
			bad = append(bad, under(at, key))
			continue
		}
		if s, ok := properties[key]; ok {
			bad = append(bad, shape(x[key], s, under(at, key))...)
		} else if limited {
			bad = append(bad, shape(x[key], other, under(at, key))...)
		}
	}
	return bad
}

func items(list []any, rule map[string]any, at string) []string {
	s, ok := rule["items"]
	if !ok {
		return nil
	}
	var bad []string
	for i, x := range list {
		bad = append(bad, shape(x, s, under(at, strconv.Itoa(i)))...)
	}
	return bad
}

// combined checks what a rule says with other rules.
func combined(v any, rule map[string]any, at string) []string {
	var bad []string
	all, _ := rule["allOf"].([]any)
	for _, s := range all {
		bad = append(bad, shape(v, s, at)...)
	}
	if s, ok := rule["not"]; ok && len(shape(v, s, at)) == 0 {
		bad = append(bad, at)
	}
	if s, ok := rule["if"]; ok {
		branch := "else"
		if len(shape(v, s, at)) == 0 {
			branch = "then"
		}
		if then, ok := rule[branch]; ok {
			bad = append(bad, shape(v, then, at)...)
		}
	}
	for _, key := range []string{"anyOf", "oneOf"} {
		if choices, ok := rule[key].([]any); ok {
			bad = append(bad, chosen(v, choices, key == "oneOf", at)...)
		}
	}
	return bad
}

// chosen wants one of several rules to fit, or exactly one. When none does, it names the places in the
// one that was probably meant: the one with the fewest, and of those the one that got furthest.
func chosen(v any, choices []any, one bool, at string) []string {
	fitting := 0
	var best []string
	for _, s := range choices {
		bad := shape(v, s, at)
		if len(bad) == 0 {
			fitting++
		} else if best == nil || len(bad) < len(best) || len(bad) == len(best) && len(bad[0]) > len(best[0]) {
			best = bad
		}
	}
	if fitting == 0 {
		return best
	}
	if one && fitting > 1 {
		return []string{at}
	}
	return nil
}

func under(at, key string) string {
	if at == "" {
		return key
	}
	return at + "." + key
}

// shapeProblems turns places into problems, those inside of a step with its id.
func shapeProblems(doc any, places []string) []Problem {
	root, _ := doc.(map[string]any)
	steps, _ := root["steps"].([]any)
	seen := map[string]bool{}
	var out []Problem
	for _, place := range places {
		if seen[place] {
			continue
		}
		seen[place] = true
		p := Problem{Field: place, Code: "shape", Level: LevelError}
		if rest, ok := strings.CutPrefix(place, "steps."); ok {
			index, field, _ := strings.Cut(rest, ".")
			if i, err := strconv.Atoi(index); err == nil && i < len(steps) {
				step, _ := steps[i].(map[string]any)
				if id, ok := step["id"].(string); ok {
					p.Step, p.Field = id, field
				}
			}
		}
		out = append(out, p)
	}
	return out
}

func decode(data []byte, into any) error {
	d := json.NewDecoder(strings.NewReader(string(data)))
	d.UseNumber()
	if err := d.Decode(into); err != nil {
		return err
	}
	if d.More() {
		return fmt.Errorf("more than one value")
	}
	return nil
}
