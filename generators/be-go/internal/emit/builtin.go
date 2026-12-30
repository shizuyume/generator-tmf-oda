package emit

import (
	"fmt"
	"io/fs"
	"regexp"
	"slices"
	"strings"

	"tmfoda/internal/ir"
	"tmfoda/internal/plan"
	"tmfoda/internal/rights"
	"tmfoda/internal/write"
)

// Builtin is a component whose code comes with the generator: what builtin: in solution.yaml
// names. Its templates are in builtin/<name>/ of the template tree: migrations/ become those of the
// component, the rest is its package, internal/<id>/. They get Data, with .B instead of .C.
//
// The package has Register and Seed, as every component does.
type Builtin struct {
	// ID is the only id it can have, when its tables or its permissions are written out somewhere.
	ID       string
	BasePath string // api/flow/v1
	// Parts of plan.Parts it needs.
	Parts []string
	// Run, Command, and Direct say which of these functions the package has too:
	//
	//	func Run(ctx context.Context, d runtime.Deps) error                    work in the background, in every copy of the process
	//	func Command(ctx context.Context, d runtime.Deps, args []string) error <program> <id>s …
	//	func Direct(db *gorm.DB) broker.Publisher                              events without a broker, in every process of the application
	Run, Command, Direct bool
	// Rights are what its routes ask a right for, in the language of the solution, with its actions as identity.grants
	// names them. nil: they ask for none.
	Rights func(id, language string) ([]rights.Collection, []rights.Action)
	// Check looks at what it was given before anything is written. nil: nothing to check.
	Check func(BuiltinInput) error
	// Files are files of its package that no template can make. nil: none.
	Files func(BuiltinInput) ([]write.File, error)
	// Data is what its templates get as .B.Data. nil: nothing.
	Data func(BuiltinInput) (any, error)
}

// BuiltinInput is what a built-in component is told about the solution.
type BuiltinInput struct {
	ID       string
	Title    string
	Solution ir.Solution // with the references of all components
	// Components are all of them, itself among them.
	Components []write.Component
	// Capabilities are the lists of what the others can do, by id (api/<id>/capabilities.json).
	Capabilities map[string][]byte
	// Flows are the files under flows: in solution.yaml. Number goes up whenever the content changes.
	Flows []Flow
}

// Flow is a file a person wrote for a built-in component.
type Flow struct {
	Path   string // as in solution.yaml: flows/pesanan-sampai-tagihan.yaml
	Text   []byte
	Number int
}

// BuiltinData is .B of its templates.
type BuiltinData struct {
	BuiltinInput
	BasePath string
	Tables   string // what the names of its tables start with
	Exchange string
	Data     any
}

var builtins = map[string]Builtin{}

// RegisterBuiltin adds a built-in component. It is called from an init function.
func RegisterBuiltin(name string, b Builtin) {
	if _, ok := builtins[name]; ok {
		panic("builtin " + name + " is registered twice")
	}
	builtins[name] = b
}

// BuiltinOf is what a component is built in as; nil when it is generated from something.
func (d Data) BuiltinOf(c write.Component) *Builtin {
	if b, ok := builtins[c.Builtin]; ok {
		return &b
	}
	return nil
}

// Builtins are the names of the built-in components, sorted.
func Builtins() []string { return keys(builtins) }

// lookupBuiltin finds a built-in component and checks that it can have the id.
func lookupBuiltin(name, id string) (Builtin, error) {
	b, ok := builtins[name]
	if !ok {
		return b, fmt.Errorf("%s: there is no built-in component %q (there are: %s)", id, name, strings.Join(Builtins(), ", "))
	}
	if b.ID != "" && b.ID != id {
		return b, fmt.Errorf("%s: the built-in component %s always has the id %s", id, name, b.ID)
	}
	return b, plan.CheckComponent(id)
}

// builtinItems are the files of a built-in component that its templates make.
func builtinItems(name, id string, tmpl fs.FS) ([]plan.Item, error) {
	var items []plan.Item
	root := "builtin/" + name
	err := fs.WalkDir(tmpl, root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel := strings.TrimPrefix(p, root+"/")
		it := plan.Item{Template: p, Kind: plan.KindTemplate, Scope: plan.ScopeComponent}
		switch {
		case strings.HasSuffix(rel, ".tmpl"):
			rel = strings.TrimSuffix(rel, ".tmpl")
		case strings.HasSuffix(rel, ".static"):
			rel, it.Kind = strings.TrimSuffix(rel, ".static"), plan.KindStatic
		default:
			return nil // what a template tree explains itself with
		}
		if file, ok := strings.CutPrefix(rel, "migrations/"); ok {
			it.Path = "migrations/" + id + "/" + file
		} else {
			it.Path = "internal/" + id + "/" + rel
		}
		items = append(items, it)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("templates of the built-in component %s: %w", name, err)
	}
	return items, nil
}

var createTable = regexp.MustCompile(`(?m)^\s*CREATE TABLE (?:IF NOT EXISTS )?"?([a-z_0-9]+)"?`)

// tablesOf finds the tables that migrations make, and how many there are to apply.
func tablesOf(files []write.File, id string) (tables map[string]map[string]string, migrations int) {
	tables = map[string]map[string]string{}
	for _, f := range files {
		if !strings.HasPrefix(f.Path, "migrations/"+id+"/") || !strings.HasSuffix(f.Path, ".up.sql") {
			continue
		}
		migrations++
		for _, m := range createTable.FindAllSubmatch(f.Content, -1) {
			tables[string(m[1])] = map[string]string{}
		}
	}
	return tables, migrations
}

// numbered gives the flows their numbers and forgets those of files that are gone.
func numbered(m *write.Manifest, flows []Flow) []Flow {
	out := slices.Clone(flows)
	for i := range out {
		out[i].Number = m.Number(out[i].Path, out[i].Text)
	}
	return out
}
