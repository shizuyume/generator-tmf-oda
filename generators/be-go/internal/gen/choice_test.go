package gen

import "testing"

// Which records can be chosen is written into the service as SQL, for the table of a list.
func TestChoice(t *testing.T) {
	c, err := inspectionWith(t, "where: { site: { same: site } }", "where: { site: { same: site }, site.region: { same: sheetVersion.publishedBy.home }, site.region.name: 'Barat?' }",
		"    operations: [list, create, retrieve, update]\n    actions:\n      - { name: deactivate,", "    references: [{ name: home, resource: Region }]\n    operations: [list, create, retrieve, update]\n    actions:\n      - { name: deactivate,")
	if err != nil {
		t.Fatal(err)
	}
	ins := resource(c, "Inspection")
	picks := map[string]Pick{}
	for _, p := range c.PicksOf(ins) {
		picks[p.Wire] = p
	}
	for what, x := range map[string][2]string{
		"a value further away":     {picks["room"].Itself.SQL, `"room"."site_id" IN (SELECT "id" FROM "site" WHERE "region_id" IN (SELECT "id" FROM "region" WHERE "name" = 'Barat' || chr(63) || ''))`},
		"in common, both ways far": {picks["room"].Beside.SQL, `(?::text IS NULL OR "room"."site_id" IN (?)) AND (?::text IS NULL OR "room"."site_id" IN (SELECT "id" FROM "site" WHERE "region_id" IN ((SELECT "home_id" FROM "person" WHERE "id" = (SELECT "published_by_id" FROM "sheet_version" WHERE "id" = ?)))))`},
		"until when":               {picks["site"].Itself.SQL, `("site"."closed_on" IS NULL OR "site"."closed_on" >= to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD'))`},
	} {
		if x[0] != x[1] {
			t.Errorf("%s: %s", what, x[0])
		}
	}
	if with := picks["room"].Beside.With; len(with) != 4 || with[0].Wire != "site" || with[3].Wire != "sheetVersion" {
		t.Errorf("what is compared: %v", with)
	}
	if !picks["site"].Placed || picks["inspector"].Able != "fill" || picks["contact"].Placed || c.PicksOf(resource(c, "InspectionHistory")) != nil {
		t.Error("who and where")
	}
	if !c.Chosen(resource(c, "Room")) || c.Chosen(resource(c, "Topic")) || !c.Has(PartChoice) {
		t.Error("what is offered")
	}
}
