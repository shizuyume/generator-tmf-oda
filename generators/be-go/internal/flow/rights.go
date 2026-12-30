package flow

import (
	_ "embed"
	"encoding/json"

	"tmfoda/internal/rights"
)

// access is generators/shared/flow/access.json: what people can be allowed to do with the orchestrator. A test keeps
// the two alike, and both like what its routes ask for (platform/flow/api.go).
//
//go:embed access.json
var access []byte

// rightsOf reads it for the matrix of the application.
func rightsOf(id, language string) (collections []rights.Collection, actions []rights.Action) {
	var said struct {
		Resources []struct {
			Name    string
			Title   map[string]string
			Rights  []string
			Actions []struct {
				Name  string
				Title map[string]string
			}
		}
	}
	if err := json.Unmarshal(access, &said); err != nil {
		panic(err) // embedded at build time
	}
	in := func(t map[string]string) string {
		if s := t[language]; s != "" {
			return s
		}
		return t["en"]
	}
	for _, r := range said.Resources {
		c := rights.Collection{Name: r.Name, Resource: r.Name, Title: in(r.Title), Actions: r.Rights}
		for _, a := range r.Actions {
			c.Actions = append(c.Actions, a.Name)
			actions = append(actions, rights.Action{Name: id + "." + r.Name + "." + a.Name, Resource: r.Name, Title: in(a.Title), Permission: id + ":" + r.Name + ":" + a.Name})
		}
		collections = append(collections, c)
	}
	return collections, actions
}
