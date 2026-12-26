package emit

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/profile"
	"tmfoda/internal/write"
	"tmfoda/templates"
)

func doc(t *testing.T) *ir.Document { return fixture(t, "tmf736") }

// parcel has every shape that tables in third normal form have a rule for.
func parcel(t *testing.T) *ir.Document { return fixture(t, "parcel") }

func fixture(t *testing.T, name string) *ir.Document {
	t.Helper()
	d, err := ir.Load("../ir/testdata/" + name + ".bridge.json")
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
	up, _, notes := Diff(prev, nil, nil, c)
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

// A service from before the rules about one draft and about the log gets their indexes with
// a migration, as a new one has them from the start; and loses them with the rule.
func TestIndexesFollowTheDefinition(t *testing.T) {
	dir, load := t.TempDir(), definition("inspection")
	o := opts(t, dir)
	reg, _ := profile.Load("")
	o.Profile, _ = reg.Get("enterprise")
	run := func(d *ir.Document) (up, down string) {
		t.Helper()
		res, err := Run(o, d)
		if err != nil {
			t.Fatal(err)
		}
		if res.Migration == "" {
			return "", ""
		}
		a, _ := os.ReadFile(filepath.Join(dir, res.Migration))
		b, _ := os.ReadFile(filepath.Join(dir, strings.Replace(res.Migration, ".up.", ".down.", 1)))
		return string(a), string(b)
	}
	run(load(t))
	indexes := []string{
		`CREATE UNIQUE INDEX "uq_sheet_version_sheet_id_status_draft" ON "sheet_version" ("sheet_id") WHERE "deleted_at" IS NULL AND "status" = 'Draft';`,
		`CREATE INDEX "ix_audit_entry_object_key_object_type" ON "audit_entry" ("object_key", "object_type");`,
	}
	drops := []string{`DROP INDEX IF EXISTS "uq_sheet_version_sheet_id_status_draft";`, `DROP INDEX IF EXISTS "ix_audit_entry_object_key_object_type";`}
	has := func(what, sql string, want []string) {
		t.Helper()
		for _, line := range want {
			if !strings.Contains(sql, line) {
				t.Errorf("%s lacks %s:\n%s", what, line, sql)
			}
		}
	}
	first, _ := os.ReadFile(filepath.Join(dir, "migrations/insp/0001_init.up.sql"))
	has("a new service", string(first), indexes)

	m, err := write.ReadManifest(dir)
	if err != nil {
		t.Fatal(err)
	}
	c := m.Components["insp"]
	c.LookUps = nil
	delete(c.Unique, "sheet_version")
	m.Components["insp"] = c
	if err := (write.Writer{Root: dir}).SaveManifest(m); err != nil {
		t.Fatal(err)
	}
	up, down := run(load(t))
	has("an older one", up, indexes)
	has("and back", down, drops)
	if up, _ := run(load(t)); up != "" {
		t.Errorf("the same definition again: %s", up)
	}

	d := load(t)
	d.App.Audit = nil
	version := d.App.Resources["SheetVersion"]
	version.Actions = nil
	d.App.Resources["SheetVersion"] = version
	d.App.Access.Features["ftr-sheets"]["buttons"] = []string{"sheetVersion.publish"}
	up, down = run(d)
	has("without the rules", up, drops)
	has("and back", down, indexes)
}

// Whether somebody can sign in is guarded in the same way when PATCH changes it, which the
// test domain leaves to steps.
func TestStatusChangedByHand(t *testing.T) {
	d := definition("inspection")(t)
	person := d.App.Resources["Person"]
	status := person.Fields["status"]
	status.Managed = false
	person.Fields["status"] = status
	for i := range person.Actions {
		person.Actions[i].From, person.Actions[i].To = nil, ""
	}
	o := opts(t, t.TempDir())
	reg, _ := profile.Load("")
	o.Profile, _ = reg.Get("enterprise")
	if _, err := Run(o, d); err != nil {
		t.Fatal(err)
	}
	src, _ := os.ReadFile(filepath.Join(o.ServiceDir, "internal/insp/person/service.go"))
	_, guarded, _ := strings.Cut(string(src), "if !samePtr(cur.Status, after.Status) {")
	guarded, _, _ = strings.Cut(guarded, "// Events")
	for _, call := range []string{"access.Own(ctx, tx, Segment, cur.ID)", "access.Kept(ctx, tx)", "account.EndSessions(ctx, tx, cur.ID)"} {
		if !strings.Contains(guarded, call) {
			t.Errorf("PATCH does not call %s:\n%s", call, guarded)
		}
	}
}

// When steps ask for all there is to a record, PATCH changes nothing: least of all everything.
func TestPatchTakesNothingWhenStepsAskForAll(t *testing.T) {
	d := definition("inspection")(t)
	plan := d.App.Resources["InspectionPlan"]
	plan.Actions = append(plan.Actions, ir.ActionSpec{Name: "correct", Ask: ir.Asks([]any{"endDate", "sheet", "site"})})
	d.App.Resources["InspectionPlan"] = plan
	o := opts(t, t.TempDir())
	reg, _ := profile.Load("")
	o.Profile, _ = reg.Get("enterprise")
	if _, err := Run(o, d); err != nil {
		t.Fatal(err)
	}
	for file, want := range map[string]string{"inspectionplan": "updateProps = []string{}", "region": "updateProps = []string(nil)"} {
		src, err := os.ReadFile(filepath.Join(o.ServiceDir, "internal/insp", file, "service.go"))
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(src), want+"\n") {
			t.Errorf("%s: no %s", file, want)
		}
	}
}

// Whoever makes a record is known: the service fills them in, and knows them when something is
// chosen to go with them.
func TestRecordsAboutWhoeverMakesThem(t *testing.T) {
	d := definition("inspection")(t)
	placement := d.App.Resources["Placement"]
	person := placement.References["person"]
	person.Mine = true
	placement.References["person"] = person
	o := opts(t, t.TempDir())
	reg, _ := profile.Load("")
	o.Profile, _ = reg.Get("enterprise")
	if _, err := Run(o, d); err != nil {
		t.Fatal(err)
	}
	for file, want := range map[string]string{"placement/service.go": `range []string{"person"} {`, "choice/choice.go": `"placement": {"person"},`} {
		src, err := os.ReadFile(filepath.Join(o.ServiceDir, "internal/insp", file))
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(src), want) {
			t.Errorf("%s: no %s", file, want)
		}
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
