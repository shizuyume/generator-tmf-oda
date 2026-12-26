package plan

import (
	"os"
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/ir"
	"tmfoda/internal/profile"
	"tmfoda/internal/write"
	"tmfoda/templates"
)

func load(t *testing.T) *ir.Document {
	t.Helper()
	doc, err := ir.Load("../ir/testdata/tmf736.bridge.json")
	if err != nil {
		t.Fatal(err)
	}
	return doc
}

func prof(t *testing.T, name string) profile.Profile {
	t.Helper()
	reg, err := profile.Load("")
	if err != nil {
		t.Fatal(err)
	}
	p, err := reg.Get(name)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func paths(items []Item) []string {
	out := make([]string, len(items))
	for i, it := range items {
		out[i] = it.Path
	}
	return out
}

func TestBuildTMF736(t *testing.T) {
	items, err := Build(Service{Name: "revenue-sharing-algorithm-service", Profile: prof(t, "tmf-openapi")}, load(t), templates.FS())
	if err != nil {
		t.Fatal(err)
	}
	got := paths(items)
	if !slices.IsSorted(got) {
		t.Fatal("items not sorted")
	}
	for _, want := range []string{
		"cmd/revenue-sharing-algorithm-service/main.go",
		"go.sum",
		"internal/platform/filter/build.go",
		"internal/platform/config/config.go",
		"internal/tmf736/component.go",
		"internal/tmf736/model/partyrevsharingalgorithm.go",
		"internal/tmf736/partyrevsharingalgorithm/service.go",
		"internal/tmf736/partyrevsharingalgorithm/hooks.go",
		"migrations/tmf736/0001_init.up.sql",
		"api/tmf736/openapi.yaml",
		"test/integration/tmf736_test.go",
	} {
		if !slices.Contains(got, want) {
			t.Errorf("missing %s", want)
		}
	}
	if slices.Contains(got, "deploy/oda/component.yaml") {
		t.Error("tmf-openapi must not emit an ODA descriptor")
	}
	for _, it := range items {
		wantUser := strings.HasSuffix(it.Path, "/hooks.go") || strings.HasSuffix(it.Path, "/seed_local.go") ||
			strings.HasPrefix(it.Path, "migrations/tmf736/")
		if (it.Owner == write.User) != wantUser {
			t.Errorf("%s owner = %v", it.Path, it.Owner)
		}
		if strings.HasSuffix(it.Path, ".tmpl") || strings.HasSuffix(it.Path, ".static") {
			t.Errorf("template suffix leaked into %s", it.Path)
		}
	}
}

func TestBuildODAAddsDescriptor(t *testing.T) {
	items, err := Build(Service{Name: "svc", Profile: prof(t, "oda")}, load(t), templates.FS())
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(paths(items), "deploy/oda/component.yaml") {
		t.Fatal("oda profile must emit deploy/oda/component.yaml")
	}
}

func TestBuildRejects(t *testing.T) {
	doc := load(t)
	if _, err := Build(Service{Name: "Bad_Name", Profile: prof(t, "tmf-openapi")}, doc, templates.FS()); err == nil {
		t.Fatal("non-kebab service name accepted")
	}
	dup := *doc
	dup.IR.Resources = append(dup.IR.Resources, ir.Resource{Name: "Party-Rev-Sharing-Algorithm"})
	if _, err := Build(Service{Name: "svc", Profile: prof(t, "tmf-openapi")}, &dup, templates.FS()); err == nil || !strings.Contains(err.Error(), "both map to Go package") {
		t.Fatalf("package collision: err = %v", err)
	}
}

// What belongs to a part is only there with it, and then all of it.
func TestParts(t *testing.T) {
	kept := Parts
	t.Cleanup(func() { Parts = kept })
	Parts = append(slices.Clone(kept), Part{Name: "everywhere", Platform: []string{"ssrf"}, Solution: true}, Part{Name: "second", Platform: []string{"files", "forms"}})
	built := func(s Service) []string {
		t.Helper()
		s.Name, s.Profile = "svc", prof(t, "tmf-openapi")
		items, err := Build(s, load(t), templates.FS())
		if err != nil {
			t.Fatal(err)
		}
		return paths(items)
	}
	check := func(what string, got []string, file string, want bool) {
		t.Helper()
		if slices.Contains(got, file) != want {
			t.Errorf("%s: %s, want %t", what, file, want)
		}
	}
	alone := built(Service{})
	for _, file := range []string{"internal/platform/account/account.go", "migrations/account/0001_account.up.sql", "internal/platform/files/files.go", "internal/platform/ssrf/ssrf.go"} {
		check("nothing asked for", alone, file, false)
	}
	access := built(Service{Parts: []string{"access"}, Own: []string{"access"}})
	for _, file := range []string{"internal/platform/account/account.go", "migrations/account/0001_account.up.sql", "internal/tmf736/access/access.go", "internal/tmf736/matrix.go"} {
		check("access", access, file, true)
	}
	check("a part of another API", built(Service{Parts: []string{"access"}}), "internal/tmf736/access/access.go", false)
	check("a solution", built(Service{Solution: true}), "internal/platform/ssrf/ssrf.go", true)
	// a package can belong to more than one part
	check("the second of two", built(Service{Parts: []string{"second"}}), "internal/platform/files/files.go", true)
	check("the first of two", built(Service{Parts: []string{"files"}}), "internal/platform/files/files.go", true)
}

func TestPrunePrefixes(t *testing.T) {
	got := PrunePrefixes(load(t))
	if slices.Contains(got, "migrations/tmf736") {
		t.Fatal("migrations must never be pruned")
	}
	if !slices.Contains(got, "internal/tmf736") || !slices.Contains(got, "internal/platform") {
		t.Fatalf("got %v", got)
	}
}

// The rules of forms are tested in the generated service with the cases the portal is
// tested with too: one file, kept in generators/shared.
func TestFormCasesAreTheSharedOnes(t *testing.T) {
	read := func(file string) string {
		data, err := os.ReadFile(file)
		if err != nil {
			t.Skip(err) // the generator without the rest of the repo
		}
		return strings.ReplaceAll(string(data), "\r\n", "\n")
	}
	if read("../../../shared/forms/vectors.json") != read("../../templates/files/platform/forms/testdata/vectors.json.static") {
		t.Error("copy generators/shared/forms/vectors.json to templates/files/platform/forms/testdata/vectors.json.static")
	}
}
