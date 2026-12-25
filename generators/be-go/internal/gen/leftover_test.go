package gen

import (
	"slices"
	"strings"
	"testing"
)

// Which changes can leave somebody with work they cannot do, and what is asked of the database.
func TestLeftover(t *testing.T) {
	c, err := inspectionWith(t)
	if err != nil {
		t.Fatal(err)
	}
	var any, made []string
	for _, r := range c.Resources {
		if c.Frees(r, false) {
			any = append(any, r.Name)
		}
		if c.Frees(r, true) {
			made = append(made, r.Name)
		}
	}
	if got := strings.Join(any, " ") + " / " + strings.Join(made, " "); got != "Person RoleGrant RoleGrantTopic Placement / RoleGrantTopic Placement" {
		t.Errorf("changes that free work: %s", got)
	}
	f := c.Forms[0]
	if got := strings.Join(f.Undone(), ", "); got != "Not Started, In Progress, Changes Needed" {
		t.Errorf("undone: %s", got)
	}
	works := `"inspection"."site_id" IN (SELECT "w"."site_id" FROM "placement" AS w WHERE w."deleted_at" IS NULL AND "w"."site_id" IS NOT NULL AND "w"."person_id" = "inspection"."inspector_id"`
	staying := works + ` AND ("w"."end_date" IS NULL OR "w"."end_date" >= to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD')))`
	if got := f.Elsewhere("UTC"); got != works+") AND NOT ("+staying+")" {
		t.Errorf("elsewhere: %s", got)
	}
	if got := f.Lapsed(); got != `"inspection"."deleted_at" IS NULL AND "inspection"."status" IN ('Not Started', 'In Progress') AND "inspection"."closes_at" <= ? AND `+
		`NOT EXISTS (SELECT 1 FROM "inspection_round" AS r WHERE r."deleted_at" IS NULL AND "r"."inspection_id" = "inspection"."id" AND "r"."submitted_at" IS NOT NULL)` {
		t.Errorf("lapsed: %s", got)
	}
	at := c.CheckedAt(resource(c, "Inspection"))
	if at == nil || at.Refs[0].Wire != "site" || at.Refs[1].Wire != "sheetVersion" || at.Who.Wire != "inspector" {
		t.Errorf("where work is checked: %+v", at)
	}
	if at := c.CheckedAt(resource(c, "InspectionPlan")); at == nil || at.Refs[0].Wire != "site" || at.Refs[1].Wire != "sheet" || at.Who != nil {
		t.Errorf("where a plan is checked: %+v", at)
	}
	if !slices.Contains(c.Parts, PartLeft) || c.Security.Review.Period.HandOver != "handOver" {
		t.Errorf("parts %v, handed over by %q", c.Parts, c.Security.Review.Period.HandOver)
	}

	// without the keys nothing of it is there
	c, err = inspectionWith(t, "    release: { reason: Petugasnya tidak bisa mengerjakannya lagi., moved: true }\n    expires: { to: Expired, reason: Batas akhirnya lewat dan belum dikirim. }\n    checkers: { plan: { resource: InspectionPlan, of: sheet, place: site, until: endDate } }\n", "")
	if err != nil {
		t.Fatal(err)
	}
	if slices.Contains(c.Parts, PartLeft) || slices.ContainsFunc(c.Resources, func(r *Resource) bool { return c.Frees(r, false) || c.CheckedAt(r) != nil }) {
		t.Error("work is freed or checked although nobody asked for it")
	}
}

func TestLeftoverRefuses(t *testing.T) {
	const plan = "checkers: { plan: { resource: InspectionPlan, of: sheet, place: site, until: endDate } }"
	for _, x := range []struct{ name, old, new, want string }{
		{"work that is always somebody's", "{ name: inspector, resource: Person, where: { status: active } }", "{ name: inspector, resource: Person, required: true, where: { status: active } }", "forms.fill.release: inspector is required, so work cannot be nobody's"},
		{"nobody knows where people work", "from: startDate, until: endDate }\n\naudit:", "from: startDate }\n\naudit:", "forms.fill.release.moved: it needs access.review.work, with until"},
		{"an end nobody has set", "    closes: closesAt\n", "", "forms.fill.expires: it needs closes"},
		{"a status there is not", "expires: { to: Expired,", "expires: { to: Gone,", `forms.fill.expires.to: "Gone" is no status of Inspection`},
		{"over, and still filled in", "expires: { to: Expired,", "expires: { to: In Progress,", "forms.fill.expires.to: In Progress is a status in which it is still filled in"},
		{"a plan for something else", plan, "checkers: { plan: { resource: InspectionPlan, of: site, place: site } }", "forms.fill.checkers.plan.of: InspectionPlan.site refers to Site, not to Sheet"},
		{"a plan that is nowhere", plan, "checkers: { plan: { resource: InspectionPlan, of: sheet, place: sheet } }", "forms.fill.checkers.plan.place: InspectionPlan.sheet refers to Sheet, not to Site"},
		{"no definition in force", "        replaces: { by: sheet, to: Superseded }\n", "", "forms.fill.checkers.plan.of: it needs definition.publish.replaces"},
		{"another reviewer for a review that is closed", "{ name: handOver, label: Ganti peninjau, from: [open],", "{ name: handOver, label: Ganti peninjau,", "access.review.period: handOver asks for another reviewer, which is only possible from: [open]"},
	} {
		if _, err := inspectionWith(t, x.old, x.new); err == nil || !strings.Contains(err.Error(), x.want) {
			t.Errorf("%s: got %v", x.name, err)
		}
	}
}
