package gen

import (
	"strings"
	"testing"
)

// Answers and their files are for others once the round has been sent; nothing else waits.
func TestSent(t *testing.T) {
	c, err := inspectionWith(t)
	if err != nil {
		t.Fatal(err)
	}
	sent := `(SELECT "id" FROM "inspection_round" WHERE "submitted_at" IS NOT NULL)`
	answers := `(SELECT "id" FROM "inspection_answer" WHERE "inspection_round_id" IN ` + sent + `)`
	want := map[string]string{
		"InspectionAnswer":    `"inspection_answer"."inspection_round_id" IN ` + sent,
		"InspectionPhoto":     `"inspection_photo"."inspection_answer_id" IN ` + answers,
		"InspectionSignature": `"inspection_signature"."inspection_answer_id" IN ` + answers,
	}
	for _, r := range c.Resources {
		if got := c.Sent(r); got != want[r.Name] {
			t.Errorf("%s: %q", r.Name, got)
		}
	}
}

// What would only come out when somebody cannot send a form is refused here, with its place.
func TestFormRefuses(t *testing.T) {
	for _, c := range []struct{ name, old, new, want string }{
		{"no time of saving", "      saved: savedAt\n", "", "forms.fill.round.saved: it is needed"},
		{"files that cannot be taken away", ", removed: removedAt, by: signer", ", by: signer", "forms.fill.signature.removed: it is needed"},
		{"somebody who is no person", "at: decidedAt, by: reviewer, level", "at: decidedAt, by: inspectionRound, level", "forms.fill.decision.by: InspectionDecision.inspectionRound refers to InspectionRound, not to Person"},
		{"a record without a form", "{ name: sheetVersion, resource: SheetVersion, required: true,", "{ name: sheetVersion, resource: SheetVersion,", "forms.fill.definition.by: sheetVersion has to be required: true"},
		{"answers others can write", "visible: { as: inspectionRound }\n    operations: [list, retrieve]\n    events: []", "visible: { as: inspectionRound }\n    operations: [list, retrieve, update]\n    events: []", "forms.fill.answer.resource: only the form writes InspectionAnswer, so its operations can be list and retrieve"},
		{"a code that finds no room", "{ name: fieldCode, type: string, required: true, maxLength: 50 }\n      - { name: value, type: text }", "{ name: fieldCode, type: string, required: true, maxLength: 20 }\n      - { name: value, type: text }", "forms.fill.answer.field: fieldCode has room for 20 characters, but there can be 50"},
		{"a name that finds no room", "{ name: siteSnapshot, type: string, maxLength: 200 }", "{ name: siteSnapshot, type: string, maxLength: 100 }", "forms.fill.round.copy.siteSnapshot: siteSnapshot has room for 100 characters, but there can be 150"},
		{"a text of any length", "{ name: name, type: string, required: true, maxLength: 150 }\n      - { name: opens,", "{ name: name, type: text, required: true }\n      - { name: opens,", "siteSnapshot has room for 200 characters, but there can be any number"},
	} {
		if _, err := inspectionWith(t, c.old, c.new); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: got %v", c.name, err)
		}
	}
	// it can be meant, but hardly ever is
	c, err := inspectionWith(t, "required: true, where: { status: Published, sheet.status: active } }", "required: true }")
	if err != nil || len(c.Warnings) != 1 || !strings.Contains(c.Warnings[0], "where: { status: Published }") {
		t.Errorf("a form that still changes: %v %v", c, err)
	}
}
