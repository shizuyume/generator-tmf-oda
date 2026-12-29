package emit

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/plan"
)

// Tables in third normal form bring packages and files of their own; no other service has them.
func TestNormalFormIsAPart(t *testing.T) {
	files := []string{"internal/platform/tree/load.go", "internal/platform/filter/tree.go", "test/integration/tree_test.go"}
	for _, c := range []struct {
		name string
		load func(*testing.T) *ir.Document
		has  bool
	}{{"parcel", parcel, true}, {"tmf736", doc, false}} {
		dir := t.TempDir()
		if _, err := Run(opts(t, dir), c.load(t)); err != nil {
			t.Fatal(err)
		}
		for _, f := range files {
			if _, err := os.Stat(filepath.Join(dir, f)); (err == nil) != c.has {
				t.Errorf("%s: %s is there: %v", c.name, f, err == nil)
			}
		}
	}
}

func TestNormalFormMigration(t *testing.T) {
	dir := t.TempDir()
	d := parcel(t)
	if _, err := Run(Options{ServiceDir: dir, Service: "svc", Module: "example.com/svc", Profile: opts(t, dir).Profile, Templates: opts(t, dir).Templates,
		Place: Place{Component: "post", Tables: "post_"}}, d); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(dir, "migrations/post/0001_init.up.sql"))
	if err != nil {
		t.Fatal(err)
	}
	up := string(data)
	for _, want := range []string{
		`CREATE TABLE "post_parcel_label" (`,
		`FOREIGN KEY ("root_id") REFERENCES "post_parcel_item" ("id") ON DELETE CASCADE;`,
		`FOREIGN KEY ("parent_row_id") REFERENCES "post_parcel_item" ("id") ON DELETE CASCADE;`,
		`CREATE INDEX "ix_post_parcel_item_root_id" ON "post_parcel_item" ("root_id");`,
		`COMMENT ON TABLE "post_item_price" IS 'Parcel.item.itemPrice';`,
		`COMMENT ON COLUMN "post_parcel"."extra" IS 'JSON: an object the spec gives no attributes';`,
	} {
		if !strings.Contains(up, want) {
			t.Errorf("the migration lacks %s", want)
		}
	}
	if n := strings.Count(up, " jsonb"); n != len(d.Exceptions) {
		t.Errorf("%d JSON columns for %d exceptions", n, len(d.Exceptions))
	}
}

// A table that gets rows inside of its rows with a later version of the spec gets the keys for them.
func TestNormalFormInALaterMigration(t *testing.T) {
	c, err := gen.Build(parcel(t))
	if err != nil {
		t.Fatal(err)
	}
	prev := Schema(c)
	delete(prev["parcel_item"], "root_id")
	delete(prev, "depot_near")
	up, down, _ := Diff(prev, nil, nil, c)
	for _, want := range []string{
		`ALTER TABLE "parcel_item" ADD COLUMN "root_id" varchar(100);`,
		`ALTER TABLE "parcel_item" ADD CONSTRAINT "fk_parcel_item_root_id" FOREIGN KEY ("root_id") REFERENCES "parcel_item" ("id") ON DELETE CASCADE;`,
		`ALTER TABLE "depot_near" ADD CONSTRAINT "fk_depot_near_parent_id" FOREIGN KEY ("parent_id") REFERENCES "depot_near" ("id") ON DELETE CASCADE;`,
	} {
		if !strings.Contains(up, want) {
			t.Errorf("up lacks %s:\n%s", want, up)
		}
	}
	if !strings.Contains(down, `DROP TABLE IF EXISTS "depot_near" CASCADE;`) {
		t.Errorf("down: %s", down)
	}
}

func TestNormalFormModels(t *testing.T) {
	c, err := gen.Build(parcel(t))
	if err != nil {
		t.Fatal(err)
	}
	if !c.Full || !c.Has(gen.PartTree) || !slices.ContainsFunc(plan.Parts, func(p plan.Part) bool { return p.Name == gen.PartTree }) {
		t.Fatal("the part is not there")
	}
	model := func(class string) *gen.Model {
		i := slices.IndexFunc(c.Models, func(m *gen.Model) bool { return m.Class == class })
		if i < 0 {
			t.Fatalf("no %s", class)
		}
		return c.Models[i]
	}
	item := model("ParcelItem")
	if item.Nest == nil || item.Nest.Parent.Column != "parent_row_id" || item.Owner.NotNull || item.Maker() != "toTree" {
		t.Errorf("a list of itself: %+v", item.Nest)
	}
	if f := item.FieldByRole(gen.RoleSortOrder); f.Column != "row_order" || item.WireField("sortOrder") == nil {
		t.Error("the spec has a sortOrder too")
	}
	value := model("Characteristic").Mixed[0]
	if got := strings.Join(value.Kinds(), " "); got != "Text Number Boolean Object List" || value.Number.DBType != "numeric" {
		t.Errorf("a value of several kinds: %s, %s", got, value.Number.DBType)
	}
	if v := model("ParcelLabel").Value(); v == nil || v.Column != "value" {
		t.Error("a list of plain values")
	}
	parcel := c.Resources[0]
	if got := parcel.CutOffs(); len(got) != 2 || got[0].Path != "item.product.productRelationship.product" {
		t.Errorf("only references: %v", got)
	}
	for _, want := range []string{"item.product.part.id", "characteristic.value", "label", "relatedParty.party.relatedParty.party.name"} {
		if !slices.Contains(parcel.FilterPaths(), want) {
			t.Errorf("no filter for %s", want)
		}
	}
	if parcel.RequiresResourceRefs() || parcel.FullPayload(0) != parcel.FullPayload(0) || parcel.FullPayload(0) == parcel.FullPayload(1) {
		t.Error("the full payloads")
	}
}
