package flow

import (
	"encoding/json"
	"maps"
	"slices"

	"tmfoda/internal/emit"
	"tmfoda/internal/write"
)

func sorted[V any](m map[string]V) []string { return slices.Sorted(maps.Keys(m)) }

// The orchestrator: builtin: orchestrator in solution.yaml. Its id is always flow, because the keys that
// components remember are kept under that name.
func init() {
	emit.RegisterBuiltin("orchestrator", emit.Builtin{
		ID: "flow", BasePath: "api/flow/v1", Parts: []string{"flow"}, Run: true, Command: true, Direct: true,
		Check: func(in emit.BuiltinInput) error {
			_, findings, err := Read(sourcesOf(in), others(in), in.Solution.Language)
			if err != nil {
				return err
			}
			return broken(findings)
		},
		Files: files,
	})
}

func sourcesOf(in emit.BuiltinInput) []Source {
	out := make([]Source, len(in.Flows))
	for i, f := range in.Flows {
		out[i] = Source{Path: f.Path, Text: f.Text, Number: f.Number}
	}
	return out
}

// others are the lists of what the other components can do; what the orchestrator itself can is no step.
func others(in emit.BuiltinInput) map[string][]byte {
	out := maps.Clone(in.Capabilities)
	delete(out, in.ID)
	return out
}

// files are the flows and the lists the orchestrator is built with. It works with those, wherever the
// components run.
func files(in emit.BuiltinInput) ([]write.File, error) {
	flows, _, err := Read(sourcesOf(in), others(in), in.Solution.Language)
	if err != nil {
		return nil, err
	}
	// there is always one, so that the folder can be embedded
	about := "The flows of the application and the lists of what its components can do, as they were generated.\n"
	out := []write.File{{Path: "internal/" + in.ID + "/given/README.txt", Content: []byte(about)}}
	for _, f := range flows {
		text, err := json.MarshalIndent(struct {
			Path     string          `json:"path"`
			Number   int             `json:"number"`
			Document json.RawMessage `json:"document"`
		}{f.Path, f.Number, f.JSON}, "", "  ")
		if err != nil {
			return nil, err
		}
		out = append(out, write.File{Path: "internal/" + in.ID + "/given/flows/" + f.Name + ".json", Content: append(text, '\n')})
	}
	lists := others(in)
	for _, id := range sorted(lists) {
		out = append(out, write.File{Path: "internal/" + in.ID + "/given/capabilities/" + id + ".json", Content: lists[id]})
	}
	return out, nil
}
