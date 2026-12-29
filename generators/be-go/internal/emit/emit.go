// Package emit renders a service: it builds the component model, plans the
// files, renders them with the right data, adds a migration when the schema
// changed since the last emit, and writes everything through internal/write.
package emit

import (
	"bytes"
	"fmt"
	"go/format"
	"io/fs"
	"os"
	"slices"
	"strings"

	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/plan"
	"tmfoda/internal/profile"
	"tmfoda/internal/render"
	"tmfoda/internal/write"
)

// ModuleToken is the import-path placeholder in *.static template files.
const ModuleToken = "example.com/svc"

// Options configure one emit.
type Options struct {
	ServiceDir string
	Service    string // kebab-case name
	Module     string // Go module path
	Port       int
	AuthMode   string
	Broker     string
	Profile    profile.Profile
	Templates  fs.FS
	DryRun     bool
	Force      bool
	Version    string
	// Unique: resource (camel case) → attributes no two live records may share.
	Unique map[string][]string
	// Place is what the API is called here.
	Place Place
	// Solution is nil for a service on its own.
	Solution *Solution
}

// Data is what every template receives.
type Data struct {
	Module     string
	Service    string
	Port       int
	AuthMode   string
	Broker     string
	Caps       map[string]bool
	Components []write.Component // all components of the service, sorted by package
	C          *gen.Component
	R          *gen.Resource
	// B is the built-in component a template belongs to.
	B *BuiltinData
	// Solution is nil for a service on its own. What a template writes for solutions only is inside
	// of {{if .Solution}}: the output of the others must not change (scripts/same-output.sh).
	Solution *Solution
}

// Has reports whether any API of the service has a part (gen.Part…), or every solution has it.
func (d Data) Has(part string) bool {
	if d.Solution != nil && (part == partOIDC && d.Solution.SSO != nil || slices.ContainsFunc(plan.Parts, func(p plan.Part) bool { return p.Name == part && p.Solution })) {
		return true
	}
	return slices.ContainsFunc(d.Components, func(c write.Component) bool { return c.Has(part) })
}

// Contracts are the APIs of the service that have an OpenAPI contract.
func (d Data) Contracts() []write.Component {
	return slices.DeleteFunc(slices.Clone(d.Components), func(c write.Component) bool { return c.Definition })
}

// PlatformDirs are the migration directories of the optional platform packages.
func (d Data) PlatformDirs() []string {
	var out []string
	for _, p := range plan.Parts {
		if d.Has(p.Name) {
			out = append(out, p.Migrations...)
		}
	}
	return out
}

// With are the APIs of the service that have a part.
func (d Data) With(part string) []write.Component {
	var out []write.Component
	for _, c := range d.Components {
		if c.Has(part) {
			out = append(out, c)
		}
	}
	return out
}

// Result reports an emit.
type Result struct {
	write.Result
	Items     []plan.Item
	Warnings  []string
	Migration string // path of a new diff migration, if one was written
}

// Run emits doc into the service.
func Run(o Options, doc *ir.Document) (*Result, error) {
	if err := o.Place.Name(doc); err != nil {
		return nil, err
	}
	comp, err := gen.Build(doc)
	if err != nil {
		return nil, err
	}
	if err := comp.ApplyUnique(o.Unique); err != nil {
		return nil, err
	}
	m, err := write.ReadManifest(o.ServiceDir)
	if err != nil {
		return nil, err
	}
	if m.Profile != "" && m.Profile != o.Profile.Name {
		return nil, fmt.Errorf("service was generated with profile %q; emitting with %q would mix conventions", m.Profile, o.Profile.Name)
	}
	schema := Schema(comp)
	if err := checkTableCollisions(m, comp.Package, schema); err != nil {
		return nil, err
	}
	prev := m.Components[comp.Package]
	entry := write.Component{TMFNumber: comp.TMF, SpecTitle: comp.Title, SpecVersion: comp.SpecVersion, BasePath: comp.BasePath,
		Package: comp.Package, Exchange: comp.Exchange, Definition: doc.IR.Meta.Dialect == ir.DialectDomain, Schema: schema, Unique: Uniques(comp), LookUps: LookUps(comp), Migrations: max(prev.Migrations, 1), Parts: comp.Parts}
	for _, r := range comp.Resources {
		entry.Resources = append(entry.Resources, r.Name)
	}
	res := &Result{Warnings: append([]string{}, comp.Warnings...)}

	// A schema change since the last emit becomes a new migration.
	var extra []write.File
	if prev.Schema != nil {
		up, down, notes := Diff(prev.Schema, prev.Unique, prev.LookUps, comp)
		res.Warnings = append(res.Warnings, notes...)
		if up != "" {
			entry.Migrations = prev.Migrations + 1
			base := fmt.Sprintf("migrations/%s/%04d_update", comp.Package, entry.Migrations)
			extra = append(extra,
				write.File{Path: base + ".up.sql", Content: []byte(up), Owner: write.User},
				write.File{Path: base + ".down.sql", Content: []byte(down), Owner: write.User})
			res.Migration = base + ".up.sql"
		}
	}
	m.Components[comp.Package] = entry

	var comps []write.Component
	var names, parts []string
	for _, c := range m.Components {
		comps = append(comps, c)
		names = append(names, c.Package)
		parts = append(parts, c.Parts...)
		if c.Has(gen.PartAccess) && c.Package != comp.Package && comp.Has(gen.PartAccess) {
			return nil, fmt.Errorf("%s and %s both have access.login: a service has one place where people sign in", c.Package, comp.Package)
		}
	}
	slices.Sort(parts)
	slices.SortFunc(comps, func(a, b write.Component) int { return strings.Compare(a.Package, b.Package) })
	slices.Sort(names)

	items, err := plan.Build(plan.Service{Name: o.Service, Profile: o.Profile, Components: names, Parts: slices.Compact(parts), Own: comp.Parts, Steps: comp.Steps(), Solution: o.Solution != nil}, doc, o.Templates)
	if err != nil {
		return nil, err
	}
	res.Items = items
	data := Data{Module: o.Module, Service: o.Service, Port: o.Port, AuthMode: o.AuthMode, Broker: o.Broker,
		Caps: o.Profile.Capabilities, Components: comps, C: comp, Solution: o.Solution}
	files, err := renderItems(o.Templates, o.Module, items, data, doc)
	if err != nil {
		return nil, err
	}
	files = append(files, extra...)
	for _, f := range doc.CTK {
		files = append(files, write.File{Path: "ctk/" + comp.Package + "/" + f.Path, Content: []byte(f.Text)})
	}

	w := write.Writer{Root: o.ServiceDir, DryRun: o.DryRun, Force: o.Force}
	wr, err := w.Apply(m, files, plan.PrunePrefixes(doc))
	if err != nil {
		return nil, err
	}
	res.Result = wr
	m.GeneratorVersion, m.Profile = o.Version, o.Profile.Name
	if err := w.SaveManifest(m); err != nil {
		return nil, err
	}
	return res, nil
}

// renderItems renders planned files. doc is what the component of data is made from, nil for the
// files a service has once.
func renderItems(tmpl fs.FS, module string, items []plan.Item, data Data, doc *ir.Document) ([]write.File, error) {
	r := render.New(tmpl)
	byName := map[string]*gen.Resource{}
	if data.C != nil {
		for _, res := range data.C.Resources {
			byName[res.Name] = res
		}
	}
	files := make([]write.File, 0, len(items))
	for _, it := range items {
		var out []byte
		var err error
		switch it.Kind {
		case plan.KindStatic:
			out, err = fs.ReadFile(tmpl, it.Template)
			out = bytes.ReplaceAll(out, []byte(ModuleToken), []byte(module))
			if err == nil && strings.HasSuffix(it.Path, ".go") {
				// The module path changes import grouping width; keep gofmt output.
				out, err = format.Source(out)
			}
		case plan.KindSpec:
			if doc != nil && doc.OpenAPI != "" { // only some resources of the spec
				out = []byte(doc.OpenAPI)
				break
			}
			out, err = os.ReadFile(it.Template)
		default:
			d := data
			if it.Scope == plan.ScopeResource {
				d.R = byName[it.Resource]
			}
			out, err = r.Render(it.Template, d)
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %w", it.Path, err)
		}
		files = append(files, write.File{Path: it.Path, Content: out, Owner: it.Owner})
	}
	return files, nil
}

func checkTableCollisions(m *write.Manifest, pkg string, schema map[string]map[string]string) error {
	for _, other := range m.Components {
		if other.Package == pkg {
			continue
		}
		for t := range schema {
			if _, ok := other.Schema[t]; ok {
				return fmt.Errorf("table %q is generated by both %s and %s; put these APIs in separate services or override the table name", t, other.Package, pkg)
			}
		}
	}
	return nil
}
