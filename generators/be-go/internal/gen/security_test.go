package gen

import (
	"maps"
	"slices"
	"strings"
	"testing"
)

// What a period of a review looks at, where people work, and what an item can say.
func TestReview(t *testing.T) {
	c, err := inspectionWith(t)
	if err != nil {
		t.Fatal(err)
	}
	r := c.Security.Review
	narrow := map[string]string{}
	for _, n := range r.Period.Narrow {
		narrow[n.Period.Wire] = "the grant itself"
		if n.IsPlace {
			narrow[n.Period.Wire] = "a place"
		} else if n.Place != nil {
			narrow[n.Period.Wire] = n.Place.Model.Class + " of a place"
		}
	}
	if narrow["region"] != "Region of a place" || narrow["site"] != "a place" || narrow["role"] != "the grant itself" {
		t.Errorf("narrow: %v", narrow)
	}
	if r.Item.Decide != "decide" || !r.Flags("role_not_relevant") {
		t.Errorf("item: %s", r.Item.Decide)
	}
	if got := c.Security.Matrix.Columns[1]; got.Label != "Lihat" || c.Security.Place.Forms[1].Label != "Semua lokasi di satu wilayah" {
		t.Errorf("words: %+v %+v", got, c.Security.Place.Forms[1])
	}
	day := `to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD')`
	if got := r.Work.Now("Asia/Jakarta"); got != `w."deleted_at" IS NULL AND ("w"."start_date" IS NULL OR "w"."start_date" <= `+day+`) AND ("w"."end_date" IS NULL OR "w"."end_date" >= `+day+`)` {
		t.Errorf("days: %s", got)
	}

	c, err = inspectionWith(t,
		"{ name: startDate, label: Mulai, type: date, required: true }", "{ name: startDate, label: Mulai, type: datetime, required: true }",
		"{ name: endDate, label: Sampai, type: date }", "{ name: endDate, label: Sampai, type: datetime }",
		"collections: [{ name: indicator, fields: [{ name: code, type: string, required: true, maxLength: 50 }] }]", "collections: [{ name: indicator, fields: [{ name: code, type: string, required: true, enum: [all_data_scope, no_login_activity] }] }]")
	if err != nil {
		t.Fatal(err)
	}
	r = c.Security.Review
	if got := r.Work.Now("UTC"); got != `w."deleted_at" IS NULL AND ("w"."start_date" IS NULL OR "w"."start_date" <= now()) AND ("w"."end_date" IS NULL OR "w"."end_date" > now())` {
		t.Errorf("moments: %s", got)
	}
	if !r.Flags("all_data_scope") || r.Flags("role_not_relevant") {
		t.Error("only the codes there are")
	}
}

func TestReviewRefuses(t *testing.T) {
	for _, x := range []struct{ name, old, new, want string }{
		{"a decision nobody is asked for", "ask: [decision, { name: note, optional: true }]", "ask: [decision]", "access.review.item: no action of AccessReviewItem asks for decision and note, so nobody could decide"},
		{"items anybody can make", "operations: [list, retrieve]\n    events: [AttributeValueChange]", "operations: [list, create, retrieve]\n    events: [AttributeValueChange]", "AccessReviewItem.operations: only the service writes these"},
		{"items somebody can copy", "      - { name: followUp, label: Catat tindak lanjut,", "      - { name: again, kind: copy }\n      - { name: followUp, label: Catat tindak lanjut,", "AccessReviewItem.actions: only the service writes these, so nobody can change or copy one"},
		{"a follow-up that cannot begin", "name: followUpStatus, type: string, enum: [pending, done]", "name: followUpStatus, type: string", "access.review.item.followUp: followUpStatus needs an enum"},
		{"work nobody knows about", "    work: { resource: Placement, user: person, place: site, from: startDate, until: endDate }\n", "", "access.review.item.work: it needs review.work"},
		{"work of something else", "user: person, place: site, from", "user: site, place: site, from", "access.review.work.user: Placement.site refers to Site, not to Person"},
		{"work since a text", "{ name: startDate, label: Mulai, type: date, required: true }", "{ name: startDate, label: Mulai, type: string, required: true }", "Inspection: contact.has: Placement.startDate has to be of type date or datetime"},
	} {
		if _, err := inspectionWith(t, x.old, x.new); err == nil || !strings.Contains(err.Error(), x.want) {
			t.Errorf("%s: got %v", x.name, err)
		}
	}
}

// Which rights are more than others, what a grant has to say, and whether a place can come
// under another one.
func TestGrants(t *testing.T) {
	c, err := inspectionWith(t)
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(c.Security.Strong(), " "); got != "person.activate person.create person.deactivate person.resetPassword person.update role.create role.update "+
		"roleGrant.create roleGrant.update roleGrantTopic.create roleGrantTopic.delete roleGrantTopic.move roleGrantTopic.repeat roleGrantTopic.update roleRight.create roleRight.delete roleRight.update" {
		t.Errorf("strong: %s", got)
	}
	needs := func(c *Component) string {
		var out []string
		given := c.GrantNeeds(resource(c, "RoleGrant"))
		for _, form := range slices.Sorted(maps.Keys(given)) {
			for _, a := range given[form] {
				out = append(out, form+" "+a.Wire())
			}
		}
		return strings.Join(out, ", ")
	}
	if got := needs(c); got != "everything reason, one_region region, one_site site" || c.GrantNeeds(resource(c, "Role")) != nil {
		t.Errorf("what a grant has to say: %s", got)
	}
	if !c.Relocatable(resource(c, "Site")) || c.Relocatable(resource(c, "Region")) {
		t.Error("places that can come under another grant")
	}

	// without a reason, and with places that are only named one by one
	c, err = inspectionWith(t, ", reason: reason }", " }", "one_region: { where: { region: region } }", "one_region: { is: site }")
	if err != nil {
		t.Fatal(err)
	}
	if got := needs(c); got != "one_region site, one_site site" || c.Relocatable(resource(c, "Site")) {
		t.Errorf("what a grant has to say: %s", got)
	}
	_, err = inspectionWith(t, "      everything: all\n", "", "enum: [one_site, one_region, everything], labels: { one_site: Satu lokasi, one_region: Semua lokasi di satu wilayah, everything: Semua lokasi }", "enum: [one_site, one_region]")
	if err == nil || !strings.Contains(err.Error(), "access.grant.reason: it is asked for grants of everything, and place has no form for that") {
		t.Errorf("a reason for nothing: %v", err)
	}
}

// What attributes, their values and those of the entries of a list are called.
func TestTerms(t *testing.T) {
	c, err := inspectionWith(t, "{ name: site, resource: Site, required: true, until: closedOn }", "{ name: site, label: Tempat, resource: Site, required: true, until: closedOn }")
	if err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{
		"Person":       "name=Nama login=Pengenal masuk photo=Foto status=(active=Aktif inactive=Nonaktif) statusReason=Alasan",
		"Inspection":   "name=Nomor letter=Surat tugas site=Tempat contact=Narahubung",
		"SheetVersion": "section=Bagian[code=Kode name=Nama] rule=[action=Aksi(hide=Sembunyikan require=Wajibkan show=Tampilkan)]",
		"Topic":        "",
	} {
		if got := inShort(resource(c, name).Root.Terms()); got != want {
			t.Errorf("%s: %s", name, got)
		}
	}
}

func inShort(terms []Term) string {
	var out []string
	for _, t := range terms {
		s := t.Wire + "=" + t.Label
		if len(t.Values) > 0 {
			var values []string
			for _, v := range slices.Sorted(maps.Keys(t.Values)) {
				values = append(values, v+"="+t.Values[v])
			}
			s += "(" + strings.Join(values, " ") + ")"
		}
		if len(t.Entries) > 0 {
			s += "[" + inShort(t.Entries) + "]"
		}
		out = append(out, s)
	}
	return strings.Join(out, " ")
}

// What GET …/actions looks at, besides the rights.
func TestOffers(t *testing.T) {
	c, err := inspectionWith(t)
	if err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{
		"Person":           `update: true; deactivate: !own && is("active"); activate: !own && is("inactive"); resetPassword: m.Status != nil && *m.Status == "active"`,
		"RoleGrantTopic":   `update: !own; delete: !own; move: !own; repeat: true`,
		"AccessReview":     `close: is("open") && undecided == nil; handOver: is("open")`,
		"AccessReviewItem": `decide: theirs && open; followUp: (theirs || left)`,
	} {
		var got []string
		for _, o := range c.Offers(resource(c, name)) {
			got = append(got, o.Action+": "+o.When)
		}
		if strings.Join(got, "; ") != want {
			t.Errorf("%s: %s", name, strings.Join(got, "; "))
		}
	}
	if m := resource(c, "Placement").Moved(); len(m) != 1 || m[0].Wire != "site" || len(resource(c, "Inspection").Moved()) != 0 || len(resource(c, "Inspection").Placing()) != 2 {
		t.Errorf("steps that move a record: %+v", m)
	}
	// whether somebody can sign in may be said by any attribute, and changed by what a step sets
	c, err = inspectionWith(t, "active: { status: active }", "active: { blocked: false }", "      - { name: statusReason, label: Alasan", "      - { name: blocked, type: boolean, managed: true, initial: false }\n      - { name: statusReason, label: Alasan",
		"to: active, set: { statusReason: null }", "to: active, set: { statusReason: null, blocked: false }")
	if err != nil {
		t.Fatal(err)
	}
	person := resource(c, "Person")
	if c.switches(person.Action("deactivate")) || !c.switches(person.Action("activate")) {
		t.Error("steps that change whether somebody can sign in")
	}
}
