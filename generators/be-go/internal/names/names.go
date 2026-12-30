// Package names reads what people call the records, attributes and values of an API: one file for
// each API in specs/names, and common.yaml for what is the same in many. What has no name is not
// shown to anybody, so the files also say what counts, and in which order.
package names

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"go.yaml.in/yaml/v3"

	"tmfoda/internal/ir"
)

//go:embed names.schema.json
var schemaJSON []byte

// Names are those of one API.
type Names struct {
	resources map[string]*Resource
	common    []Field
}

// Resource is what a kind of record is called, and what counts about it.
type Resource struct {
	Title, Plural ir.Text
	// Called are the fields a record is known by, when that is not its name.
	Called []string
	Fields []Field // in the order they are shown
}

// Field is what an attribute is called.
type Field struct {
	Place  string // productStockLevel, or productOrderItem.quantity for the rows of a list
	Text   ir.Text
	Values []Value // in the order they are offered
}

// Value is what one of its values is called.
type Value struct {
	Is   string
	Text ir.Text
}

// Load reads the names of an API (tmf687) in a folder. A file that is not there says nothing.
func Load(dir, api string) (*Names, error) {
	n := &Names{resources: map[string]*Resource{}}
	for _, name := range []string{"common", strings.ToLower(api)} {
		data, err := os.ReadFile(filepath.Join(dir, name+".yaml"))
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		f, err := parse(data)
		if err == nil && f.spec != "" && f.spec != strings.ToLower(api) {
			err = fmt.Errorf("these are the names of %s", f.spec)
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %w", filepath.Join(dir, name+".yaml"), err)
		}
		if name == "common" {
			n.common = f.fields
			continue
		}
		n.resources = f.resources
	}
	return n, nil
}

// Of are names that come from elsewhere than a file: those a domain definition gives its records.
func Of(resources map[string]*Resource) *Names { return &Names{resources: resources} }

// Resource is what is said about a kind of record; nil = nothing.
func (n *Names) Resource(name string) *Resource {
	if n == nil {
		return nil
	}
	return n.resources[name]
}

// Field is what an attribute of a resource is called; nil = it has no name.
func (n *Names) Field(resource, place string) *Field {
	if n == nil {
		return nil
	}
	for _, all := range [][]Field{n.own(resource), n.common} {
		if i := slices.IndexFunc(all, func(f Field) bool { return f.Place == place }); i >= 0 {
			return &all[i]
		}
	}
	return nil
}

func (n *Names) own(resource string) []Field {
	if r := n.Resource(resource); r != nil {
		return r.Fields
	}
	return nil
}

// Places are the attributes of a resource that have a name, in the order they are shown: what the
// file of the API says, then what is common.
func (n *Names) Places(resource string) []string {
	if n == nil {
		return nil
	}
	var out []string
	for _, all := range [][]Field{n.own(resource), n.common} {
		for _, f := range all {
			if !slices.Contains(out, f.Place) {
				out = append(out, f.Place)
			}
		}
	}
	return out
}

type file struct {
	spec      string
	resources map[string]*Resource
	fields    []Field
}

// parse reads a file. The schema looks at its shape; the order of its keys only the YAML has.
func parse(data []byte) (*file, error) {
	var doc yaml.Node
	if err := yaml.Unmarshal(data, &doc); err != nil {
		return nil, err
	}
	if len(doc.Content) == 0 {
		return nil, errors.New("the file is empty")
	}
	if err := check(&doc); err != nil {
		return nil, err
	}
	f := &file{resources: map[string]*Resource{}}
	err := each(doc.Content[0], func(key string, v *yaml.Node) error {
		switch key {
		case "spec":
			f.spec = v.Value
		case "fields":
			fields, err := readFields(v)
			f.fields = fields
			return err
		case "resources":
			return each(v, func(name string, v *yaml.Node) error {
				r, err := readResource(v)
				f.resources[name] = r
				return err
			})
		}
		return nil
	})
	return f, err
}

func readResource(n *yaml.Node) (*Resource, error) {
	r := &Resource{}
	err := each(n, func(key string, v *yaml.Node) (err error) {
		switch key {
		case "title":
			err = v.Decode(&r.Title)
		case "plural":
			err = v.Decode(&r.Plural)
		case "called":
			err = v.Decode(&r.Called)
		case "fields":
			r.Fields, err = readFields(v)
		}
		return err
	})
	return r, err
}

func readFields(n *yaml.Node) ([]Field, error) {
	var out []Field
	err := each(n, func(place string, v *yaml.Node) error {
		f := Field{Place: place, Text: ir.Text{}}
		err := each(v, func(key string, v *yaml.Node) error {
			if key != "values" {
				f.Text[key] = v.Value
				return nil
			}
			return each(v, func(is string, v *yaml.Node) error {
				t := ir.Text{}
				f.Values = append(f.Values, Value{Is: is, Text: t})
				return v.Decode(&t)
			})
		})
		out = append(out, f)
		return err
	})
	return out, err
}

// each goes through the members of a mapping in the order they were written.
func each(n *yaml.Node, fn func(key string, value *yaml.Node) error) error {
	if n.Kind == yaml.AliasNode {
		n = n.Alias
	}
	seen := map[string]bool{}
	for i := 0; i+1 < len(n.Content); i += 2 {
		key := n.Content[i]
		if seen[key.Value] {
			return fmt.Errorf("line %d: %s appears twice", key.Line, key.Value)
		}
		seen[key.Value] = true
		if err := fn(key.Value, n.Content[i+1]); err != nil {
			return err
		}
	}
	return nil
}

func check(doc *yaml.Node) error {
	var raw any
	if err := doc.Decode(&raw); err != nil {
		return err
	}
	js, err := json.Marshal(raw)
	if err != nil {
		return err
	}
	inst, err := jsonschema.UnmarshalJSON(bytes.NewReader(js))
	if err != nil {
		return err
	}
	schema, err := jsonschema.UnmarshalJSON(bytes.NewReader(schemaJSON))
	if err != nil {
		return err
	}
	c := jsonschema.NewCompiler()
	if err := c.AddResource("names.schema.json", schema); err != nil {
		return err
	}
	s, err := c.Compile("names.schema.json")
	if err != nil {
		return err
	}
	return s.Validate(inst)
}
