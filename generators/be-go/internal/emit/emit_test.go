package emit

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/profile"
	"tmfoda/templates"
)

func doc(t *testing.T) *ir.Document {
	t.Helper()
	d, err := ir.Load("../ir/testdata/tmf736.bridge.json")
	if err != nil {
		t.Fatal(err)
	}
	// The fixture's spec path is workspace-relative; point it at a real file.
	spec := filepath.Join(t.TempDir(), "spec.yaml")
	if err := os.WriteFile(spec, []byte("openapi: 3.0.1\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	d.IR.Meta.SourceSpec = spec
	return d
}

func opts(t *testing.T, dir string) Options {
	reg, _ := profile.Load("")
	p, _ := reg.Get("tmf-openapi")
	return Options{ServiceDir: dir, Service: "svc", Module: "example.com/tmf/svc", Port: 3736, AuthMode: "apikey",
		Broker: "rabbitmq", Profile: p, Templates: templates.FS(), Version: "test"}
}

func TestRunIsDeterministicAndIdempotent(t *testing.T) {
	dir := t.TempDir()
	res, err := Run(opts(t, dir), doc(t))
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Written) < 50 || len(res.Conflicts) != 0 {
		t.Fatalf("first run: %d written, conflicts %v", len(res.Written), res.Conflicts)
	}
	res, err = Run(opts(t, dir), doc(t))
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Written) != 0 || res.Migration != "" {
		t.Fatalf("second run must change nothing: written %v migration %q", res.Written, res.Migration)
	}
	main, err := os.ReadFile(filepath.Join(dir, "go.mod"))
	if err != nil || !strings.HasPrefix(string(main), "module example.com/tmf/svc\n") {
		t.Fatalf("go.mod: %s %v", main, err)
	}
	static, _ := os.ReadFile(filepath.Join(dir, "internal/platform/httpx/httpx.go"))
	if strings.Contains(string(static), ModuleToken) || !strings.Contains(string(static), "example.com/tmf/svc/internal/platform/apperr") {
		t.Fatal("module token not replaced in static files")
	}
}

func TestSchemaChangeWritesMigration(t *testing.T) {
	dir := t.TempDir()
	d := doc(t)
	if _, err := Run(opts(t, dir), d); err != nil {
		t.Fatal(err)
	}
	// A new optional root column.
	plan := &d.Plans[0]
	for i := range plan.Entities {
		if plan.Entities[i].Kind == ir.KindRoot {
			plan.Entities[i].Columns = append(plan.Entities[i].Columns, ir.Column{Name: "priority", TSType: "string",
				Optional: true, Spec: &ir.ColumnSpec{Type: "varchar", Length: 50, Nullable: true}})
		}
	}
	res, err := Run(opts(t, dir), d)
	if err != nil {
		t.Fatal(err)
	}
	if res.Migration != "migrations/tmf736/0002_update.up.sql" {
		t.Fatalf("migration = %q", res.Migration)
	}
	up, _ := os.ReadFile(filepath.Join(dir, res.Migration))
	if !strings.Contains(string(up), `ALTER TABLE "party_rev_sharing_algorithm" ADD COLUMN "priority" varchar(50);`) {
		t.Fatalf("up = %s", up)
	}
	init, _ := os.ReadFile(filepath.Join(dir, "migrations/tmf736/0001_init.up.sql"))
	if strings.Contains(string(init), "priority") {
		t.Fatal("an applied migration must never be rewritten")
	}
}

func TestDiffReportsDestructiveChanges(t *testing.T) {
	c, err := gen.Build(doc(t))
	if err != nil {
		t.Fatal(err)
	}
	prev := Schema(c)
	prev["party_rev_sharing_algorithm"]["legacy"] = "text"
	prev["old_table"] = map[string]string{"id": "varchar(100) NOT NULL"}
	prev["party_rev_sharing_algorithm"]["name"] = "text"
	up, _, notes := Diff(prev, nil, c)
	for _, want := range []string{"MANUAL: column party_rev_sharing_algorithm.legacy", "MANUAL: table old_table", "MANUAL: party_rev_sharing_algorithm.name changed"} {
		if !strings.Contains(up, want) {
			t.Errorf("up lacks %q:\n%s", want, up)
		}
	}
	if len(notes) != 3 || strings.Contains(up, "DROP") {
		t.Fatalf("notes = %v", notes)
	}
}

func TestUniqueFollowsTheLayout(t *testing.T) {
	dir := t.TempDir()
	if _, err := Run(opts(t, dir), doc(t)); err != nil {
		t.Fatal(err)
	}
	o := opts(t, dir)
	o.Unique = map[string][]string{"partyRevSharingAlgorithm": {"name"}}
	res, err := Run(o, doc(t))
	if err != nil {
		t.Fatal(err)
	}
	up, _ := os.ReadFile(filepath.Join(dir, res.Migration))
	if want := `CREATE UNIQUE INDEX "uq_party_rev_sharing_algorithm_name" ON "party_rev_sharing_algorithm" (lower(regexp_replace(btrim("name"), '\s+', ' ', 'g'))) WHERE "deleted_at" IS NULL AND "name" <> '';`; !strings.Contains(string(up), want) {
		t.Fatalf("up = %s", up)
	}
	if res, err = Run(o, doc(t)); err != nil || res.Migration != "" {
		t.Fatalf("the same layout again: %v %q", err, res.Migration)
	}
	if res, err = Run(opts(t, dir), doc(t)); err != nil {
		t.Fatal(err)
	}
	if up, _ = os.ReadFile(filepath.Join(dir, res.Migration)); !strings.Contains(string(up), `DROP INDEX IF EXISTS "uq_party_rev_sharing_algorithm_name"`) {
		t.Fatalf("no longer unique: %s", up)
	}
	o.Unique["partyRevSharingAlgorithm"] = []string{"policy"}
	if _, err = Run(o, doc(t)); err == nil {
		t.Fatal("a list cannot be unique")
	}
}

func TestProfileMixRejected(t *testing.T) {
	dir := t.TempDir()
	if _, err := Run(opts(t, dir), doc(t)); err != nil {
		t.Fatal(err)
	}
	o := opts(t, dir)
	reg, _ := profile.Load("")
	o.Profile, _ = reg.Get("oda")
	if _, err := Run(o, doc(t)); err == nil {
		t.Fatal("switching profile on an existing service must fail")
	}
}
