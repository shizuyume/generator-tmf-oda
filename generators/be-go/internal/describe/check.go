package describe

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
	"sync"

	"github.com/santhosh-tekuri/jsonschema/v6"

	"tmfoda/internal/capability"
)

// schemaJSON is capabilities/v1 as generators/shared/capabilities has it, and the contract in
// docs/solution-engine/kontrak; a test keeps them alike.
//
//go:embed capabilities.schema.json
var schemaJSON []byte

var schema = sync.OnceValues(func() (*jsonschema.Schema, error) {
	doc, err := jsonschema.UnmarshalJSON(bytes.NewReader(schemaJSON))
	if err != nil {
		return nil, err
	}
	c := jsonschema.NewCompiler()
	if err := c.AddResource("capabilities.schema.json", doc); err != nil {
		return nil, err
	}
	return c.Compile("capabilities.schema.json")
})

// Check says what is wrong with a list of what a component can do: where it does not fit capabilities/v1,
// and names in it that lead to nothing in it. nil: nothing is.
func Check(data []byte) []string {
	s, err := schema()
	if err != nil {
		return []string{err.Error()}
	}
	inst, err := jsonschema.UnmarshalJSON(bytes.NewReader(data))
	if err == nil {
		err = s.Validate(inst)
	}
	if err != nil {
		return []string{err.Error()}
	}
	var l listed
	if err := json.Unmarshal(data, &l); err != nil {
		return []string{err.Error()}
	}
	return l.problems()
}

// listed is what of a list names something else in it.
type listed struct {
	Component string
	Resources map[string]struct {
		NameField capability.Names
		Fields    map[string]json.RawMessage
		States    *struct {
			Field string
			Moves []struct{ Action string }
		}
	}
	Events  map[string]struct{ Resource string }
	Actions map[string]struct {
		Resource string
		Emits    []string
		Undo     struct{ Action string }
		Retired  struct{ Instead string }
	}
	Queries map[string]struct {
		Resource string
		Filters  []string
	}
}

func (l *listed) problems() []string {
	var out []string
	say := func(format string, a ...any) { out = append(out, fmt.Sprintf(format, a...)) }
	ours := func(kind, name, resource string) {
		if _, ok := l.Resources[resource]; !ok {
			say("%s %s is about %s, which is not in the list", kind, name, resource)
		}
		if !strings.HasPrefix(name, l.Component+"."+resource+".") {
			say("%s %s is not called %s.%s.<name>", kind, name, l.Component, resource)
		}
	}
	for _, name := range slices.Sorted(maps.Keys(l.Resources)) {
		r := l.Resources[name]
		for _, f := range r.NameField {
			if r.Fields[f] == nil {
				say("resource %s is known by %s, which is no field of it", name, f)
			}
		}
		if r.States == nil {
			continue
		}
		if r.Fields[r.States.Field] == nil {
			say("resource %s has its status in %s, which is no field of it", name, r.States.Field)
		}
		var by []string
		for _, m := range r.States.Moves {
			if _, ok := l.Actions[m.Action]; !ok && !slices.Contains(by, m.Action) {
				by = append(by, m.Action)
				say("resource %s changes its status by %s, which is not in the list", name, m.Action)
			}
		}
	}
	for _, name := range slices.Sorted(maps.Keys(l.Events)) {
		ours("event", name, l.Events[name].Resource)
	}
	for _, name := range slices.Sorted(maps.Keys(l.Actions)) {
		a := l.Actions[name]
		ours("action", name, a.Resource)
		for _, e := range a.Emits {
			if _, ok := l.Events[e]; !ok {
				say("action %s tells %s, which is not in the list", name, e)
			}
		}
		if _, ok := l.Actions[a.Undo.Action]; a.Undo.Action != "" && !ok {
			say("action %s is taken back by %s, which is not in the list", name, a.Undo.Action)
		}
		if _, ok := l.Actions[a.Retired.Instead]; a.Retired.Instead != "" && !ok {
			say("action %s is retired for %s, which is not in the list", name, a.Retired.Instead)
		}
	}
	for _, name := range slices.Sorted(maps.Keys(l.Queries)) {
		q := l.Queries[name]
		ours("search", name, q.Resource)
		for _, f := range q.Filters {
			if r, ok := l.Resources[q.Resource]; ok && f != "id" && r.Fields[f] == nil {
				say("search %s looks by %s, which is no field of %s", name, f, q.Resource)
			}
		}
	}
	return out
}
