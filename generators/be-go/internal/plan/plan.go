// Package plan decides which files a service gets: their paths, templates and
// owners. It holds no template content, so the layout of a generated service can
// be reviewed (emit --dry-run) and tested on its own.
package plan

import (
	"fmt"
	"io/fs"
	"path"
	"slices"
	"strings"

	"tmfoda/internal/ir"
	"tmfoda/internal/naming"
	"tmfoda/internal/profile"
	"tmfoda/internal/write"
)

// Scope says which data a template is rendered with.
type Scope string

const (
	ScopeService   Scope = "service"   // regenerated from all components of the service
	ScopeComponent Scope = "component" // one per TMF API
	ScopeResource  Scope = "resource"  // one per resource
)

// Kinds of item.
const (
	KindTemplate = "template" // text/template (*.tmpl)
	KindStatic   = "static"   // verbatim copy with the module token replaced (*.static)
	KindSpec     = "spec"     // the component's source OpenAPI document
)

// Item is one planned file.
type Item struct {
	Path     string
	Template string // path in the template tree (or the spec path for KindSpec)
	Kind     string
	Owner    write.Owner
	Scope    Scope
	Resource string // IR resource name, for ScopeResource
}

// Service is what a plan is built for.
type Service struct {
	Name    string
	Profile profile.Profile
	// Components already in the service (from the manifest) plus the one being
	// emitted; service-level files are rendered for all of them.
	Components []string
	// Parts any of them has beyond data and API (internal/gen, Part…).
	Parts []string
	// Own are the parts of the component being emitted, Steps its resources that take
	// steps: actions, or a form that is filled in, and Records those whose records actions
	// with effects read and write.
	Own     []string
	Steps   []string
	Records []string
	// Solution: the service is a solution, which has the parts that are for solutions too.
	Solution bool
}

// has reports whether the service has a part.
func (s Service) has(p Part) bool {
	return slices.Contains(s.Parts, p.Name) || p.Solution && s.Solution
}

// Part is what only some services have. The model builder says which parts an API needs
// (internal/gen, Part…), and the manifest records them.
type Part struct {
	Name string
	// Platform are the packages below platform/ that come with it, or single files of a package:
	// without a part that names it, what is named here is left out.
	Platform []string
	// Migrations are its directories below migrations/, each from service/<name>.up.sql.tmpl and
	// service/<name>.down.sql.tmpl.
	Migrations []string
	// Files are the files of the API that has it.
	Files []PartFile
	// Service are files the service has once, below its root.
	Service []PartFile
	// Solution: every solution has it, whatever its components need.
	Solution bool
}

// PartFile is a file below internal/<component>/ and the template it is made from.
type PartFile struct{ Path, Template string }

// Parts are all there are, in the order their migrations are applied in. Something new for some
// services only is a line here, not a branch somewhere else.
var Parts = []Part{
	{Name: "access", Platform: []string{"account"}, Migrations: []string{"account"}, Files: []PartFile{
		{"access/access.go", "component/access.go.tmpl"}, {"session.go", "component/session.go.tmpl"}, {"matrix.go", "component/matrix.go.tmpl"}}},
	// Of a solution: its matrix is about every component, and everybody can be asked who there is.
	{Name: "rights", Files: []PartFile{
		{"rights.go", "component/rights.go.tmpl"}, {"access/people.go", "component/people.go.tmpl"}}},
	{Name: "files", Platform: []string{"files"}, Migrations: []string{"files"}, Files: []PartFile{{"files.go", "component/files.go.tmpl"}}},
	{Name: "numbers", Platform: []string{"numbers"}, Migrations: []string{"numbers"}},
	{Name: "review", Files: []PartFile{{"review/review.go", "component/review.go.tmpl"}}},
	{Name: "audit", Files: []PartFile{{"audit/audit.go", "component/audit.go.tmpl"}}},
	{Name: "forms", Platform: []string{"forms"}, Files: []PartFile{
		{"fill.go", "component/fill.go.tmpl"}, {"filldoc.go", "component/filldoc.go.tmpl"}, {"publish.go", "component/publish.go.tmpl"}}},
	{Name: "choice", Files: []PartFile{{"choice/choice.go", "component/choice.go.tmpl"}}},
	{Name: "leftover", Files: []PartFile{{"leftover/leftover.go", "component/leftover.go.tmpl"}}},
	{Name: "tree", Platform: []string{"tree", "filter/tree.go", "filter/tree_test.go"}, Service: []PartFile{{"test/integration/tree_test.go", "service/tree_test.go.tmpl"}}},
	// Conditions and values (internal/when) come with what decides with them: flows, and actions with an effect.
	{Name: "when", Platform: []string{"when"}},
	// The orchestrator carries out processes (internal/flow; builtin: orchestrator).
	{Name: "flow", Platform: []string{"flow", "when"}},
	// What actions have done is kept, to answer the same request the same way and to take it back: those with effects,
	// and the steps of a domain in a solution (docs/app-contract.md, 5).
	{Name: "journal", Platform: []string{"effect", "numbers"}, Migrations: []string{"action"}},
	// Actions with effects (internal/effect), carried out by the engine of the component.
	{Name: "actions", Platform: []string{"effect", "numbers"}, Files: []PartFile{{"actions.go", "component/actions.go.tmpl"}}},
	// How the processes of a solution know who is asking: people, the orchestrator, outside systems.
	{Name: "entry", Platform: []string{"entry"}, Solution: true},
	// The front door: the portal, the way to every component, combined views and simple actions.
	{Name: "bff", Platform: []string{"bff"}, Solution: true},
	// A record of one component that names a record of another: asked of its owner before it is stored.
	{Name: "refs", Platform: []string{"refs"}, Solution: true},
	// Numbers for charts: GET /<collection>/stats. They find the tables with the tree that lists are filtered by.
	{Name: "stats", Platform: []string{"stats", "filter/tree.go", "filter/tree_test.go"}, Solution: true},
	// People who sign in at an OpenID Connect provider such as Keycloak (identity.sso).
	{Name: "oidc", Platform: []string{"oidc"}, Migrations: []string{"oidc"}},
	// What every component can do, how to ask for it and what an answer means (internal/capability).
	{Name: "capability", Platform: []string{"capability", "when"}, Solution: true},
}

// leftOut reports whether a directory or file below platform/ belongs to parts the service does not have.
func (s Service) leftOut(dir string) bool {
	named := false
	for _, p := range Parts {
		if slices.Contains(p.Platform, dir) {
			if s.has(p) {
				return false
			}
			named = true
		}
	}
	return named
}

// platformTables are what the tables of the platform start with: account_session, stored_file, …
var platformTables = []string{"account", "oidc", "stored", "number", "idempotency", "outbox", "hub", "webhook", "inbox", "schema"}

// CheckComponent refuses an id in solution.yaml that the generated code needs for something else.
// The id is a Go package and a directory of migrations, and the tables of the component start
// with it.
func CheckComponent(id string) error {
	taken := id == "platform" || slices.Contains(platformTables, id)
	for _, p := range Parts {
		taken = taken || slices.Contains(p.Migrations, id)
	}
	if taken || naming.Package(id) != id {
		return fmt.Errorf("a component cannot have the id %q: the generated service needs that name itself, or it is not lower-case letters and digits", id)
	}
	return nil
}

// ComponentPackage is the Go package of an API inside a service: its id in a solution; else
// tmf<number> for a TMF spec, the domain name for an enterprise domain definition.
func ComponentPackage(m ir.Meta) string {
	if m.Component != "" {
		return m.Component
	}
	if m.Dialect == ir.DialectDomain {
		return naming.Package(m.TMFNumber)
	}
	return "tmf" + strings.ToLower(m.TMFNumber)
}

// ResourcePackage is the Go package of a resource.
func ResourcePackage(r ir.Resource) string { return naming.Package(r.Name) }

// Build returns every file for the service and the component in doc, sorted by
// path. tmpl is the template tree; the platform/ subtree is expanded from it.
func Build(svc Service, doc *ir.Document, tmpl fs.FS) ([]Item, error) {
	items, err := ServiceItems(svc, tmpl)
	if err != nil {
		return nil, err
	}
	own, err := ComponentItems(svc, doc)
	if err != nil {
		return nil, err
	}
	return Sorted(append(items, own...)), nil
}

// normal are the files of a resource that have a template of their own when its tables are in third
// normal form (internal/gen/normal.go).
var normal = map[string]string{
	"dto.go": "resource/tree_dto.go.tmpl", "mapper.go": "resource/tree_mapper.go.tmpl", "filter_schema.go": "resource/tree_filter.go.tmpl",
}

// Sorted sorts items by path.
func Sorted(items []Item) []Item {
	slices.SortFunc(items, func(a, b Item) int { return strings.Compare(a.Path, b.Path) })
	return items
}

// ServiceItems are the files a service has once, whatever number of APIs it serves.
func ServiceItems(svc Service, tmpl fs.FS) ([]Item, error) {
	if svc.Profile.Layout != profile.LayoutFeature {
		return nil, fmt.Errorf("profile %s: layout %q is not implemented; use layout %q", svc.Profile.Name, svc.Profile.Layout, profile.LayoutFeature)
	}
	if svc.Name == "" || naming.Kebab(svc.Name) != svc.Name {
		return nil, fmt.Errorf("service name %q must be kebab-case", svc.Name)
	}
	var items []Item
	tpl := func(p, t string, sc Scope) {
		items = append(items, Item{Path: p, Template: t, Kind: KindTemplate, Scope: sc})
	}
	tpl("go.mod", "service/go.mod.tmpl", ScopeService)
	items = append(items, Item{Path: "go.sum", Template: "service/go.sum.static", Kind: KindStatic, Scope: ScopeService})
	tpl("cmd/"+svc.Name+"/main.go", "service/main.go.tmpl", ScopeService)
	tpl("internal/app/app.go", "service/app.go.tmpl", ScopeService)
	tpl("internal/app/components.go", "service/components.go.tmpl", ScopeService)
	tpl("migrations/migrations.go", "service/migrations.go.tmpl", ScopeService)
	tpl("migrations/platform/0001_platform.up.sql", "service/platform.up.sql.tmpl", ScopeService)
	tpl("migrations/platform/0001_platform.down.sql", "service/platform.down.sql.tmpl", ScopeService)
	tpl("migrations/platform/0002_idempotency.up.sql", "service/platform.0002.up.sql.tmpl", ScopeService)
	tpl("migrations/platform/0002_idempotency.down.sql", "service/platform.0002.down.sql.tmpl", ScopeService)
	tpl("migrations/platform/0003_delivery.up.sql", "service/platform.0003.up.sql.tmpl", ScopeService)
	tpl("migrations/platform/0003_delivery.down.sql", "service/platform.0003.down.sql.tmpl", ScopeService)
	tpl("api/api.go", "service/api.go.tmpl", ScopeService)
	tpl(".env.example", "service/env.example.tmpl", ScopeService)
	tpl(".gitignore", "service/gitignore.tmpl", ScopeService)
	tpl("README.md", "service/README.md.tmpl", ScopeService)
	tpl("Makefile", "service/Makefile.tmpl", ScopeService)
	tpl(".golangci.yml", "service/golangci.yml.tmpl", ScopeService)
	tpl("sonar-project.properties", "service/sonar-project.properties.tmpl", ScopeService)
	tpl("configs/rbac.example.yaml", "service/rbac.example.yaml.tmpl", ScopeService)
	if !svc.Solution { // one image and a deployment per service: generators/shared/solution/steps/deploy.mjs
		tpl("deploy/Dockerfile", "service/Dockerfile.tmpl", ScopeService)
		tpl("deploy/k8s/deployment.yaml", "service/k8s-deployment.yaml.tmpl", ScopeService)
	}
	tpl("internal/app/app_integration_test.go", "service/app_integration_test.go.tmpl", ScopeService)
	tpl("internal/app/restart_integration_test.go", "service/restart_integration_test.go.tmpl", ScopeService)
	tpl(".dockerignore", "service/dockerignore.tmpl", ScopeService)
	tpl("test/integration/api_test.go", "service/integration_test.go.tmpl", ScopeService)
	for _, p := range Parts {
		if !svc.has(p) {
			continue
		}
		for _, f := range p.Service {
			tpl(f.Path, f.Template, ScopeService)
		}
		for _, dir := range p.Migrations {
			tpl("migrations/"+dir+"/0001_"+dir+".up.sql", "service/"+dir+".up.sql.tmpl", ScopeService)
			tpl("migrations/"+dir+"/0001_"+dir+".down.sql", "service/"+dir+".down.sql.tmpl", ScopeService)
		}
	}
	if svc.Profile.Has("odaComponent") {
		tpl("deploy/oda/component.yaml", "service/oda-component.yaml.tmpl", ScopeService)
	}
	err := fs.WalkDir(tmpl, "platform", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel := strings.TrimPrefix(p, "platform/")
		if d.IsDir() {
			if svc.leftOut(rel) {
				return fs.SkipDir
			}
			return nil
		}
		if svc.leftOut(strings.TrimSuffix(strings.TrimSuffix(rel, ".tmpl"), ".static")) {
			return nil
		}
		switch {
		case strings.HasSuffix(p, ".tmpl"):
			items = append(items, Item{Path: "internal/platform/" + strings.TrimSuffix(rel, ".tmpl"), Template: p, Kind: KindTemplate, Scope: ScopeService})
		case strings.HasSuffix(p, ".static"):
			items = append(items, Item{Path: "internal/platform/" + strings.TrimSuffix(rel, ".static"), Template: p, Kind: KindStatic, Scope: ScopeService})
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("template tree: %w", err)
	}
	if svc.Solution {
		return forSolution(items, tmpl)
	}
	return items, nil
}

// solutionTree has what a solution gets besides, or instead of, the files of a service on its
// own: a template at the path of its output.
const solutionTree = "service/solution"

func forSolution(items []Item, tmpl fs.FS) ([]Item, error) {
	err := fs.WalkDir(tmpl, solutionTree, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		it := Item{Path: strings.TrimPrefix(p, solutionTree+"/"), Template: p, Kind: KindTemplate, Scope: ScopeService}
		if name, ok := strings.CutSuffix(it.Path, ".static"); ok {
			it.Path, it.Kind = name, KindStatic
		}
		it.Path = strings.TrimSuffix(it.Path, ".tmpl")
		items = append(slices.DeleteFunc(items, func(x Item) bool { return x.Path == it.Path }), it)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("template tree: %w", err)
	}
	return items, nil
}

// ComponentItems are the files of the API in doc.
func ComponentItems(svc Service, doc *ir.Document) ([]Item, error) {
	var items []Item
	tpl := func(p, t string, sc Scope) {
		items = append(items, Item{Path: p, Template: t, Kind: KindTemplate, Scope: sc})
	}
	comp := ComponentPackage(doc.IR.Meta)
	cdir := "internal/" + comp
	tpl(cdir+"/component.go", "component/component.go.tmpl", ScopeComponent)
	tpl(cdir+"/model/doc.go", "component/model_doc.go.tmpl", ScopeComponent)
	// A migration is written once and never rewritten: once applied, changing it
	// would desynchronise databases. Schema changes become new numbered
	// migrations (internal/emit migration diff).
	for _, f := range []string{"up", "down"} {
		items = append(items, Item{Path: "migrations/" + comp + "/0001_init." + f + ".sql", Template: "component/init." + f + ".sql.tmpl",
			Kind: KindTemplate, Owner: write.User, Scope: ScopeComponent})
	}
	tpl("test/integration/"+comp+"_test.go", "component/integration_test.go.tmpl", ScopeComponent)
	if doc.Full() {
		tpl("test/integration/"+comp+"_tree_test.go", "component/tree_integration_test.go.tmpl", ScopeComponent)
	}
	if doc.IR.Meta.Dialect != ir.DialectDomain { // that one says who may do what, and has examples of people; it conforms to nothing but itself
		items = append(items, Item{Path: "api/" + comp + "/openapi.yaml", Template: doc.IR.Meta.SourceSpec, Kind: KindSpec, Scope: ScopeComponent})
		tpl("ctk/"+comp+"/config.json", "component/ctk-config.json.tmpl", ScopeComponent)
	}
	// access/, audit/, review/, choice/ and leftover/ are packages of their own: the resources use
	// them, and the component package uses the resources.
	taken := map[string]bool{}
	for _, p := range Parts {
		if !slices.Contains(svc.Own, p.Name) {
			continue
		}
		for _, f := range p.Files {
			tpl(cdir+"/"+f.Path, f.Template, ScopeComponent)
			if dir, _, ok := strings.Cut(f.Path, "/"); ok {
				taken[dir] = true
			}
		}
	}

	// Resource level.
	pkgOwner := map[string]string{}
	for _, r := range doc.IR.Resources {
		pkg := ResourcePackage(r)
		if other, dup := pkgOwner[pkg]; dup {
			return nil, fmt.Errorf("resources %s and %s both map to Go package %q; add a className override", other, r.Name, pkg)
		}
		if pkg == "model" {
			return nil, fmt.Errorf("resource %s maps to Go package \"model\", which holds the row types", r.Name)
		}
		if taken[pkg] {
			return nil, fmt.Errorf("resource %s maps to Go package %q, which the generator needs itself; call it something else", r.Name, pkg)
		}
		pkgOwner[pkg] = r.Name
		add := func(p, t string, owner write.Owner) {
			items = append(items, Item{Path: p, Template: t, Kind: KindTemplate, Owner: owner, Scope: ScopeResource, Resource: r.Name})
		}
		add(cdir+"/model/"+pkg+".go", "resource/model.go.tmpl", write.Generated)
		rdir := path.Join(cdir, pkg)
		for _, f := range []string{"dto.go", "mapper.go", "filter_schema.go", "repository.go", "service.go",
			"handler.go", "routes.go", "hooks_base.go", "seed.go", "mapper_test.go", "handler_test.go"} {
			template := "resource/" + f + ".tmpl"
			if t := normal[f]; t != "" && doc.Full() {
				template = t
			}
			add(rdir+"/"+f, template, write.Generated)
		}
		if doc.Full() {
			add(rdir+"/changes.go", "resource/tree_changes.go.tmpl", write.Generated)
			add(rdir+"/testdata/full.json", "resource/tree_full.json.tmpl", write.Generated)
			add(rdir+"/testdata/other.json", "resource/tree_other.json.tmpl", write.Generated)
		}
		if svc.Solution && r.Operations["list"] != nil {
			add(rdir+"/stats.go", "resource/stats.go.tmpl", write.Generated)
		}
		if slices.Contains(svc.Records, r.Name) {
			add(rdir+"/records.go", "resource/records.go.tmpl", write.Generated)
		}
		if slices.Contains(svc.Steps, r.Name) {
			add(rdir+"/steps.go", "resource/steps.go.tmpl", write.Generated)
			add(rdir+"/actions.go", "resource/actions.go.tmpl", write.Generated)
		}
		add(rdir+"/hooks.go", "resource/hooks.go.tmpl", write.User)
		add(rdir+"/seed_local.go", "resource/seed_local.go.tmpl", write.User)
	}
	return items, nil
}

// PrunePrefixes are the directories an emit of doc owns completely, so files the
// generator no longer produces there are deleted (see write.Writer.Apply).
func PrunePrefixes(doc *ir.Document) []string { return PruneOf(ComponentPackage(doc.IR.Meta)) }

// PruneOf is the same for the package of a component.
func PruneOf(comp string) []string {
	return []string{"internal/" + comp, "api/" + comp, "ctk/" + comp, "internal/platform", "test/integration/" + comp + "_test.go", "test/integration/" + comp + "_tree_test.go"}
}
