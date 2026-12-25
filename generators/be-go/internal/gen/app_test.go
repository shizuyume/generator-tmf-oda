package gen

import (
	"os"
	"strings"
	"testing"

	"tmfoda/internal/domain"
)

const inspection = "../domain/testdata/inspection.domain.yaml"

func buildDomain(t *testing.T, text string) (*Component, error) {
	t.Helper()
	def, err := domain.Parse([]byte(text))
	if err != nil {
		return nil, err
	}
	doc, err := def.Document()
	if err != nil {
		return nil, err
	}
	return Build(doc)
}

func TestApp(t *testing.T) {
	text, err := os.ReadFile(inspection)
	if err != nil {
		t.Fatal(err)
	}
	c, err := buildDomain(t, string(text))
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Warnings) > 0 {
		t.Errorf("warnings: %v", c.Warnings)
	}
	if got := strings.Join(c.Parts, " "); got != "access audit files forms numbers review" {
		t.Errorf("parts: %s", got)
	}
	s := c.Security
	if s.User.Res.Name != "Person" || s.Matrix.Button.Wire != "action" || len(s.Matrix.Columns) != 5 || len(s.Place.Forms) != 3 || s.Narrow.ToRes.Name != "Topic" {
		t.Errorf("security: %+v", s)
	}
	for _, f := range s.Features {
		if f.ID == "ftr-work" && (strings.Join(f.Offered(), " ") != "read update" || len(f.Rights) != 4) {
			t.Errorf("ftr-work: %v %+v", f.Offered(), f.Rights)
		}
		if f.ID == "ftr-people" && (len(f.Buttons) != 3 || f.Buttons[0].Label != "Buat kata sandi sementara" || f.Buttons[1].Name() != "person.activate") {
			t.Errorf("ftr-people: %+v", f.Buttons)
		}
	}
	var ins *Resource
	for _, r := range c.Resources {
		if r.Name == "Inspection" {
			ins = r
		}
	}
	v := ins.Visible
	if len(v.Kind.Hops) != 2 || v.Kind.Hops[1] != (Hop{Table: "sheet_version", Column: "topic_id", Target: s.Narrow.ToRes.Root}) || v.Own.Hops[0].Column != "inspector_id" {
		t.Errorf("visible: %+v", v)
	}
	if strings.Contains(strings.Join(ins.CreateProps, " "), "status") || !strings.Contains(strings.Join(ins.SeedProps, " "), "status") || ins.Root.WireField("name").Required {
		t.Errorf("managed attributes can be sent: %v", ins.CreateProps)
	}
	if a := ins.Action("cancel"); a.To != "Cancelled" || a.Ask[0].Wire() != "cancelReason" || ins.History.Copy[0].To.Wire() != "inspector" {
		t.Errorf("cancel: %+v", a)
	}
	f := c.Forms[0]
	if f.Decision == nil || f.Round.Copy[1].From.Field.Wire != "name" || f.Definition.Activate.Wire != "sheet" || len(f.ActionNames()) != 5 {
		t.Errorf("form: %+v", f)
	}
}

// What a definition gets wrong is said with its place; nothing is generated.
func TestAppRefuses(t *testing.T) {
	data, err := os.ReadFile(inspection)
	if err != nil {
		t.Fatal(err)
	}
	text := strings.ReplaceAll(string(data), "\r\n", "\n")
	for _, c := range []struct{ name, old, new, want string }{
		{"a login that is not unique", "name: login, label: Pengenal masuk, type: string, required: true, maxLength: 100, unique: true", "name: login, type: string, required: true", "access.login.name: login has to be unique: true"},
		{"an attribute there is not", "reach: reach }", "reach: nowhere }", "access.role.reach: Role has no attribute nowhere"},
		{"a collection there is not", "ftr-audit: { read: [auditEntry] }", "ftr-audit: { read: [audits] }", "access.features.ftr-audit.read: there is no collection audits"},
		{"an action there is not", "person.activate, person.deactivate] }", "person.activate, person.fire] }", "features.ftr-people.buttons: person has no action fire"},
		{"an operation there is not", "ftr-audit: { read: [auditEntry] }", "ftr-audit: { update: [auditEntry] }", "auditEntry has no such operation"},
		{"a reference to something else", "user: person, role: role", "user: site, role: role", "access.grant.user: RoleGrant.site refers to Site, not to Person"},
		{"a grant nobody can explain", "      everything: all\n", "", "access.place.forms: what does everything reach?"},
		{"a status that can be sent", "status, type: string, required: true, managed: true, initial: Not Started", "status, type: string, required: true, initial: Not Started", "it changes status, which has to be managed: true"},
		{"a status there is not", "to: Cancelled, ask", "to: Gone, ask", `Inspection: actions.cancel: from, to: "Gone" is no status of Inspection`},
		{"managed, but never written", "required: true, managed: true, initial: Draft", "required: true, managed: true", "SheetVersion: status: it is required and managed, so it needs initial or autoNumber"},
		{"a path into nothing", "kind: sheetVersion.topic }", "kind: sheetVersion.sheet }", "Inspection.visible: kind: sheetVersion.sheet does not lead to the resource access.narrow.to names"},
		{"an entry without what the rules read", "{ name: mimeType, type: string, required: true, maxLength: 100 }", "{ name: mime, type: string }", "forms.fill.definition.lists.files: the entries of fileType need mimeType"},
		{"a condition no value can meet", "where: { status: Published }", "where: { status: Ready }", `sheetVersion.where.status: "Ready" is not one of Draft, Published, Superseded`},
		{"now for a text", "set: { closedAt: now } }]\n  - name: AccessReviewItem", "set: { name: now } }]\n  - name: AccessReviewItem", "AccessReview: actions.close: set.name: now needs a date or a time"},
		{"a file of any kind", "type: file, accept: [image/jpeg, image/png]", "type: file", "Person: photo: a file needs accept"},
		{"a word nobody knows", "visible: { own: inspector", "visible: { mine: inspector", "invalid domain definition"},
	} {
		if strings.Count(text, c.old) == 0 {
			t.Fatalf("%s: the test domain no longer has %q", c.name, c.old)
		}
		if _, err := buildDomain(t, strings.Replace(text, c.old, c.new, 1)); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: got %v", c.name, err)
		}
	}
}

// A rule about a page nobody has would promise what the database does not keep.
func TestUniqueOfUnknownPage(t *testing.T) {
	text, _ := os.ReadFile(inspection)
	c, err := buildDomain(t, string(text))
	if err != nil {
		t.Fatal(err)
	}
	if err := c.ApplyUnique(map[string][]string{"sheet": {"name"}, "produk": {"name"}}); err == nil || !strings.Contains(err.Error(), "no resource for produk") {
		t.Errorf("got %v", err)
	}
}

// Samples have to be accepted: an hour is an hour, and a short column gets a short
// text.
func TestSamplesFit(t *testing.T) {
	c, err := buildDomain(t, `
domain: t
version: "1.0"
basePath: t/v1
resources:
  - name: Slot
    fields:
      - { name: code, type: string, required: true, maxLength: 5 }
      - { name: starts, type: time, required: true }
      - { name: since, type: date, required: true }
      - { name: title, type: string }
`)
	if err != nil {
		t.Fatal(err)
	}
	r := c.Resources[0]
	if got := r.SamplePayload(); got != `{"code":"sampl","since":"2024-01-31","starts":"06:00"}` {
		t.Errorf("sample: %s", got)
	}
	if f := r.SampleText(); f == nil || f.Wire != "title" {
		t.Errorf("text to change: %+v", f)
	}
}
