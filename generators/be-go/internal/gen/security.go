package gen

import (
	"cmp"
	"fmt"
	"maps"
	"slices"
	"strings"

	"tmfoda/internal/ir"
)

// Security is who may sign in and what they may do, kept in the tables of the API
// (docs/app-contract.md, 1.3).
type Security struct {
	User struct {
		Res            *Resource
		Login, Display *Field
		Photo          *Field // may be nil
		Active         []Cond
	}
	Role struct {
		Res    *Resource
		Active []Cond
		Reach  *Field // own, scoped or all; may be nil
	}
	Grant struct {
		Res         *Resource
		User, Role  *Ref
		From, Until *Field // may be nil
		Reason      *Field // why, of a grant for everything; may be nil
	}
	Matrix struct {
		Res           *Resource
		Role, Feature *Ref
		FeatureRes    *Resource
		Columns       []Column
		Buttons       *Child // may be nil
		Button        *Field // the action in an entry of Buttons
		Group         *Field // of FeatureRes; may be nil
	}
	Features []Feature
	Place    *Place
	Narrow   *Narrow
	Keep     []string // features somebody must always be able to update
	Review   *Review
}

// Column is a column of the matrix: create, read, update, delete, approve, export.
type Column struct {
	Name, Label string
	Field       *Field
}

// Right is what a column of the matrix, or a button, gives: actions of one
// collection, as the last part of a permission.
type Right struct {
	Column  string // empty for a button
	Segment string
	Actions []string
}

// Button is an action that is allowed by itself.
type Button struct {
	Segment, Action string
	Label           string
}

// Name is how the matrix stores it: "<collection>.<action>".
func (b Button) Name() string { return b.Segment + "." + b.Action }

// Feature is a row of the matrix.
type Feature struct {
	ID      string
	Rights  []Right
	Buttons []Button
}

// Strong are the rights with which somebody can change what others may do: whatever the
// features of keep give, except looking.
func (s *Security) Strong() []string {
	var out []string
	for _, f := range s.Features {
		if !slices.Contains(s.Keep, f.ID) {
			continue
		}
		for _, r := range f.Rights {
			for _, a := range r.Actions {
				if r.Column != "read" && r.Column != "export" {
					out = append(out, r.Segment+"."+a)
				}
			}
		}
		for _, b := range f.Buttons {
			out = append(out, b.Name())
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}

// Offered are the columns that mean something for the feature, in the order of the
// matrix.
func (f Feature) Offered() []string {
	var out []string
	for _, c := range columnNames {
		if slices.ContainsFunc(f.Rights, func(r Right) bool { return r.Column == c }) {
			out = append(out, c)
		}
	}
	return out
}

// Place is how far a grant reaches: over records that refer to one of these places.
type Place struct {
	Res   *Resource
	When  *Field // of the grant: which form it has
	Forms []PlaceForm
}

// PlaceForm is one way to say how far: everything, one place, or the places whose
// attributes are those of the grant.
type PlaceForm struct {
	Value string // of When
	Label string // what that is called; may be empty
	All   bool
	Is    *Ref // of the grant
	Where []PlaceMatch
}

// PlaceMatch compares a reference of the place with one of the grant.
type PlaceMatch struct{ Place, Grant *Ref }

// Relocatable reports whether the records of r are places that can come under another grant:
// what they refer to says which ones are for them.
func (c *Component) Relocatable(r *Resource) bool {
	s := c.Security
	return s != nil && s.Place != nil && s.Place.Res == r && slices.ContainsFunc(s.Place.Forms, func(f PlaceForm) bool { return f.Where != nil })
}

// GrantNeeds is what a record of r has to say when it is a grant, by the form it has: for
// which place it is, or why for all of them.
func (c *Component) GrantNeeds(r *Resource) map[string][]Attr {
	s := c.Security
	if s == nil || s.Place == nil || s.Grant.Res != r {
		return nil
	}
	out := map[string][]Attr{}
	for _, f := range s.Place.Forms {
		if f.All && s.Grant.Reason != nil {
			out[f.Value] = []Attr{{Field: s.Grant.Reason}}
		}
		if f.Is != nil {
			out[f.Value] = []Attr{{Ref: f.Is}}
		}
		for _, m := range f.Where {
			out[f.Value] = append(out[f.Value], Attr{Ref: m.Grant})
		}
	}
	return out
}

// Narrow limits a grant to some records of ToRes; without a row it is not limited.
type Narrow struct {
	Res       *Resource
	Grant, To *Ref
	ToRes     *Resource
}

// Reach says in SQL how a grant reaches the records of a resource, with ? for what the
// grant is about. "" = no grant reaches a record that way.
type Reach struct {
	// Of is the resource whose record counts for this one, if there is one (visible: as).
	// Its conditions come between Via and a closing bracket, and there are no others.
	Of      *Resource
	Via     string
	Own     string // ?: the person
	Kind    string // ?: the kinds of a grant that covers everywhere
	Nowhere string // the record has no place; "" when it is nobody's own either
	Forms   []ReachForm
}

// ReachForm is a way a grant can say which places it covers, other than everywhere.
type ReachForm struct {
	Value  string
	Places string // ?: the places of grants
	Both   string // VALUES ?: the places of grants, each with a kind; "" = records have no kind
}

// Reach follows visible of r, from record to record; nil = a grant reaches all of them.
func (c *Component) Reach(r *Resource) (*Reach, error) {
	if r.Visible == nil {
		return nil, nil
	}
	out := &Reach{}
	for seen := []*Resource{r}; r.Visible.As != nil; seen = append(seen, r) {
		from := ident(r.Root.Table, r.Visible.As.FK.Column)
		if r = r.Visible.AsResource; slices.Contains(seen, r) {
			return nil, fmt.Errorf("%s.visible: as leads round in circles", r.Name)
		}
		table, id := ident(r.Root.Table), ident(r.Root.Table, "id")
		if out.Via == "" {
			out.Via = from + " IN (SELECT " + id + " FROM " + table
		} else {
			out.Via += " JOIN " + table + " ON " + id + " = " + from
		}
	}
	if out.Via != "" {
		out.Of, out.Via = r, out.Via+" WHERE "
		return out, nil
	}
	v := r.Visible
	out.Own, out.Kind = v.Own.in("?"), v.Kind.in("?")
	if v.Place == nil {
		return out, nil
	}
	if v.Own != nil {
		out.Nowhere = v.Place.none()
	}
	table := ident(c.Security.Place.Res.Root.Table)
	for _, f := range c.Security.Place.Forms {
		if f.All {
			continue
		}
		form := ReachForm{Value: f.Value, Places: v.Place.in("?")}
		var same []string // what a place has in common with the grant
		for _, m := range f.Where {
			same = append(same, ident(m.Place.FK.Column))
		}
		if f.Is == nil {
			form.Places = v.Place.in(`(SELECT "id" FROM ` + table + " WHERE (" + strings.Join(same, ", ") + ") IN ?)")
		}
		if v.Kind != nil {
			// The grants with their places and kinds, next to the records on the way to both.
			// The database either looks them up for each record or makes one list of them.
			from, where := []string{""}, []string{}
			end := func(name string, p *Path) string {
				at := ident(p.Hops[0].Table, p.Hops[0].Column)
				for i, h := range p.Hops[1:] {
					next := fmt.Sprintf("_%s%d", name, i+1)
					from, where = append(from, ident(h.Table)+" AS "+ident(next)), append(where, ident(next, "id")+" = "+at)
					at = ident(next, h.Column)
				}
				return at
			}
			where = append(where, end("kind", v.Kind)+` = "_grant"."kind"`)
			place := end("place", v.Place)
			if f.Is != nil {
				same, where = []string{`"place"`}, append(where, place+` = "_grant"."place"`)
			} else {
				from, where = append(from, table+` AS "_place"`), append(where, `"_place"."id" = `+place)
				for _, column := range same {
					where = append(where, `"_place".`+column+` = "_grant".`+column)
				}
			}
			from[0] = `(VALUES ?) AS "_grant" (` + strings.Join(same, ", ") + `, "kind")`
			form.Both = "EXISTS (SELECT 1 FROM " + strings.Join(from, ", ") + " WHERE " + strings.Join(where, " AND ") + ")"
		}
		out.Forms = append(out.Forms, form)
	}
	return out, nil
}

// in is the condition that a path ends at one of the ids in an SQL list.
func (p *Path) in(list string) string {
	if p == nil {
		return ""
	}
	for _, h := range slices.Backward(p.Hops[1:]) {
		list = `(SELECT "id" FROM ` + ident(h.Table) + " WHERE " + ident(h.Column) + " IN " + list + ")"
	}
	return ident(p.Hops[0].Table, p.Hops[0].Column) + " IN " + list
}

// none is the condition that a path does not get to its end, because one of the references on
// the way is empty.
func (p *Path) none() string {
	cond := ""
	for i, h := range slices.Backward(p.Hops) {
		at := ident(h.Column)
		if i == 0 {
			at = ident(h.Table, h.Column)
		}
		if cond != "" {
			cond = " OR " + at + ` IN (SELECT "id" FROM ` + ident(p.Hops[i+1].Table) + " WHERE " + cond + ")"
		}
		cond = at + " IS NULL" + cond
	}
	if len(p.Hops) > 1 {
		return "(" + cond + ")"
	}
	return cond
}

// ident quotes the parts of an SQL name.
func ident(parts ...string) string { return `"` + strings.Join(parts, `"."`) + `"` }

// Review is the periodic review of all grants.
type Review struct {
	Period struct {
		Res              *Resource
		Open, Closed     string
		ClosedAt         *Field // may be nil
		Reviewer, Second *Ref   // Second may be nil
		Narrow           []Narrowing
		HandOver         string // the action that asks for another Reviewer; empty = there is none
	}
	Item struct {
		Res                       *Resource
		Period, Grant, Reviewer   *Ref
		Decide                    string // the action that asks for Decision
		Decision, Note            *Field
		Undecided, Fine           string
		DecidedAt                 *Field
		Person                    *Field // whose grant it was, by name; may be nil
		Role, Rights, Place, Work *Field // what the grant was like; may be nil
		FollowUp, FollowUpNote    *Field // may be nil
		Indicators                *Child // may be nil
		Indicator                 *Field
	}
	Work *Work // may be nil
}

// Narrowing is something a period can name to look at some grants only: at those that name
// it as well or, when it says where, at those that cover such a place.
type Narrowing struct {
	Period, Grant *Ref
	IsPlace       bool // it is a place itself
	Place         *Ref // … or what places refer to; nil = it does not say where
}

// Work is where people work.
type Work struct {
	Res         *Resource
	User, Place *Ref
	From, Until *Field // a moment, or a day that counts as a whole; may be nil
}

// Now is the condition, in SQL, that a row w is about this moment. Its days are those of zone.
func (w *Work) Now(zone string) string {
	return strings.Join(append([]string{`w."deleted_at" IS NULL`}, counts("w", zone, w.From, w.Until)...), " AND ")
}

// counts are the conditions, in SQL, that a row of table is about this moment by what it
// says itself: from when, and until when. An empty one does not limit it.
func counts(table, zone string, from, until *Field) (out []string) {
	for _, x := range []struct {
		at          *Field
		moment, day string
	}{{from, "<=", "<="}, {until, ">", ">="}} {
		if x.at == nil {
			continue
		}
		column, is := ident(table, x.at.Column), x.moment+" now()"
		if x.at.Format == "date" {
			is = x.day + " to_char(now() AT TIME ZONE " + sqlString(zone) + ", 'YYYY-MM-DD')"
		}
		out = append(out, "("+column+" IS NULL OR "+column+" "+is+")")
	}
	return out
}

// Flags reports whether the items of a review can have an indicator.
func (r *Review) Flags(code string) bool {
	return r.Item.Indicators != nil && (len(r.Item.Indicator.Enum) == 0 || slices.Contains(r.Item.Indicator.Enum, code))
}

var columnNames = []string{"create", "read", "update", "delete", "approve", "export"}

// columnLabels is what they are called when the definition does not say, as in the portal
// (src/access/text.ts of the reference app).
var columnLabels = map[string]map[string]string{
	"en": {"create": "Create", "read": "View", "update": "Edit", "delete": "Delete", "approve": "Approve", "export": "Export"},
	"id": {"create": "Buat", "read": "Lihat", "update": "Ubah", "delete": "Hapus", "approve": "Setujui", "export": "Ekspor"},
}

func (r *resolver) access(a *ir.Access) error {
	if a == nil {
		return nil
	}
	s := &Security{}
	r.c.Security = s
	r.c.addPart(PartAccess)
	var err error

	if s.User.Res, err = r.res("login.resource", a.Login.Resource); err != nil {
		return err
	}
	g := &getter{r: r, m: s.User.Res.Root}
	s.User.Login, s.User.Display = g.field("login.name", a.Login.Name, TString), g.field("login.display", a.Login.Display, TString)
	s.User.Photo = g.field("login.photo", a.Login.Photo, TString)
	if g.fail != nil {
		return g.fail
	}
	if s.User.Photo != nil && s.User.Photo.File == nil {
		return fmt.Errorf("login.photo: %s has to be of type file", a.Login.Photo)
	}
	if !slices.Contains(s.User.Res.Root.Unique, s.User.Login) {
		return fmt.Errorf("login.name: %s has to be unique: true", a.Login.Name)
	}
	if s.User.Active, err = r.conditions("login.active", s.User.Res.Root, a.Login.Active); err != nil {
		return err
	}

	if s.Role.Res, err = r.res("role.resource", a.Role.Resource); err != nil {
		return err
	}
	if s.Role.Active, err = r.conditions("role.active", s.Role.Res.Root, a.Role.Active); err != nil {
		return err
	}
	if s.Role.Reach, err = r.field("role.reach", s.Role.Res.Root, a.Role.Reach, TString); err != nil {
		return err
	}
	if f := s.Role.Reach; f != nil {
		for _, v := range f.Enum {
			if !slices.Contains([]string{"own", "scoped", "all"}, v) {
				return fmt.Errorf("role.reach: %s may only be own, scoped or all, not %s", f.Wire, v)
			}
		}
	}

	if s.Grant.Res, err = r.res("grant.resource", a.Grant.Resource); err != nil {
		return err
	}
	g = &getter{r: r, m: s.Grant.Res.Root}
	s.Grant.User, s.Grant.Role = g.ref("grant.user", a.Grant.User, s.User.Res), g.ref("grant.role", a.Grant.Role, s.Role.Res)
	s.Grant.From, s.Grant.Until = g.field("grant.from", a.Grant.From, TTime), g.field("grant.until", a.Grant.Until, TTime)
	s.Grant.Reason = g.field("grant.reason", a.Grant.Reason, TString)
	if g.fail != nil {
		return g.fail
	}

	if s.Matrix.Res, err = r.res("matrix.resource", a.Matrix.Resource); err != nil {
		return err
	}
	g = &getter{r: r, m: s.Matrix.Res.Root}
	s.Matrix.Role, s.Matrix.Feature = g.ref("matrix.role", a.Matrix.Role, s.Role.Res), g.ref("matrix.feature", a.Matrix.Feature, nil)
	for _, name := range columnNames {
		if f := g.field("matrix.columns."+name, a.Matrix.Columns[name], TBool); f != nil {
			s.Matrix.Columns = append(s.Matrix.Columns, Column{Name: name, Label: cmp.Or(f.Label, columnLabels[r.c.Language][name]), Field: f})
		}
	}
	if b := a.Matrix.Buttons; b != nil {
		if s.Matrix.Buttons = g.list("matrix.buttons.list", b.List); s.Matrix.Buttons != nil {
			s.Matrix.Button = (&getter{r: r, m: s.Matrix.Buttons.Model, err: &g.fail}).field("matrix.buttons.action", b.Action, TString)
		}
	}
	if g.fail != nil {
		return g.fail
	}
	for _, x := range r.c.Resources {
		if x.Root == s.Matrix.Feature.Model {
			s.Matrix.FeatureRes = x
		}
	}
	if s.Matrix.Group, err = r.field("matrix.group", s.Matrix.Feature.Model, a.Matrix.Group, TString); err != nil {
		return err
	}

	for _, id := range slices.Sorted(maps.Keys(a.Features)) {
		f, err := r.feature(id, a.Features[id])
		if err != nil {
			return err
		}
		s.Features = append(s.Features, f)
	}
	for _, id := range a.Keep {
		if a.Features[id] == nil {
			return fmt.Errorf("keep: there is no feature %s", id)
		}
	}
	if len(a.Keep) > 0 && !slices.ContainsFunc(s.Matrix.Columns, func(c Column) bool { return c.Name == "update" }) {
		return fmt.Errorf("keep: the matrix has no column update")
	}
	s.Keep = a.Keep
	r.unreachable(s)

	if err := r.reach(s, a); err != nil {
		return err
	}
	if s.Grant.Reason != nil && (s.Place == nil || !slices.ContainsFunc(s.Place.Forms, func(f PlaceForm) bool { return f.All })) {
		return fmt.Errorf("grant.reason: it is asked for grants of everything, and place has no form for that")
	}
	return r.review(s, a)
}

// feature sorts out what each column of a row gives.
func (r *resolver) feature(id string, given map[string][]string) (Feature, error) {
	f := Feature{ID: id}
	bad := func(column, format string, a ...any) error {
		return fmt.Errorf("features.%s.%s: %s", id, column, fmt.Sprintf(format, a...))
	}
	offered := func(column string) bool {
		return slices.ContainsFunc(r.c.Security.Matrix.Columns, func(c Column) bool { return c.Name == column })
	}
	for _, column := range slices.Sorted(maps.Keys(given)) {
		if column != "all" && column != "buttons" && !offered(column) {
			return f, bad(column, "the matrix has no such column")
		}
		for _, target := range given[column] {
			segment, action, isAction := strings.Cut(target, ".")
			res := r.bySegment[segment]
			if res == nil {
				return f, bad(column, "there is no collection %s", segment)
			}
			if isAction {
				label, ok := r.actionLabel(res, action)
				switch {
				case !ok:
					return f, bad(column, "%s has no action %s", segment, action)
				case column == "all":
					return f, bad(column, "%s: an action belongs to one column, or to buttons", target)
				case column == "buttons":
					button := r.c.Security.Matrix.Button
					if button == nil {
						return f, bad(column, "it needs matrix.buttons")
					}
					// the audit log calls it what the screen calls it
					if button.Labels[target] == "" {
						if button.Labels == nil {
							button.Labels = map[string]string{}
						}
						button.Labels[target] = label
					}
					f.Buttons = append(f.Buttons, Button{Segment: segment, Action: action, Label: label})
				default:
					f.Rights = append(f.Rights, Right{Column: column, Segment: segment, Actions: []string{action}})
				}
				continue
			}
			columns := []string{column}
			if column == "all" {
				columns = columnNames[:4]
			} else if !slices.Contains(columnNames[:4], column) {
				return f, bad(column, "%s: this column needs an action, <collection>.<action>", target)
			}
			for _, col := range columns {
				actions := map[string][]string{"create": {"create"}, "read": {"list", "read"}, "update": {"update"}, "delete": {"delete"}}[col]
				actions = slices.DeleteFunc(actions, func(x string) bool { return !slices.Contains(res.Ops.Actions(), x) })
				if len(actions) == 0 {
					if column == "all" {
						continue
					}
					return f, bad(column, "%s has no such operation", segment)
				}
				if !offered(col) {
					return f, bad(column, "the matrix has no column %s", col)
				}
				f.Rights = append(f.Rights, Right{Column: col, Segment: segment, Actions: actions})
			}
		}
	}
	return f, nil
}

// actionLabel finds an action of a resource: one of its own, of a form, or the
// new password of an account.
func (r *resolver) actionLabel(res *Resource, name string) (string, bool) {
	if a := res.Action(name); a != nil {
		return a.Label, true
	}
	id := r.c.Language == "id"
	pick := func(en, own string) (string, bool) {
		if id {
			return own, true
		}
		return en, true
	}
	if s := r.c.Security; s != nil && res == s.User.Res && name == "resetPassword" {
		return pick("Create a temporary password", "Buat kata sandi sementara")
	}
	for _, f := range r.c.Forms {
		if res == f.Definition.Res && name == "publish" {
			return pick("Publish", "Publikasikan")
		}
		if res != f.Record || !slices.Contains(f.ActionNames(), name) {
			continue
		}
		switch name {
		case "start":
			return pick("Start", "Mulai")
		case "fill":
			return pick("Fill in", "Isi")
		case "submit":
			return pick("Send", "Kirim")
		case "approve":
			return pick("Approve", "Setujui")
		case "revise":
			return pick("Ask for changes", "Minta revisi")
		}
	}
	return "", false
}

// unreachable warns about actions nobody can be given.
func (r *resolver) unreachable(s *Security) {
	given := map[string]bool{}
	for _, f := range s.Features {
		for _, right := range f.Rights {
			for _, a := range right.Actions {
				given[right.Segment+"."+a] = true
			}
		}
		for _, b := range f.Buttons {
			given[b.Name()] = true
		}
	}
	names := map[*Resource][]string{s.User.Res: {"resetPassword"}}
	for _, res := range r.c.Resources {
		for _, a := range res.Actions {
			names[res] = append(names[res], a.Name)
		}
	}
	for _, f := range r.c.Forms {
		names[f.Record] = append(names[f.Record], f.ActionNames()...)
		names[f.Definition.Res] = append(names[f.Definition.Res], "publish")
	}
	for _, res := range r.c.Resources {
		for _, a := range names[res] {
			if !given[res.Segment+"."+a] {
				r.c.Warnings = append(r.c.Warnings, fmt.Sprintf("access.features: nothing gives %s.%s, so nobody can do it", res.Segment, a))
			}
		}
	}
}

func (r *resolver) reach(s *Security, a *ir.Access) error {
	if p := a.Place; p != nil {
		out := &Place{}
		var err error
		if out.Res, err = r.res("place.resource", p.Resource); err != nil {
			return err
		}
		if out.When, err = r.field("place.when", s.Grant.Res.Root, p.When, TString); err != nil {
			return err
		}
		for _, value := range slices.Sorted(maps.Keys(p.Forms)) {
			where := "place.forms." + value
			if len(out.When.Enum) > 0 && !slices.Contains(out.When.Enum, value) {
				return fmt.Errorf("%s: %s is never %s", where, p.When, value)
			}
			f := PlaceForm{Value: value, Label: out.When.Labels[value]}
			switch given := p.Forms[value].(type) {
			case string:
				f.All = true
			case map[string]any:
				if is, ok := given["is"].(string); ok {
					if f.Is, err = r.ref(where+".is", s.Grant.Res.Root, is, out.Res); err != nil {
						return err
					}
				}
				match, _ := given["where"].(map[string]any)
				for _, name := range slices.Sorted(maps.Keys(match)) {
					other, _ := match[name].(string)
					m := PlaceMatch{}
					if m.Place, err = r.ref(where, out.Res.Root, name, nil); err != nil {
						return err
					}
					if m.Grant, err = r.ref(where, s.Grant.Res.Root, other, nil); err != nil {
						return err
					}
					if m.Place.Model != m.Grant.Model {
						return fmt.Errorf("%s: %s and %s are not of the same kind", where, name, other)
					}
					f.Where = append(f.Where, m)
				}
			}
			out.Forms = append(out.Forms, f)
		}
		for _, v := range out.When.Enum {
			if p.Forms[v] == nil {
				return fmt.Errorf("place.forms: what does %s reach?", v)
			}
		}
		s.Place = out
	}
	if n := a.Narrow; n != nil {
		out := &Narrow{}
		var err error
		if out.Res, err = r.res("narrow.resource", n.Resource); err != nil {
			return err
		}
		g := &getter{r: r, m: out.Res.Root}
		out.Grant, out.To = g.ref("narrow.grant", n.Grant, s.Grant.Res), g.ref("narrow.to", n.To, nil)
		if g.fail != nil {
			return g.fail
		}
		for _, x := range r.c.Resources {
			if x.Root == out.To.Model {
				out.ToRes = x
			}
		}
		s.Narrow = out
	}
	return nil
}

func (r *resolver) review(s *Security, a *ir.Access) error {
	if a.Review == nil {
		return nil
	}
	p, i := a.Review.Period, a.Review.Item
	out := &Review{}
	var err error
	if out.Period.Res, err = r.res("review.period.resource", p.Resource); err != nil {
		return err
	}
	if err := status("review.period", out.Period.Res, p.Open, p.Closed); err != nil {
		return err
	}
	if !out.Period.Res.StateField.Managed {
		return fmt.Errorf("review.period: %s has to be managed: true", out.Period.Res.StateField.Wire)
	}
	out.Period.Open, out.Period.Closed = p.Open, p.Closed
	g := &getter{r: r, m: out.Period.Res.Root}
	out.Period.ClosedAt = g.field("review.period.closedAt", p.ClosedAt, TTime)
	out.Period.Reviewer, out.Period.Second = g.ref("review.period.reviewer", p.Reviewer, s.User.Res), g.ref("review.period.second", p.Second, s.User.Res)
	for _, name := range p.Narrow {
		n := Narrowing{Period: g.ref("review.period.narrow", name, nil)}
		n.Grant = (&getter{r: r, m: s.Grant.Res.Root, err: &g.fail}).ref("review.period.narrow", name, nil)
		if n.Period != nil && n.Grant != nil && n.Period.Model != n.Grant.Model {
			return fmt.Errorf("review.period.narrow: %s of the period and of the grant are not of the same kind", name)
		}
		if s.Place != nil && n.Grant != nil {
			n.IsPlace = n.Grant.Model == s.Place.Res.Root
			for _, f := range s.Place.Forms {
				for _, m := range f.Where {
					if m.Grant == n.Grant {
						n.Place = m.Place
					}
				}
			}
		}
		out.Period.Narrow = append(out.Period.Narrow, n)
	}
	if g.fail != nil {
		return g.fail
	}

	if out.Item.Res, err = r.res("review.item.resource", i.Resource); err != nil {
		return err
	}
	g = &getter{r: r, m: out.Item.Res.Root}
	o := &out.Item
	o.Period, o.Grant, o.Reviewer = g.ref("review.item.period", i.Period, out.Period.Res), g.ref("review.item.grant", i.Grant, s.Grant.Res), g.ref("review.item.reviewer", i.Reviewer, s.User.Res)
	o.Decision, o.Note = g.field("review.item.decision", i.Decision, TString), g.field("review.item.note", i.Note, TString)
	o.Undecided, o.Fine = i.Undecided, i.Fine
	o.DecidedAt = g.field("review.item.decidedAt", i.DecidedAt, TTime)
	o.Person = g.field("review.item.person", i.Person, TString)
	o.Role, o.Rights = g.field("review.item.role", i.Role, TString), g.field("review.item.rights", i.Rights, TString)
	o.Place, o.Work = g.field("review.item.place", i.Place, TString), g.field("review.item.work", i.Work, TString)
	o.FollowUp, o.FollowUpNote = g.field("review.item.followUp", i.FollowUp, TString), g.field("review.item.followUpNote", i.FollowUpNote, TString)
	if x := i.Indicators; x != nil {
		if o.Indicators = g.list("review.item.indicators.list", x.List); o.Indicators != nil {
			o.Indicator = (&getter{r: r, m: o.Indicators.Model, err: &g.fail}).field("review.item.indicators.code", x.Code, TString)
		}
	}
	if g.fail != nil {
		return g.fail
	}
	for _, v := range []string{o.Undecided, o.Fine} {
		if len(o.Decision.Enum) > 0 && !slices.Contains(o.Decision.Enum, v) {
			return fmt.Errorf("review.item: %q is no %s", v, o.Decision.Wire)
		}
	}
	if o.Place != nil && s.Place == nil {
		return fmt.Errorf("review.item.place: it needs access.place")
	}
	if o.Work != nil && a.Review.Work == nil {
		return fmt.Errorf("review.item.work: it needs review.work")
	}
	if o.FollowUp != nil && len(o.FollowUp.Enum) == 0 {
		return fmt.Errorf("review.item.followUp: %s needs an enum; it begins with the first value", o.FollowUp.Wire)
	}
	for _, x := range o.Res.Actions {
		if x.asks(Attr{Field: o.Decision}) && x.asks(Attr{Field: o.Note}) {
			o.Decide = x.Name
		}
	}
	if o.Decide == "" {
		return fmt.Errorf("review.item: no action of %s asks for %s and %s, so nobody could decide", o.Res.Name, o.Decision.Wire, o.Note.Wire)
	}
	for _, x := range out.Period.Res.Actions {
		if x.Copy || !x.asks(Attr{Ref: out.Period.Reviewer}) {
			continue
		}
		if len(x.From) != 1 || x.From[0] != p.Open || x.To != "" {
			return fmt.Errorf("review.period: %s asks for another %s, which is only possible from: [%s], and without to", x.Name, out.Period.Reviewer.Wire, p.Open)
		}
		out.Period.HandOver = x.Name
	}
	if out.Work, err = r.work(s, a); err != nil {
		return err
	}
	s.Review = out
	r.c.addPart(PartReview)
	return nil
}

func (r *resolver) work(s *Security, a *ir.Access) (*Work, error) {
	w := a.Review.Work
	if w == nil {
		return nil, nil
	}
	if s.Place == nil {
		return nil, fmt.Errorf("review.work: it needs access.place")
	}
	res, err := r.res("review.work.resource", w.Resource)
	if err != nil {
		return nil, err
	}
	g := &getter{r: r, m: res.Root}
	out := &Work{Res: res, User: g.ref("review.work.user", w.User, s.User.Res), Place: g.ref("review.work.place", w.Place, s.Place.Res),
		From: g.field("review.work.from", w.From, TTime, TString), Until: g.field("review.work.until", w.Until, TTime, TString)}
	if g.fail != nil {
		return nil, g.fail
	}
	for _, f := range []*Field{out.From, out.Until} {
		if f != nil && f.Base == TString && f.Format != "date" {
			return nil, fmt.Errorf("review.work: %s has to be of type date or datetime", f.Wire)
		}
	}
	return out, nil
}
