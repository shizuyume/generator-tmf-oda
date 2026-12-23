package ir

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
)

// Parse decodes and validates a bridge document. Unknown JSON keys are ignored on
// purpose: the IR may grow additive fields without breaking this reader.
func Parse(data []byte) (*Document, error) {
	var doc Document
	dec := json.NewDecoder(bytes.NewReader(data))
	if err := dec.Decode(&doc); err != nil {
		return nil, fmt.Errorf("decode bridge output: %w", err)
	}
	if err := doc.Validate(); err != nil {
		return nil, err
	}
	return &doc, nil
}

// Load reads and parses a bridge document from a file.
func Load(path string) (*Document, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return Parse(data)
}

// Validate checks the invariants the emitters rely on. It reports every problem
// at once so a broken IR is fixed in one pass.
func (d *Document) Validate() error {
	var errs []string
	add := func(format string, a ...any) { errs = append(errs, fmt.Sprintf(format, a...)) }

	if d.BridgeVersion != SupportedBridgeVersion {
		add("bridgeVersion %d is not supported (want %d)", d.BridgeVersion, SupportedBridgeVersion)
	}
	m := d.IR.Meta
	if m.TMFNumber == "" {
		add("ir.meta.tmfNumber is empty")
	}
	if m.BasePath == "" {
		add("ir.meta.basePath is empty")
	}
	if m.DatabaseType != "postgres" {
		add("ir.meta.databaseType is %q; the Go generator targets postgres only", m.DatabaseType)
	}
	if len(d.IR.Resources) == 0 {
		add("ir has no resources")
	}
	if len(d.Plans) != len(d.IR.Resources) {
		add("%d plans for %d resources", len(d.Plans), len(d.IR.Resources))
	}

	resources := map[string]bool{}
	for _, r := range d.IR.Resources {
		if r.Name == "" || r.PathSegment == "" {
			add("resource %q has no name or path segment", r.Name)
		}
		if resources[r.Name] {
			add("resource %q appears twice", r.Name)
		}
		resources[r.Name] = true
		for op := range r.Operations {
			if !slices.Contains(OperationKeys, op) {
				add("resource %s: unknown operation %q", r.Name, op)
			}
		}
	}

	for _, p := range d.Plans {
		if !resources[p.Resource] {
			add("plan for unknown resource %q", p.Resource)
		}
		roots := 0
		for _, e := range p.Entities {
			if e.Kind == KindRoot {
				roots++
			}
			if _, ok := d.Names[e.Key]; !ok {
				add("entity %s has no resolved name", e.Key)
			}
			hasPK := false
			for _, c := range e.Columns {
				if c.Primary {
					hasPK = true
				}
			}
			if !hasPK {
				add("entity %s has no primary key column", e.Key)
			}
			for _, rel := range e.Relations {
				if _, ok := d.Names[rel.TargetKey]; !ok && rel.Kind != RelManyToOneTarget {
					add("entity %s: relation %s targets unknown entity %s", e.Key, rel.Property, rel.TargetKey)
				}
			}
		}
		if roots != 1 {
			add("plan %s has %d root entities (want 1)", p.Resource, roots)
		}
	}

	if len(errs) > 0 {
		return errors.New("invalid bridge document:\n  - " + strings.Join(errs, "\n  - "))
	}
	return nil
}

// Root returns the root entity of a plan.
func (p Plan) Root() Entity {
	for _, e := range p.Entities {
		if e.Kind == KindRoot {
			return e
		}
	}
	return Entity{}
}

// Resource returns the IR resource with the given name.
func (d *Document) Resource(name string) (Resource, bool) {
	for _, r := range d.IR.Resources {
		if r.Name == name {
			return r, true
		}
	}
	return Resource{}, false
}

// Tables returns every distinct table name in the document, sorted. Merged shapes
// share one table, so the count can be lower than the number of entities.
func (d *Document) Tables() []string {
	seen := map[string]bool{}
	for _, n := range d.Names {
		seen[n.TableName] = true
	}
	out := make([]string, 0, len(seen))
	for t := range seen {
		out = append(out, t)
	}
	slices.Sort(out)
	return out
}
