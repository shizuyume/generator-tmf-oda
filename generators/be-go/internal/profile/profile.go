// Package profile loads architecture profiles: named capability sets that decide
// which conventions a generated service follows. Profiles are data, so a new domain
// profile is a YAML file in profileDir, not a change to the generator core.
package profile

import (
	"bytes"
	"embed"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"go.yaml.in/yaml/v3"
)

//go:embed builtin/*.yaml
var builtinFS embed.FS

// Capabilities every profile must set explicitly. An unknown or missing one is
// rejected so a typo cannot silently switch a feature off.
var Capabilities = []string{
	"tmfBasePath", "atType", "tmfErrorShape", "tmfEventEnvelope",
	"hub", "listener", "seed", "domainLayer", "odaComponent",
}

// Layouts a profile may choose.
const (
	LayoutFeature = "feature" // internal/<component>/<resource>/ (package by feature)
	LayoutLayered = "layered" // internal/{domain,application,adapters}/
)

// Profile is one architecture profile.
type Profile struct {
	Name         string          `yaml:"name"`
	Description  string          `yaml:"description"`
	Layout       string          `yaml:"layout"`
	Capabilities map[string]bool `yaml:"capabilities"`
	Source       string          `yaml:"-"`
}

// Has reports whether a capability is enabled.
func (p Profile) Has(capability string) bool { return p.Capabilities[capability] }

// Registry holds the available profiles by name.
type Registry map[string]Profile

// Load returns the built-in profiles plus those in dir (if dir is not empty). A
// profile in dir with a built-in name replaces the built-in one.
func Load(dir string) (Registry, error) {
	reg := Registry{}
	entries, err := fs.ReadDir(builtinFS, "builtin")
	if err != nil {
		return nil, err
	}
	for _, e := range entries {
		data, err := builtinFS.ReadFile("builtin/" + e.Name())
		if err != nil {
			return nil, err
		}
		if err := reg.add(data, "builtin:"+e.Name()); err != nil {
			return nil, err
		}
	}
	if dir == "" {
		return reg, nil
	}
	files, err := filepath.Glob(filepath.Join(dir, "*.yaml"))
	if err != nil {
		return nil, err
	}
	slices.Sort(files)
	for _, f := range files {
		data, err := os.ReadFile(f)
		if err != nil {
			return nil, err
		}
		if err := reg.add(data, f); err != nil {
			return nil, err
		}
	}
	return reg, nil
}

func (r Registry) add(data []byte, source string) error {
	var p Profile
	dec := yaml.NewDecoder(bytes.NewReader(data))
	dec.KnownFields(true)
	if err := dec.Decode(&p); err != nil {
		return fmt.Errorf("profile %s: %w", source, err)
	}
	p.Source = source
	if err := p.validate(); err != nil {
		return fmt.Errorf("profile %s: %w", source, err)
	}
	r[p.Name] = p
	return nil
}

func (p Profile) validate() error {
	var errs []string
	if p.Name == "" {
		errs = append(errs, "name is empty")
	}
	if p.Layout != LayoutFeature && p.Layout != LayoutLayered {
		errs = append(errs, fmt.Sprintf("layout %q (want %s or %s)", p.Layout, LayoutFeature, LayoutLayered))
	}
	for k := range p.Capabilities {
		if !slices.Contains(Capabilities, k) {
			errs = append(errs, fmt.Sprintf("unknown capability %q", k))
		}
	}
	for _, k := range Capabilities {
		if _, ok := p.Capabilities[k]; !ok {
			errs = append(errs, fmt.Sprintf("capability %q not set", k))
		}
	}
	if p.Has("odaComponent") && !p.Has("tmfBasePath") {
		errs = append(errs, "odaComponent requires tmfBasePath")
	}
	if p.Has("listener") && !p.Has("hub") {
		errs = append(errs, "listener requires hub")
	}
	if len(errs) > 0 {
		slices.Sort(errs)
		return fmt.Errorf("%s", strings.Join(errs, "; "))
	}
	return nil
}

// Get returns a profile by name.
func (r Registry) Get(name string) (Profile, error) {
	p, ok := r[name]
	if !ok {
		return Profile{}, fmt.Errorf("unknown profile %q (available: %s)", name, strings.Join(r.Names(), ", "))
	}
	return p, nil
}

// Names returns the profile names, sorted.
func (r Registry) Names() []string {
	out := make([]string, 0, len(r))
	for n := range r {
		out = append(out, n)
	}
	slices.Sort(out)
	return out
}
