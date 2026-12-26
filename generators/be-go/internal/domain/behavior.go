package domain

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"os"
	"strings"

	"tmfoda/internal/ir"
)

//go:embed behavior.schema.json
var behaviorSchemaJSON []byte

// LoadBehavior reads what a behavior file says about the API in doc.
func LoadBehavior(path string, doc *ir.Document) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	b, err := ParseBehavior(data)
	if err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	if err := belongs(b, doc); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	doc.Behavior = b
	return nil
}

// ParseBehavior validates YAML against the embedded schema. Whether the names in it mean
// something in the spec is looked up by internal/gen.
func ParseBehavior(data []byte) (*ir.Behavior, error) {
	js, err := validated(data, "behavior.schema.json", behaviorSchemaJSON)
	if err != nil {
		return nil, fmt.Errorf("invalid behavior: %w", err)
	}
	var b ir.Behavior
	if err := json.Unmarshal(js, &b); err != nil {
		return nil, err
	}
	return &b, nil
}

// belongs refuses a behavior that is about another API, or about resources that are not there.
func belongs(b *ir.Behavior, doc *ir.Document) error {
	m := doc.IR.Meta
	number, version, _ := strings.Cut(b.Spec, "/")
	if number != "tmf"+strings.ToLower(m.TMFNumber) || !sameVersion(version, m.SpecVersion) {
		return fmt.Errorf("it is about %s, and the API is tmf%s/%s", b.Spec, strings.ToLower(m.TMFNumber), m.SpecVersion)
	}
	seen := map[string]bool{}
	for _, r := range b.Resources {
		if _, ok := doc.Resource(r.Name); !ok {
			return fmt.Errorf("there is no resource %s; is it among the resources that were chosen?", r.Name)
		}
		if seen[r.Name] {
			return fmt.Errorf("resource %s appears twice", r.Name)
		}
		seen[r.Name] = true
		actions := map[string]bool{}
		for _, a := range r.Actions {
			if actions[a.Name] {
				return fmt.Errorf("%s: action %s appears twice", r.Name, a.Name)
			}
			actions[a.Name] = true
		}
	}
	return nil
}

// sameVersion compares 5.0.0 with 5.0 and 5.0.0.
func sameVersion(a, b string) bool {
	trim := func(v string) string {
		for strings.HasSuffix(v, ".0") {
			v = strings.TrimSuffix(v, ".0")
		}
		return v
	}
	return trim(strings.TrimPrefix(a, "v")) == trim(strings.TrimPrefix(b, "v"))
}
