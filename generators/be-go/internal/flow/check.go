package flow

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"tmfoda/internal/flow/rules"
)

// Source is a flow somebody wrote: a file with one flow in YAML.
type Source struct {
	Path   string
	Text   []byte
	Number int // goes up whenever the text changes

	Name string
	JSON []byte
}

// Finding is a problem with the file it is in.
type Finding struct {
	Path string
	rules.Problem
}

// String is the finding in one line, for a terminal.
func (f Finding) String() string {
	at := f.Path
	if f.Step != "" {
		at += ": " + f.Step
	}
	if f.Field != "" {
		at += ": " + f.Field
	}
	line := fmt.Sprintf("%s: %s: %s", f.Level, at, f.Code)
	if len(f.Params) > 0 {
		if text, err := json.Marshal(f.Params); err == nil {
			line += " " + string(text)
		}
	}
	return line
}

// Read turns the files into JSON and checks them, together with what the components can do. The flows are
// complete only when none of the findings is an error.
func Read(sources []Source, capabilities map[string][]byte, language string) ([]Source, []Finding, error) {
	var lists [][]byte
	for _, id := range sorted(capabilities) {
		lists = append(lists, capabilities[id])
	}
	cat, err := rules.NewCatalog(lists...)
	if err != nil {
		return nil, nil, err
	}
	out := slices.Clone(sources)
	docs, findings := make([]*rules.Document, len(out)), []Finding(nil)
	cat.Flows = map[string]rules.FlowInfo{}
	for i := range out {
		s := &out[i]
		texts, err := FromYAML(s.Text)
		if err != nil {
			return nil, nil, fmt.Errorf("%s: %w", s.Path, err)
		}
		if len(texts) != 1 {
			return nil, nil, fmt.Errorf("%s: a file has one flow, this one has %d", s.Path, len(texts))
		}
		s.JSON = texts[0]
		d, problems := rules.Parse(s.JSON)
		for _, p := range problems {
			findings = append(findings, Finding{s.Path, p})
		}
		if d == nil {
			continue
		}
		if other := slices.IndexFunc(out[:i], func(x Source) bool { return x.Name == d.Name }); other >= 0 {
			return nil, nil, fmt.Errorf("%s and %s have the same name %q", out[other].Path, s.Path, d.Name)
		}
		s.Name, docs[i] = d.Name, d
		if d.Start.Manual != nil {
			cat.Flows[d.Name] = rules.FlowInfo{Title: d.Called(), Ask: d.Start.Manual.Ask}
		}
	}
	for i, d := range docs {
		if d == nil {
			continue
		}
		for _, p := range rules.Check(d, cat, language) {
			findings = append(findings, Finding{out[i].Path, p})
		}
	}
	return out, findings, nil
}

// broken gives the errors among the findings as one; nil when there are none.
func broken(findings []Finding) error {
	var lines []string
	for _, f := range findings {
		if f.Level == rules.LevelError {
			lines = append(lines, f.String())
		}
	}
	if len(lines) == 0 {
		return nil
	}
	return fmt.Errorf("the flows cannot run:\n  %s", strings.Join(lines, "\n  "))
}
