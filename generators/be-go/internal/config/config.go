// Package config loads and validates tmfoda.yaml. Validation runs against an
// embedded JSON Schema before the YAML is mapped onto Go structs, so a typo in a
// key is an error and never a silently ignored setting.
package config

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"go.yaml.in/yaml/v3"
)

//go:embed config.schema.json
var schemaJSON []byte

// FileName is the config file looked up in the working directory by default.
const FileName = "tmfoda.yaml"

// Config is the generator configuration.
type Config struct {
	TargetRoot   string              `json:"targetRoot"`
	ModulePrefix string              `json:"modulePrefix"`
	Profile      string              `json:"profile"`
	ProfileDir   string              `json:"profileDir"`
	TmfgenRoot   string              `json:"tmfgenRoot"`
	Node         string              `json:"node"`
	RefStrategy  string              `json:"refStrategy"`
	SoftDelete   string              `json:"softDelete"`
	NestedRoutes bool                `json:"nestedRoutes"`
	Normal       string              `json:"normal"` // "full": tables in third normal form
	PortRange    []int               `json:"portRange"`
	Overrides    map[string]Override `json:"overrides"`
	Layouts      map[string]string   `json:"layouts"`
	Names        string              `json:"names"`
	Messaging    Messaging           `json:"messaging"`
	Auth         Auth                `json:"auth"`

	// Dir is the directory relative paths in the file resolve against.
	Dir string `json:"-"`
}

// Override renames a table or class, keyed like tmfgen.config.json.
type Override struct {
	TableName string `json:"tableName,omitempty"`
	ClassName string `json:"className,omitempty"`
}

// Messaging selects the broker adapter.
type Messaging struct {
	Provider string `json:"provider"`
}

// Auth selects the default authentication mode of generated services.
type Auth struct {
	Mode string `json:"mode"`
}

// Default returns the configuration used when no file exists.
func Default() Config {
	return Config{
		TargetRoot:   "out",
		ModulePrefix: "example.com/tmf",
		Profile:      "tmf-openapi",
		TmfgenRoot:   "..",
		Node:         "node",
		RefStrategy:  "table",
		SoftDelete:   "roots",
		PortRange:    []int{3026, 3099},
		Overrides:    map[string]Override{},
		Messaging:    Messaging{Provider: "rabbitmq"},
		Auth:         Auth{Mode: "apikey"},
		Dir:          ".",
	}
}

// Load reads path. A missing file at the default name yields Default(); a missing
// file that was asked for explicitly is an error.
func Load(path string, explicit bool) (Config, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) && !explicit {
		return Default(), nil
	}
	if err != nil {
		return Config{}, err
	}
	cfg, err := Parse(data)
	if err != nil {
		return Config{}, fmt.Errorf("%s: %w", path, err)
	}
	cfg.Dir = filepath.Dir(path)
	return cfg, nil
}

// Parse validates YAML against the schema and applies defaults for absent keys.
func Parse(data []byte) (Config, error) {
	var raw any
	if err := yaml.Unmarshal(data, &raw); err != nil {
		return Config{}, fmt.Errorf("parse yaml: %w", err)
	}
	if raw == nil {
		raw = map[string]any{}
	}
	// Round-trip through JSON: the schema validator and encoding/json both need
	// JSON-shaped values (yaml.v3 yields int, the validator wants json.Number).
	js, err := json.Marshal(raw)
	if err != nil {
		return Config{}, fmt.Errorf("config is not JSON-compatible: %w", err)
	}
	inst, err := jsonschema.UnmarshalJSON(bytes.NewReader(js))
	if err != nil {
		return Config{}, err
	}
	sch, err := compiledSchema()
	if err != nil {
		return Config{}, err
	}
	if err := sch.Validate(inst); err != nil {
		return Config{}, fmt.Errorf("invalid config: %w", err)
	}
	cfg := Default()
	if err := json.Unmarshal(js, &cfg); err != nil {
		return Config{}, err
	}
	if cfg.Overrides == nil {
		cfg.Overrides = map[string]Override{}
	}
	return cfg, nil
}

// Unique reads which attributes the frontend layout of an API declares unique
// (pages.<resource>.form.rules.<attribute>.unique: error), so the database
// guarantees what the forms promise. `warning` only makes a form ask.
func (c Config) Unique(component string) (map[string][]string, error) {
	file := c.Layouts[component]
	if file == "" {
		return nil, nil
	}
	data, err := os.ReadFile(c.Path(file))
	if err != nil {
		return nil, err
	}
	var doc struct {
		Pages map[string]struct {
			Form struct {
				Rules map[string]yaml.Node `yaml:"rules"`
			} `yaml:"form"`
		} `yaml:"pages"`
	}
	if err := yaml.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("%s: %w", file, err)
	}
	out := map[string][]string{}
	for page, p := range doc.Pages {
		for attribute, node := range p.Form.Rules {
			var rule struct {
				Unique string `yaml:"unique"`
			}
			if node.Kind == yaml.MappingNode && node.Decode(&rule) == nil && rule.Unique == "error" {
				out[page] = append(out[page], attribute)
			}
		}
		slices.Sort(out[page])
	}
	return out, nil
}

// Path resolves a config-relative path.
func (c Config) Path(p string) string {
	if p == "" || filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(c.Dir, p)
}

var (
	schemaOnce sync.Once
	schema     *jsonschema.Schema
	schemaErr  error
)

func compiledSchema() (*jsonschema.Schema, error) {
	schemaOnce.Do(func() {
		doc, err := jsonschema.UnmarshalJSON(bytes.NewReader(schemaJSON))
		if err != nil {
			schemaErr = err
			return
		}
		c := jsonschema.NewCompiler()
		if err := c.AddResource("tmfoda.config.schema.json", doc); err != nil {
			schemaErr = err
			return
		}
		schema, schemaErr = c.Compile("tmfoda.config.schema.json")
	})
	return schema, schemaErr
}
