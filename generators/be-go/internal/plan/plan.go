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
	// Own are the parts of the component being emitted, and Steps its resources
	// that take steps: actions, or a form that is filled in.
	Own   []string
	Steps []string
}

// optional are the packages under platform/ that only some services need, by the
// part that needs them. Their migrations have a directory of the same name.
// when (conditions and values, internal/when) comes with what decides with it: flows, and actions with an effect.
// capability (internal/capability) comes with every component of a solution: it tells what the component can do.
var optional = map[string]string{"account": "access", "files": "files", "numbers": "numbers", "forms": "forms", "when": "when",
	"capability": "capability"}

// ComponentPackage is the Go package of an API inside a service: tmf<number> for
// a TMF spec, the domain name for an enterprise domain definition.
func ComponentPackage(m ir.Meta) string {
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

	// Service level.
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
	tpl("deploy/Dockerfile", "service/Dockerfile.tmpl", ScopeService)
	tpl("deploy/k8s/deployment.yaml", "service/k8s-deployment.yaml.tmpl", ScopeService)
	tpl("internal/app/app_integration_test.go", "service/app_integration_test.go.tmpl", ScopeService)
	tpl("internal/app/restart_integration_test.go", "service/restart_integration_test.go.tmpl", ScopeService)
	tpl(".dockerignore", "service/dockerignore.tmpl", ScopeService)
	tpl("test/integration/api_test.go", "service/integration_test.go.tmpl", ScopeService)
	for _, dir := range []string{"account", "files", "numbers"} {
		if slices.Contains(svc.Parts, optional[dir]) {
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
			if part := optional[rel]; part != "" && !slices.Contains(svc.Parts, part) {
				return fs.SkipDir
			}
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

	// Component level.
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
	if doc.IR.Meta.Dialect != ir.DialectDomain { // that one says who may do what, and has examples of people; it conforms to nothing but itself
		items = append(items, Item{Path: "api/" + comp + "/openapi.yaml", Template: doc.IR.Meta.SourceSpec, Kind: KindSpec, Scope: ScopeComponent})
		tpl("ctk/"+comp+"/config.json", "component/ctk-config.json.tmpl", ScopeComponent)
	}
	// access/, audit/, review/, choice/ and leftover/ are packages of their own: the resources use
	// them, and the component package uses the resources.
	for _, x := range []struct{ part, file, template string }{
		{"access", "access/access.go", "access"}, {"access", "session.go", "session"}, {"access", "matrix.go", "matrix"},
		{"review", "review/review.go", "review"}, {"audit", "audit/audit.go", "audit"}, {"files", "files.go", "files"},
		{"forms", "fill.go", "fill"}, {"forms", "filldoc.go", "filldoc"}, {"forms", "publish.go", "publish"},
		{"choice", "choice/choice.go", "choice"},
		{"leftover", "leftover/leftover.go", "leftover"},
	} {
		if slices.Contains(svc.Own, x.part) {
			tpl(cdir+"/"+x.file, "component/"+x.template+".go.tmpl", ScopeComponent)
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
		if slices.Contains([]string{"access", "audit", "review", "choice", "leftover"}, pkg) && slices.Contains(svc.Own, pkg) {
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
			add(rdir+"/"+f, "resource/"+f+".tmpl", write.Generated)
		}
		if slices.Contains(svc.Steps, r.Name) {
			add(rdir+"/steps.go", "resource/steps.go.tmpl", write.Generated)
			add(rdir+"/actions.go", "resource/actions.go.tmpl", write.Generated)
		}
		add(rdir+"/hooks.go", "resource/hooks.go.tmpl", write.User)
		add(rdir+"/seed_local.go", "resource/seed_local.go.tmpl", write.User)
	}

	slices.SortFunc(items, func(a, b Item) int { return strings.Compare(a.Path, b.Path) })
	return items, nil
}

// PrunePrefixes are the directories an emit of doc owns completely, so files the
// generator no longer produces there are deleted (see write.Writer.Apply).
func PrunePrefixes(doc *ir.Document) []string {
	comp := ComponentPackage(doc.IR.Meta)
	return []string{"internal/" + comp, "api/" + comp, "ctk/" + comp, "internal/platform", "test/integration/" + comp + "_test.go"}
}
