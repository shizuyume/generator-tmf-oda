package gen

import (
	"cmp"
	"encoding/json"
	"flag"
	"os"
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/domain"
)

var update = flag.Bool("update", false, "record the file the portal generator compares with")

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
	if got := strings.Join(c.Parts, " "); got != "access audit choice files forms leftover numbers review" {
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
// A list of what happened to records that are limited has to be limited as well.
func TestAppTellsOfWhatIsHidden(t *testing.T) {
	c, err := inspectionWith(t, "    visible: { as: inspection }\n    operations: [list, retrieve]\n    events: []\n  - name: AuditEntry", "    operations: [list, retrieve]\n    events: []\n  - name: AuditEntry")
	if err != nil || len(c.Warnings) != 1 || !strings.Contains(c.Warnings[0], "InspectionHistory: ") || !strings.Contains(c.Warnings[0], "visible: { as: inspection }") {
		t.Errorf("a history everybody sees: %v %v", c, err)
	}
}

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
		{"kinds without places", "place: site, kind: sheetVersion.topic }", "kind: sheetVersion.topic }", "Inspection.visible: kind: it narrows the places a grant is for, so it needs place"},
		{"a rule about other records than the copy", "once: { status: Draft, by: sheet }", "once: { status: Published, by: sheet }", "SheetVersion: actions.newVersion: once: a copy does not get the status Published, neither by set nor by to"},
		{"a reason that is no text", ", reason: reason }", ", reason: startDate }", "access.grant.reason: RoleGrant.startDate has to be string"},
		{"an entry without what the rules read", "{ name: mimeType, type: string, required: true, maxLength: 100 }", "{ name: mime, type: string }", "forms.fill.definition.lists.files: the entries of fileType need mimeType"},
		{"a condition no value can meet", "where: { status: Published, sheet", "where: { status: Ready, sheet", `sheetVersion.where.status: "Ready" is not one of Draft, Published, Superseded`},
		{"a condition with another kind of record", "where: { site: { same: site } }", "where: { site: { same: sheetVersion } }", "Inspection: room.where.site: site and sheetVersion do not lead to records of the same resource"},
		{"a condition with itself", "where: { site: { same: site } }", "where: { site: { same: room.site } }", "Inspection: room.where.site: room cannot be compared with itself"},
		{"a condition with nothing", "where: { site: { same: site } }", "where: { site: { same: place } }", "Inspection: room.where.site.same: Inspection has no attribute place"},
		{"a condition on a field of something else", "where: { site: { same: site } }", "where: { site.name: { same: site } }", "Inspection: room.where.site.name: site.name and site do not lead to records of the same resource"},
		{"an end that is no day", "until: closedOn }", "until: name }", "Inspection: site: Site.name has to be of type date or datetime"},
		{"somebody nobody refers to", "has: { resource: Placement, by: person,", "has: { resource: Placement, by: site,", "Inspection: contact.has.by: Placement.site refers to Site, not to Person"},
		{"now for a text", "to: closed, set: { closedAt: now } }", "to: closed, set: { name: now } }", "AccessReview: actions.close: set.name: now needs an attribute of type datetime"},
		{"a file of any kind", "type: file, accept: [image/jpeg, image/png]", "type: file", "Person: photo: a file needs accept"},
		{"a file that is asked for", "to: inactive, ask: [statusReason]", "to: inactive, ask: [photo]", "Person: actions.deactivate: ask: photo is a file, which has an address of its own"},
		{"a step the form has already", "      - { name: cancel, label: Batalkan", "      - { name: submit, label: Kirim }\n      - { name: cancel, label: Batalkan", "Inspection.actions.submit: the service has a step of this name itself"},
		{"a log anybody can write", "{ name: newValue, type: text }] }]\n    operations: [list, retrieve]", "{ name: newValue, type: text }] }]", "AuditEntry.operations: only the service writes these"},
		{"a log somebody can change", "    references: [{ name: actor, resource: Person }]\n    collections:", "    actions: [{ name: tidy, set: { reason: null } }]\n    references: [{ name: actor, resource: Person }]\n    collections:", "AuditEntry.actions: only the service writes these, so nobody can change or copy one"},
		{"a history anybody can write", "visible: { as: inspection }\n    operations: [list, retrieve]\n    events: []\n  - name: AuditEntry", "visible: { as: inspection }\n    events: []\n  - name: AuditEntry", "InspectionHistory.operations: only the service writes these"},
		{"a history that keeps something else", "copy: { inspector: inspector } }", "copy: { site: inspector } }", "Inspection: history: copy: site and inspector are not of the same kind"},
		{"an address the service needs itself", "  - name: Topic\n", "  - name: Door\n    path: access\n    fields: [{ name: name, type: string }]\n  - name: Topic\n", "Door: the address /access is needed by the service itself"},
		{"a site that makes records", "{ name: site, resource: Site, required: true, until: closedOn }", "{ name: site, resource: Site, required: true, initial: me }", "Inspection.site: initial: me needs a reference to the resource access.login names"},
		{"somebody only the service writes, asked of the request", "{ name: publishedBy, resource: Person, managed: true }", "{ name: publishedBy, resource: Person, managed: true, initial: me }", "SheetVersion: publishedBy: initial is for what a request can say"},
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

// The portal generator reads the same definition (generators/shared/ir/domain.mjs). What
// it relies on is written down here, and its own gate compares with that: the
// collections, what can be sent to them, what they answer, and what can be done.
func TestWhatPortalsRelyOn(t *testing.T) {
	text, err := os.ReadFile(inspection)
	if err != nil {
		t.Fatal(err)
	}
	c, err := buildDomain(t, string(text))
	if err != nil {
		t.Fatal(err)
	}
	type attribute struct {
		Name     string   `json:"name"`
		Type     string   `json:"type"`
		Max      int      `json:"maxLength,omitempty"`
		Values   []string `json:"values,omitempty"`
		Required bool     `json:"required,omitempty"`
	}
	attributes := func(m *Model) (out []attribute) {
		for _, f := range m.WireFields() {
			if strings.HasPrefix(f.Wire, "@") || (f.Wire == "id" && m.Kind != "root") {
				continue
			}
			out = append(out, attribute{f.Wire, cmp.Or(f.Format, f.WireType()), f.MaxLength(), f.Enum, f.Required})
		}
		return out
	}
	type collection struct {
		Actions    []string               `json:"actions"`
		Create     []string               `json:"create,omitempty"`
		Update     []string               `json:"update,omitempty"`
		Attributes []attribute            `json:"attributes"`
		References map[string]string      `json:"references,omitempty"` // "!" = required
		Lists      map[string][]attribute `json:"lists,omitempty"`
		Choices    map[string][]string    `json:"choices,omitempty"` // what the service is asked for, and what it depends on
	}
	sorted := func(on bool, names []string) []string {
		if on && names == nil {
			return []string{"*"}
		}
		if !on {
			return nil
		}
		return slices.Sorted(slices.Values(names))
	}
	api := map[string]collection{}
	for _, r := range c.Resources {
		out := collection{Actions: c.ActionsOf(r), Create: sorted(r.Ops.Create, r.CreateProps), Update: sorted(r.Ops.Update, r.UpdateProps),
			Attributes: attributes(r.Root), References: map[string]string{}, Lists: map[string][]attribute{}, Choices: map[string][]string{}}
		for _, ref := range r.Root.Refs {
			out.References[ref.Wire] = ref.TargetSegment
			if ref.Required {
				out.References[ref.Wire] += "!"
			}
		}
		for _, l := range r.Root.Children {
			out.Lists[l.Wire] = attributes(l.Model)
		}
		for _, p := range c.PicksOf(r) {
			// values the record has itself are no question: they are in the filter of a list
			if p.Placed || p.Able != "" || strings.Contains(p.Itself.SQL+p.Beside.SQL, "(") {
				out.Choices[p.Wire] = append([]string{}, p.DependsOn(r)...)
			}
		}
		api[r.Segment] = out
	}
	got, err := json.MarshalIndent(map[string]any{"basePath": c.BasePath, "collections": api}, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	file := strings.TrimSuffix(inspection, ".domain.yaml") + ".api.json"
	if *update {
		if err := os.WriteFile(file, append(got, '\n'), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	want, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if strings.ReplaceAll(string(want), "\r\n", "\n") != string(got)+"\n" {
		t.Errorf("%s is no longer true: look at the change, run go test ./internal/gen -run Portals -update, and make the portal generator agree", file)
	}
}
