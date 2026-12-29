package rules

import (
	"cmp"
	"encoding/json"
	"slices"
)

// Problem is something wrong with a flow. The codes are in flow-api.md, 6.
type Problem struct {
	Step   string // empty: it is about the flow itself
	Field  string // where in the step
	Code   string
	Level  string // error, or warning: only an error keeps a flow from being published
	Params map[string]any
}

// Levels of a problem.
const (
	LevelError   = "error"
	LevelWarning = "warning"
)

// MarshalJSON writes no step and no field as null.
func (p Problem) MarshalJSON() ([]byte, error) {
	out := struct {
		Step   *string        `json:"step"`
		Field  *string        `json:"field"`
		Code   string         `json:"code"`
		Level  string         `json:"level"`
		Params map[string]any `json:"params,omitempty"`
	}{Code: p.Code, Level: p.Level, Params: p.Params}
	if p.Step != "" {
		out.Step = &p.Step
	}
	if p.Field != "" {
		out.Field = &p.Field
	}
	return json.Marshal(out)
}

// Broken says whether one of them keeps the flow from being published.
func Broken(problems []Problem) bool {
	return slices.ContainsFunc(problems, func(p Problem) bool { return p.Level == LevelError })
}

// inOrder puts problems in the order of the steps, errors first within a step.
func inOrder(d *Document, problems []Problem) []Problem {
	at := map[string]int{"": -1}
	for i, s := range d.Steps {
		if _, twice := at[s.ID]; !twice {
			at[s.ID] = i
		}
	}
	slices.SortStableFunc(problems, func(a, b Problem) int {
		return cmp.Or(cmp.Compare(at[a.Step], at[b.Step]), cmp.Compare(a.Level, b.Level))
	})
	return problems
}
