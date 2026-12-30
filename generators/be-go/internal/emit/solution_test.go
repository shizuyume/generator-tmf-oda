package emit

import (
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/describe"
	"tmfoda/internal/domain"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/profile"
	"tmfoda/internal/rights"
	"tmfoda/internal/write"
	"tmfoda/templates"
)

func init() {
	RegisterBuiltin("echo", Builtin{BasePath: "api/echo/v1", Run: true, Command: true, Direct: true, Rights: func(id, _ string) ([]rights.Collection, []rights.Action) {
		return []rights.Collection{{Name: "note", Resource: "note", Title: "Catatan", Actions: []string{"list"}}}, nil
	}})
}

// withEcho is the template tree with the built-in component of testdata/.
type withEcho struct{ tree, more fs.FS }

func (x withEcho) Open(name string) (fs.File, error) {
	if strings.HasPrefix(name, "builtin/") {
		return x.more.Open(name)
	}
	return x.tree.Open(name)
}

// demo is a solution with all kinds of components: one API of TM Forum twice, two domains, one of
// which signs people in, and a built-in one.
func demo(t *testing.T, dir string) (SolutionOptions, []Input) {
	t.Helper()
	reg, err := profile.Load("")
	if err != nil {
		t.Fatal(err)
	}
	made := func(name string) *ir.Document {
		d, err := domain.Load("../domain/testdata/" + name + ".domain.yaml")
		if err != nil {
			t.Fatal(err)
		}
		return d
	}
	tmf, own := reg["tmf-openapi"], reg["enterprise"]
	o := SolutionOptions{Dir: dir, Module: "example.com/golden/demo", Port: 4800, Broker: "none", Version: "golden",
		Templates: withEcho{templates.FS(), os.DirFS("testdata")},
		Solution:  ir.Solution{Name: "demo", Language: "id", TimeZone: "Asia/Jakarta", Currency: "IDR"},
		Flows:     []Flow{{Path: "flows/first.yaml", Text: []byte("one")}, {Path: "flows/second.yaml", Text: []byte("two")}},
		Title:     "Contoh", Identity: Identity{Login: "check", SSO: &SSO{Kind: "oidc", Roles: map[string]string{"head": "role-check"}},
			Grants: map[string]Grant{"role-check": {Read: []string{"share", "note.note"}, Create: []string{"share.partyRevSharingAlgorithm"}}, "role-gone": {Read: []string{"buy"}}}}}
	return o, []Input{
		{Place: place("share", ""), Title: "Bagi hasil", Profile: tmf, Doc: doc(t)},
		{Place: place("split", "/api/split/v1"), Title: "Pembagian lain", Profile: tmf, Doc: doc(t)},
		{Place: place("buy", ""), Title: "Pengadaan", Profile: own, Doc: made("procurement")},
		{Place: place("check", ""), Title: "Pemeriksaan", Profile: own, Doc: made("inspection")},
		{Place: place("note", ""), Title: "Catatan", Profile: own, Builtin: "echo"},
	}
}

func runDemo(t *testing.T, dir string, change func(*SolutionOptions, *[]Input)) *SolutionResult {
	t.Helper()
	o, in := demo(t, dir)
	if change != nil {
		change(&o, &in)
	}
	// the domains say what they can do, as tmfoda solution has them do: they name all they have; the APIs of TM Forum
	// would need what specs/names says of them
	titles := map[string]string{}
	for _, i := range in {
		titles[i.Place.Component] = i.Title
	}
	defer func(before func(*ir.Document, *gen.Component) ([]byte, error)) { Describe = before }(Describe)
	Describe = func(doc *ir.Document, c *gen.Component) ([]byte, error) {
		if doc.App == nil {
			return nil, nil
		}
		list, _, err := describe.List(describe.Component{Doc: doc, Model: c, Title: titles[c.Package]})
		return list, err
	}
	res, err := RunSolution(o, in)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

// without takes a component out, and what the solution gives of it.
func without(id string) func(*SolutionOptions, *[]Input) {
	return func(o *SolutionOptions, in *[]Input) {
		of := func(text string) bool { component, _, _ := strings.Cut(text, "."); return component == id }
		for role, g := range o.Identity.Grants {
			g.Read, g.Create = slices.DeleteFunc(g.Read, of), slices.DeleteFunc(g.Create, of)
			o.Identity.Grants[role] = g
		}
		if id == o.Identity.Login {
			o.Identity.Grants = nil
		}
		*in = slices.DeleteFunc(*in, func(i Input) bool { return i.Place.Component == id })
	}
}

// tree is every file with its content, but for the manifest.
func tree(t *testing.T, dir string) map[string]string {
	t.Helper()
	out := map[string]string{}
	files, err := filesBelow(dir, ".")
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range files {
		data, err := os.ReadFile(filepath.Join(dir, f))
		if err != nil {
			t.Fatal(err)
		}
		if f != write.ManifestName {
			out[f] = string(data)
		}
	}
	return out
}

func compare(t *testing.T, what string, want, got map[string]string) {
	t.Helper()
	for _, f := range keys(want) {
		if have, ok := got[f]; !ok {
			t.Errorf("%s: %s is gone", what, f)
		} else if have != want[f] {
			t.Errorf("%s: %s changed", what, f)
		}
	}
	for _, f := range keys(got) {
		if _, ok := want[f]; !ok {
			t.Errorf("%s: %s is new", what, f)
		}
	}
}

func put(t *testing.T, dir, file, text string) {
	t.Helper()
	p := filepath.Join(dir, file)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestSolutionIsGeneratedAsAWhole(t *testing.T) {
	dir := t.TempDir()
	res := runDemo(t, dir, nil)
	if len(res.Conflicts) > 0 || len(res.Components) != 5 {
		t.Fatalf("%+v", res)
	}
	for i, id := range []string{"share", "split", "buy", "check", "note"} {
		if c := res.Components[i]; c.ID != id || !c.New || c.Tables == 0 || c.Migration != "" {
			t.Errorf("%s: %+v", id, c)
		}
	}
	first := tree(t, dir)
	for file, want := range map[string]string{
		"internal/app/components.go":       `checkapi "example.com/golden/demo/internal/check"`,
		"internal/note/component.go":       `Neighbours = []string{"share", "split", "buy", "check", "note"}`,
		"migrations/note/0001_init.up.sql": `CREATE TABLE "note_note"`,
		"migrations/migrations.go":         `[]string{"platform", "account", "files", "numbers", "action", "oidc", "share", "split", "buy", "check", "note"}`, // people may sign in at an OIDC provider; what the steps of check do is kept
		"README.md":                        "| `check` | Pemeriksaan | domain definition",
	} {
		if !strings.Contains(first[file], want) {
			t.Errorf("%s lacks %s", file, want)
		}
	}
	for _, file := range []string{"deploy/Dockerfile", "deploy/k8s/deployment.yaml"} {
		if _, ok := first[file]; ok {
			t.Errorf("%s is for a service on its own", file)
		}
	}

	res = runDemo(t, dir, nil)
	if len(res.Written)+len(res.Removed)+len(res.Parked)+len(res.Restored) > 0 {
		t.Errorf("the same again: %+v", res.Result)
	}
	compare(t, "the same again", first, tree(t, dir))

	other := t.TempDir()
	runDemo(t, other, nil)
	compare(t, "somewhere else", first, tree(t, other))
}

// The number of a flow goes up with its content, so that an old copy of the program does not
// bring back what the flow was.
func TestFlowsAreNumbered(t *testing.T) {
	dir := t.TempDir()
	numbers := func() string {
		src := tree(t, dir)["internal/note/component.go"]
		_, line, _ := strings.Cut(src, "map[string]int{")
		line, _, _ = strings.Cut(line, "}")
		return line
	}
	runDemo(t, dir, nil)
	if got := numbers(); got != `"flows/first.yaml": 1, "flows/second.yaml": 1` {
		t.Error(got)
	}
	for _, text := range []string{"changed", "changed"} {
		runDemo(t, dir, func(o *SolutionOptions, _ *[]Input) { o.Flows[1].Text = []byte(text) })
		if got := numbers(); got != `"flows/first.yaml": 1, "flows/second.yaml": 2` {
			t.Error(got)
		}
	}
}

// A component that is taken out leaves nothing that breaks the build, and comes back as it was:
// with what people wrote, and without migrations for tables that are still there.
func TestComponentGoesAndComesBack(t *testing.T) {
	for _, id := range []string{"split", "check", "note"} {
		t.Run(id, func(t *testing.T) {
			dir := t.TempDir()
			runDemo(t, dir, nil)
			hooks := "internal/split/partyrevsharingalgorithm/hooks.go"
			put(t, dir, hooks, "package partyrevsharingalgorithm\n\n// mine\n")
			put(t, dir, "internal/split/helpers/helpers.go", "package helpers\n")
			first := tree(t, dir)

			dry := runDemo(t, dir, func(o *SolutionOptions, in *[]Input) { o.DryRun = true; without(id)(o, in) })
			compare(t, "a dry run", first, tree(t, dir))
			res := runDemo(t, dir, without(id))
			if !slices.Equal(res.Gone, []string{id}) || !slices.Equal(dry.Parked, res.Parked) || !slices.Equal(dry.Removed, res.Removed) {
				t.Errorf("gone %v, parked %v, a dry run said %v", res.Gone, res.Parked, dry.Parked)
			}
			now := tree(t, dir)
			for f := range now {
				if strings.HasPrefix(f, "internal/"+id+"/") || strings.HasPrefix(f, "api/"+id+"/") || strings.HasPrefix(f, "ctk/"+id+"/") {
					t.Errorf("%s is still there", f)
				}
			}
			if id == "split" && (now["_parked/split/partyrevsharingalgorithm/hooks.go"] != first[hooks] || now["_parked/split/helpers/helpers.go"] == "") {
				t.Errorf("what people wrote is not parked: %v", res.Parked)
			}
			if _, ok := now["migrations/"+id+"/0001_init.up.sql"]; !ok && id != "note" {
				t.Error("the migrations are gone, but the tables are still there")
			}
			if strings.Contains(now["migrations/migrations.go"], `"`+id+`"`) {
				t.Error("its migrations are still applied")
			}

			res = runDemo(t, dir, nil)
			for _, c := range res.Components {
				if c.Migration != "" || c.New {
					t.Errorf("back again: %+v", c)
				}
			}
			compare(t, "back again", first, tree(t, dir))
		})
	}
}

// The same for one resource of a component: its tables stay, and hooks.go does not stay behind
// without the code it belongs to.
func TestResourceGoesAndComesBack(t *testing.T) {
	dir := t.TempDir()
	runDemo(t, dir, nil)
	first := tree(t, dir)
	gone := func(_ *SolutionOptions, in *[]Input) {
		d := (*in)[2].Doc
		for i, r := range d.IR.Resources {
			if r.Name != "PurchaseOrder" {
				continue
			}
			d.IR.Resources = slices.Delete(d.IR.Resources, i, i+1)
			for _, e := range d.Plans[i].Entities {
				delete(d.Names, e.Key)
			}
			d.Plans = slices.Delete(d.Plans, i, i+1)
			delete(d.App.Resources, "PurchaseOrder")
			return
		}
		t.Fatal("no PurchaseOrder")
	}
	res := runDemo(t, dir, gone)
	now := tree(t, dir)
	if len(res.Parked) != 2 || now["_parked/buy/purchaseorder/hooks.go"] == "" || now["internal/buy/purchaseorder/hooks.go"] != "" {
		t.Errorf("parked %v", res.Parked)
	}
	for _, c := range res.Components {
		if c.ID == "buy" && len(c.Manual) > 0 {
			t.Errorf("there is nothing to do about tables that stay: %v", c.Manual)
		}
	}
	m, _ := write.ReadManifest(dir)
	if len(m.Components["buy"].Kept) == 0 {
		t.Error("the tables that stay are not remembered")
	}
	res = runDemo(t, dir, nil)
	if c := res.Components[2]; c.Migration != "" {
		t.Errorf("back again: %+v", c)
	}
	compare(t, "back again", first, tree(t, dir))
}

// One file that was edited by hand stops all of it.
func TestSolutionIsWrittenWholeOrNotAtAll(t *testing.T) {
	dir := t.TempDir()
	runDemo(t, dir, nil)
	const edited = "internal/share/partyrevsharingalgorithm/service.go"
	put(t, dir, edited, "package partyrevsharingalgorithm // changed by hand\n")
	first := tree(t, dir)
	res := runDemo(t, dir, without("split"))
	if !slices.Equal(res.Conflicts, []string{edited}) {
		t.Errorf("conflicts: %v", res.Conflicts)
	}
	compare(t, "after a conflict", first, tree(t, dir))

	// not even when it is in what goes
	res = runDemo(t, dir, without("share"))
	if !slices.Equal(res.Conflicts, []string{edited}) {
		t.Errorf("conflicts: %v", res.Conflicts)
	}
	compare(t, "after a conflict", first, tree(t, dir))

	res = runDemo(t, dir, func(o *SolutionOptions, _ *[]Input) { o.Force = true })
	if len(res.Conflicts) > 0 || strings.Contains(tree(t, dir)[edited], "by hand") {
		t.Errorf("force: %v", res.Conflicts)
	}
}

// A run that was cut off goes on where it was, without taking its own files for somebody else's.
func TestInterruptedRunGoesOn(t *testing.T) {
	whole, half := t.TempDir(), t.TempDir()
	runDemo(t, whole, nil)
	want := tree(t, whole)
	i := 0
	for _, f := range keys(want) {
		if i++; i%2 == 0 {
			put(t, half, f, want[f])
		}
	}
	if res := runDemo(t, half, nil); len(res.Conflicts) > 0 {
		t.Errorf("conflicts: %v", res.Conflicts)
	}
	compare(t, "in two goes", want, tree(t, half))
}

func TestRelationThatPointsSomewhereElse(t *testing.T) {
	dir := t.TempDir()
	runDemo(t, dir, nil)
	m, err := write.ReadManifest(dir)
	if err != nil {
		t.Fatal(err)
	}
	c := m.Components["share"]
	at := keys(c.Relations)
	if len(at) == 0 {
		t.Fatal("no relations recorded")
	}
	c.Relations[at[0]] = "share_something_else"
	m.Components["share"] = c
	if err := (write.Writer{Root: dir}).SaveManifest(m); err != nil {
		t.Fatal(err)
	}
	res := runDemo(t, dir, nil)
	if c := res.Components[0]; c.Migration != "migrations/share/0002_update.up.sql" || len(c.Manual) != 1 || !strings.Contains(c.Manual[0], at[0]+" pointed to share_something_else") {
		t.Errorf("%+v", c)
	}
	if res = runDemo(t, dir, nil); res.Components[0].Migration != "" {
		t.Error("the same step twice")
	}
}

func TestSolutionRefuses(t *testing.T) {
	alone := t.TempDir()
	if _, err := Run(opts(t, alone), doc(t)); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		what, want string
		change     func(*SolutionOptions, *[]Input)
	}{
		{"a folder with a service on its own", "folder of its own", func(o *SolutionOptions, _ *[]Input) { o.Dir = alone }},
		{"one address for two", "both answer at /tmf-api/revenueSharingAlgorithmManagement/v5", func(_ *SolutionOptions, in *[]Input) { (*in)[1].Place.BasePath = "" }},
		{"tables with the same names", "is generated by both", func(_ *SolutionOptions, in *[]Input) { (*in)[0].Place.Tables, (*in)[1].Place.Tables = "", "" }},
		{"a second place to sign in", "one place where people sign in", func(_ *SolutionOptions, in *[]Input) {
			_, more := demo(t, "")
			second := more[3]
			second.Place = place("check2", "/api/check2/v1")
			*in = append(*in, second)
		}},
		{"a built-in component nobody knows", "there is no built-in component", func(_ *SolutionOptions, in *[]Input) { (*in)[4].Builtin = "nothing" }},
	} {
		dir := t.TempDir()
		o, in := demo(t, dir)
		c.change(&o, &in)
		if _, err := RunSolution(o, in); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %v", c.what, err)
		}
		if left, _ := filesBelow(dir, "."); len(left) > 0 {
			t.Errorf("%s: %d files were written", c.what, len(left))
		}
	}
	// an id stands for its tables: what they are made from cannot change under it
	dir := t.TempDir()
	runDemo(t, dir, nil)
	o, in := demo(t, dir)
	in[0].Doc.IR.Meta.TMFNumber = "620"
	if _, err := RunSolution(o, in); err == nil || !strings.Contains(err.Error(), "an id of its own") {
		t.Errorf("another API under the same id: %v", err)
	}
}
