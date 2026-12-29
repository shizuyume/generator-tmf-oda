package rules

import (
	"slices"

	"tmfoda/internal/when"
)

// WrongAnswer is a question that was not answered, or not in the right way.
type WrongAnswer struct{ Name, Code string }

// Answers are what somebody said to the questions of a flow, in the form a process keeps them.
func Answers(ask []Ask, given map[string]any) (map[string]any, []WrongAnswer) {
	out, wrong := map[string]any{}, []WrongAnswer(nil)
	m := &Machine{}
	for _, a := range ask {
		v := given[a.Name]
		if when.Empty(v) {
			if a.Required {
				wrong = append(wrong, WrongAnswer{a.Name, "required"})
			}
			continue
		}
		fitting, ok := m.fitOne(v, &a.Field)
		switch {
		case !ok || !offered(&a.Field, v):
			wrong = append(wrong, WrongAnswer{a.Name, "type"})
		case !inRange(&a.Field, fitting):
			wrong = append(wrong, WrongAnswer{a.Name, "range"})
		default:
			out[a.Name] = fitting
		}
	}
	for _, name := range sortedKeys(given) {
		if !slices.ContainsFunc(ask, func(a Ask) bool { return a.Name == name }) {
			wrong = append(wrong, WrongAnswer{name, "unknown"})
		}
	}
	return out, wrong
}
