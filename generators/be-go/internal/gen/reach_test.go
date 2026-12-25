package gen

import (
	"os"
	"strings"
	"testing"
)

func inspectionWith(t *testing.T, changes ...string) (*Component, error) {
	t.Helper()
	data, err := os.ReadFile(inspection)
	if err != nil {
		t.Fatal(err)
	}
	text := strings.ReplaceAll(string(data), "\r\n", "\n")
	for i := 0; i < len(changes); i += 2 {
		if strings.Count(text, changes[i]) == 0 {
			t.Fatalf("the test domain no longer has %q", changes[i])
		}
		text = strings.Replace(text, changes[i], changes[i+1], 1)
	}
	return buildDomain(t, text)
}

func resource(c *Component, name string) *Resource {
	for _, r := range c.Resources {
		if r.Name == name {
			return r
		}
	}
	return nil
}

// How far a grant reaches is written into the service as SQL.
func TestReach(t *testing.T) {
	// the kind one reference further away, and places that have two things in common with the grant
	c, err := inspectionWith(t,
		"one_region: { where: { region: region } }", "one_region: { where: { region: region, keeper: person } }",
		"references: [{ name: region, resource: Region, required: true }]\n    unique: [[name, region]]", "references: [{ name: region, resource: Region, required: true }, { name: keeper, resource: Person }]",
		"visible: { own: inspector, place: site,", "visible: { own: sheetVersion.publishedBy, place: site,")
	if err != nil {
		t.Fatal(err)
	}
	r, err := c.Reach(resource(c, "Inspection"))
	if err != nil || len(r.Forms) != 2 { // everywhere needs no condition
		t.Fatal(r, err)
	}
	for what, x := range map[string][2]string{
		"own":     {r.Own, `"inspection"."sheet_version_id" IN (SELECT "id" FROM "sheet_version" WHERE "published_by_id" IN ?)`},
		"kind":    {r.Kind, `"inspection"."sheet_version_id" IN (SELECT "id" FROM "sheet_version" WHERE "topic_id" IN ?)`},
		"region":  {r.Forms[0].Places, `"inspection"."site_id" IN (SELECT "id" FROM "site" WHERE ("keeper_id", "region_id") IN ?)`},
		"region+": {r.Forms[0].Both, `EXISTS (SELECT 1 FROM (VALUES ?) AS "_grant" ("keeper_id", "region_id", "kind"), "sheet_version" AS "_kind1", "site" AS "_place" WHERE "_kind1"."id" = "inspection"."sheet_version_id" AND "_kind1"."topic_id" = "_grant"."kind" AND "_place"."id" = "inspection"."site_id" AND "_place"."keeper_id" = "_grant"."keeper_id" AND "_place"."region_id" = "_grant"."region_id")`},
		"site":    {r.Forms[1].Places, `"inspection"."site_id" IN ?`},
		"site+":   {r.Forms[1].Both, `EXISTS (SELECT 1 FROM (VALUES ?) AS "_grant" ("place", "kind"), "sheet_version" AS "_kind1" WHERE "_kind1"."id" = "inspection"."sheet_version_id" AND "_kind1"."topic_id" = "_grant"."kind" AND "inspection"."site_id" = "_grant"."place")`},
		"nowhere": {r.Nowhere, `"inspection"."site_id" IS NULL`},
	} {
		if x[0] != x[1] {
			t.Errorf("%s: %s", what, x[0])
		}
	}
	photo, err := c.Reach(resource(c, "InspectionPhoto"))
	if want := `"inspection_photo"."inspection_answer_id" IN (SELECT "inspection_answer"."id" FROM "inspection_answer" JOIN "inspection_round" ON "inspection_round"."id" = "inspection_answer"."inspection_round_id" JOIN "inspection" ON "inspection"."id" = "inspection_round"."inspection_id" WHERE `; err != nil || photo.Via != want || photo.Of.Name != "Inspection" || photo.Own != "" {
		t.Errorf("what belongs to a record: %+v %v", photo, err)
	}
	if open, err := c.Reach(resource(c, "Site")); open != nil || err != nil {
		t.Errorf("without visible: %+v %v", open, err)
	}
	// a place further away is missing as soon as one step on the way is
	c, err = inspectionWith(t, "    examples: [{ id: sht-door,", "    references: [{ name: home, resource: Site }]\n    examples: [{ id: sht-door,", "place: site, kind: sheetVersion.topic", "place: sheetVersion.sheet.home, kind: sheetVersion.topic")
	if err != nil {
		t.Fatal(err)
	}
	if r, err = c.Reach(resource(c, "Inspection")); err != nil || r.Nowhere != `("inspection"."sheet_version_id" IS NULL OR "inspection"."sheet_version_id" IN (SELECT "id" FROM "sheet_version" WHERE "sheet_id" IS NULL OR "sheet_id" IN (SELECT "id" FROM "sheet" WHERE "home_id" IS NULL)))` {
		t.Errorf("nowhere: %s %v", r.Nowhere, err)
	}
}

func TestReachRefuses(t *testing.T) {
	c, err := inspectionWith(t, "visible: { own: inspector, place: site, kind: sheetVersion.topic }", "visible: { as: last }",
		"      - { name: site, resource: Site, required: true }\n      - { name: inspector", "      - { name: last, resource: InspectionRound }\n      - { name: site, resource: Site, required: true }\n      - { name: inspector",
		"    release: { reason: Petugasnya tidak bisa mengerjakannya lagi., moved: true }\n    expires: { to: Expired, reason: Batas akhirnya lewat dan belum dikirim. }\n    checkers: { plan: { resource: InspectionPlan, of: sheet, place: site, until: endDate } }\n", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Reach(resource(c, "InspectionRound")); err == nil || !strings.Contains(err.Error(), "round in circles") {
		t.Errorf("each as visible as the other: %v", err)
	}
	_, err = buildDomain(t, `
domain: t
version: "1.0"
basePath: t/v1
access:
  login: { resource: Member, name: login, display: login }
  role: { resource: Role }
  grant: { resource: Grant, user: member, role: role }
  matrix: { resource: Right, role: role, feature: feature, columns: { read: canRead } }
  features: { f1: { read: [member] } }
  keep: [f1]
resources:
  - name: Member
    fields: [{ name: login, type: string, required: true, unique: true }]
  - { name: Role, fields: [{ name: name, type: string }] }
  - { name: Feature, fields: [{ name: name, type: string }] }
  - { name: Grant, fields: [{ name: note, type: string }], references: [{ name: member, resource: Member }, { name: role, resource: Role }] }
  - { name: Right, fields: [{ name: canRead, type: boolean }], references: [{ name: role, resource: Role }, { name: feature, resource: Feature }] }
`)
	if err == nil || !strings.Contains(err.Error(), "access.keep: the matrix has no column update") {
		t.Errorf("nobody can be kept who may update: %v", err)
	}
}

// What the service has to do by itself with a resource.
func TestOwnRules(t *testing.T) {
	c, err := inspectionWith(t)
	if err != nil {
		t.Fatal(err)
	}
	ins, version, person, region := resource(c, "Inspection"), resource(c, "SheetVersion"), resource(c, "Person"), resource(c, "Region")
	if c.DeletesWhile(ins) != "Not Started" || c.DeletesWhile(version) != "Draft" || c.DeletesWhile(region) != "" {
		t.Error("when a record can be deleted")
	}
	if f := c.FilledIn(ins); strings.Join(f.Times(), " ") != "opensAt dueAt closesAt" || c.FilledIn(version) != nil || c.Defines(version) != f {
		t.Error("the form of a record")
	}
	if len(ins.Conditional()) != 2 || len(ins.Numbered()) != 1 || len(ins.UniqueSent()) != 0 || len(person.UniqueSent()) != 1 {
		t.Error("references with a condition, numbers, unique texts")
	}
	if ins.PatchesHistory() || len(c.ActivePatched()) != 0 || c.SeedsAsPosted(region) || !c.SeedsAsPosted(resource(c, "InspectionAnswer")) {
		t.Error("what PATCH and the examples do")
	}
	if zone, err := c.Zone(); err != nil || zone != "Asia/Jakarta" {
		t.Error(zone, err)
	}
	// a status that is an ordinary attribute
	if c, err = inspectionWith(t, "{ name: status, type: string, required: true, managed: true, initial: active, enum: [active, inactive], labels: { active: Aktif, inactive: Nonaktif } }",
		"{ name: status, type: string, required: true, enum: [active, inactive] }", "from: [active], to: inactive, ask", "ask", "from: [inactive], to: active, set", "set", "timeZone: Asia/Jakarta", "timeZone: Asia/Jakata"); err != nil {
		t.Fatal(err)
	}
	if a := c.ActivePatched(); len(a) != 1 || a[0].Wire() != "status" {
		t.Errorf("active: %v", a)
	}
	if _, err := c.Zone(); err == nil {
		t.Error("a time zone there is not")
	}
}
