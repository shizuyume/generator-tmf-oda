package gen

import (
	"fmt"
	"slices"
	"strconv"
	"strings"

	"tmfoda/internal/ir"
)

// leftover sorts out how a form keeps work from being left with nobody who can do it or
// check it (docs/app-contract.md, 1.6).
func (r *resolver) leftover(f *Form, s *ir.FormSpec) error {
	sec := r.c.Security
	if s.Release == nil && s.Expires == nil && s.Checkers == nil {
		return nil
	}
	if sec == nil {
		return fmt.Errorf("release, expires, checkers: they need access")
	}
	if x := s.Release; x != nil {
		if f.Who.Required {
			return fmt.Errorf("release: %s is required, so work cannot be nobody's", f.Who.Wire)
		}
		if r.c.RightsOf(f.Record) || sec.Place != nil && sec.Place.Res == f.Record {
			return fmt.Errorf("release: %s says who may do what itself", f.Record.Name)
		}
		f.Release = &Release{Reason: x.Reason}
		if x.Moved {
			if sec.Review == nil || sec.Review.Work == nil || sec.Review.Work.Until == nil {
				return fmt.Errorf("release.moved: it needs access.review.work, with until")
			}
			if f.Record.Visible == nil || f.Record.Visible.Place == nil {
				return fmt.Errorf("release.moved: it needs visible.place of %s", f.Record.Name)
			}
			f.Release.Moved = sec.Review.Work
		}
		r.c.addPart(PartLeft)
	}
	if x := s.Expires; x != nil {
		if f.Closes == nil {
			return fmt.Errorf("expires: it needs closes")
		}
		if err := status("expires.to", f.Record, x.To); err != nil {
			return err
		}
		if x.To == f.Open || x.To == f.Filling {
			return fmt.Errorf("expires.to: %s is a status in which it is still filled in", x.To)
		}
		f.Expires = &Expires{To: x.To, Reason: x.Reason}
		r.c.addPart(PartLeft)
	}
	if x := s.Checkers; x != nil {
		if f.Decision == nil {
			return fmt.Errorf("checkers: it needs decision")
		}
		if sec.Place != nil && (f.Record.Visible == nil || f.Record.Visible.Place == nil) {
			return fmt.Errorf("checkers: it needs visible.place of %s", f.Record.Name)
		}
		f.Checkers = &Checkers{}
		if x.Plan != nil {
			if err := r.plan(f, s); err != nil {
				return fmt.Errorf("checkers.plan.%w", err)
			}
		}
	}
	return nil
}

func (r *resolver) plan(f *Form, s *ir.FormSpec) error {
	x := s.Checkers.Plan
	if r.c.Security.Place == nil {
		return fmt.Errorf("place: it needs access.place")
	}
	if f.Definition.ReplaceBy == nil {
		return fmt.Errorf("of: it needs definition.publish.replaces, which says what the definition in force is")
	}
	res, err := r.res("resource", x.Resource)
	if err != nil {
		return err
	}
	g := &getter{r: r, m: res.Root}
	p := &Plan{Res: res, Of: g.ref("of", x.Of, r.c.ResourceOf(f.Definition.ReplaceBy.Model)), Place: g.ref("place", x.Place, r.c.Security.Place.Res), Until: g.field("until", x.Until, TTime, TString)}
	if g.fail != nil {
		return g.fail
	}
	if p.Until != nil && p.Until.Base == TString && p.Until.Format != "date" {
		return fmt.Errorf("until: %s has to be of type date or datetime", p.Until.Wire)
	}
	if k := f.kind(); k != nil && k.Hops[0].Column != f.Definition.By.FK.Column {
		return fmt.Errorf("of: visible.kind of %s does not go over %s, so a plan does not say of which kind the work will be", f.Record.Name, f.Definition.By.Wire)
	}
	f.Checkers.Plan = p
	return nil
}

// Lapsed is the condition, in SQL, that the time for a record is over and it was never sent. What
// was sent back can be corrected after it. ? = the time of the service, as when it is sent.
func (f *Form) Lapsed() string {
	t := f.Record.Root.Table
	return ident(t, "deleted_at") + " IS NULL AND " + ident(t, f.Record.StateField.Column) + " IN (" + sqlString(f.Open) + ", " + sqlString(f.Filling) + ") AND " +
		ident(t, f.Closes.Column) + " <= ? AND NOT EXISTS (SELECT 1 FROM " + ident(f.Round.Res.Root.Table) + ` AS r WHERE r."deleted_at" IS NULL AND ` +
		ident("r", f.Round.Of.FK.Column) + " = " + ident(t, "id") + " AND " + ident("r", f.Round.Submitted.Column) + " IS NOT NULL)"
}

func (f *Form) kind() *Path {
	if f.Record.Visible == nil {
		return nil
	}
	return f.Record.Visible.Kind
}

// Frees reports whether a change of a record of r can leave somebody with work they cannot do
// any more; made: so can a new one.
func (c *Component) Frees(r *Resource, made bool) bool {
	s := c.Security
	return slices.ContainsFunc(c.Forms, func(f *Form) bool {
		if f.Release == nil {
			return false
		}
		if s.Narrow != nil && s.Narrow.Res == r || c.Places(r) != nil {
			return true
		}
		return !made && (s.User.Res == r || s.Grant.Res == r)
	})
}

// Places is where people work, if the records of r say so and it matters for what they have
// to do; else nil.
func (c *Component) Places(r *Resource) *Work {
	for _, f := range c.Forms {
		if f.Release != nil && f.Release.Moved != nil && f.Release.Moved.Res == r {
			return f.Release.Moved
		}
	}
	return nil
}

// CheckedAt are the references of a record of r that say what has to be checked and where, the
// place first: nil when that is not asked for. who is the one who does the work, if it says so.
func (c *Component) CheckedAt(r *Resource) *CheckedAt {
	for _, f := range c.Forms {
		if f.Checkers == nil {
			continue
		}
		if p := f.Checkers.Plan; p != nil && p.Res == r {
			return &CheckedAt{Refs: []*Ref{p.Place, p.Of}}
		}
		if f.Record == r {
			out := &CheckedAt{Refs: []*Ref{f.Definition.By}, Who: f.Who}
			for _, rf := range r.Placing() {
				if v := r.Visible.Place; v != nil && v.Hops[0].Column == rf.FK.Column {
					out.Refs = slices.Insert(slices.DeleteFunc(out.Refs, func(x *Ref) bool { return x == rf }), 0, rf)
				} else if !slices.Contains(out.Refs, rf) {
					out.Refs = append(out.Refs, rf)
				}
			}
			return out
		}
	}
	return nil
}

// CheckedAt is what CheckedAt answers.
type CheckedAt struct {
	Refs []*Ref
	Who  *Ref
}

// notOver is the condition, in SQL, that a row is not over: its last day is one of zone.
func notOver(at string, until *Field, zone string) string {
	if until == nil {
		return "TRUE"
	}
	column, is := ident(at, until.Column), "> now()"
	if until.Format == "date" {
		is = ">= to_char(now() AT TIME ZONE " + sqlString(zone) + ", 'YYYY-MM-DD')"
	}
	return "(" + column + " IS NULL OR " + column + " " + is + ")"
}

// Staying is the condition that whoever has a record works where it is, or is going to; and
// Elsewhere that they did, but no longer do. Somebody of whom nothing is said about where they
// work is neither.
func (f *Form) Staying(zone string) string {
	return f.Record.Visible.Place.in(f.works(" AND " + notOver("w", f.Release.Moved.Until, zone)))
}

func (f *Form) Elsewhere(zone string) string {
	return f.Record.Visible.Place.in(f.works("")) + " AND NOT (" + f.Staying(zone) + ")"
}

// Gone is the same as Elsewhere for a person who could be given work, in a query on people: they
// worked at a place, and no longer do. Both ? = that place.
func (f *Form) Gone(zone string) string {
	w := f.Release.Moved
	works := "EXISTS (SELECT 1 FROM " + ident(w.Res.Root.Table) + ` AS w WHERE w."deleted_at" IS NULL AND ` +
		ident("w", w.User.FK.Column) + " = " + ident(f.Who.Model.Table, "id") + " AND " + ident("w", w.Place.FK.Column) + " = ?"
	return works + ") AND NOT " + works + " AND " + notOver("w", w.Until, zone) + ")"
}

// Located is the condition for the place of a record: ? = the ids of places.
func (f *Form) Located() string { return f.Record.Visible.Place.in("?") }

func (f *Form) works(more string) string {
	w := f.Release.Moved
	return "(SELECT " + ident("w", w.Place.FK.Column) + " FROM " + ident(w.Res.Root.Table) + ` AS w WHERE w."deleted_at" IS NULL AND ` +
		ident("w", w.Place.FK.Column) + " IS NOT NULL AND " + ident("w", w.User.FK.Column) + " = " + ident(f.Record.Root.Table, f.Who.FK.Column) + more + ")"
}

// Spots says, by collection, where what is done with a record will have to be checked: a query
// with the id of the record, for the place, the kind and who does the work (that one cannot
// check it). There are no rows when nobody has to.
func (f *Form) Spots(zone string) map[string]string {
	d := f.Definition
	form := " JOIN " + ident(d.Res.Root.Table) + " AS d ON "
	var is strings.Builder
	is.WriteString(` AND d."deleted_at" IS NULL`)
	for _, c := range d.Review {
		is.WriteString(" AND " + ident("d", c.Column()) + " = " + sqlValue(c.Value))
	}
	query := func(place, kind, who, from, where string) string {
		return "SELECT " + place + " AS place, " + kind + " AS kind, " + who + " AS who FROM " + from + is.String() + " WHERE " + where + " = ?"
	}
	record := ident(f.Record.Root.Table)
	var place *Path
	if f.Record.Visible != nil {
		place = f.Record.Visible.Place
	}
	out := map[string]string{f.Record.Segment: query(place.leads(0), f.kind().leads(0), ident(f.Record.Root.Table, f.Who.FK.Column),
		record+form+ident("d", "id")+" = "+ident(f.Record.Root.Table, d.By.FK.Column), ident(f.Record.Root.Table, "id"))}
	if p := f.Checkers.Plan; p != nil {
		from := ident(p.Res.Root.Table) + " AS p" + form + ident("d", d.ReplaceBy.FK.Column) + " = " + ident("p", p.Of.FK.Column) + " AND " +
			ident("d", d.Res.StateField.Column) + " = " + sqlString(d.To) + ` AND p."deleted_at" IS NULL AND ` + notOver("p", p.Until, zone)
		for segment, at := range map[string]string{p.Res.Segment: ident("p", "id"), d.Res.Segment: ident("d", "id")} {
			out[segment] = query(ident("p", p.Place.FK.Column), f.kind().leads(1), "NULL", from, at)
		}
	}
	return out
}

// leads is the id a path leads to, in SQL: from a row of its own table or, over the first
// reference, from the row d that one refers to.
func (p *Path) leads(from int) string {
	if p == nil {
		return "NULL"
	}
	at := ident(p.Hops[0].Table, p.Hops[0].Column)
	if from == 1 {
		at = ident("d", "id")
	}
	for i, h := range p.Hops[1:] {
		if i == 0 && from == 1 {
			at = ident("d", h.Column)
			continue
		}
		next := "_" + strconv.Itoa(i+1)
		at = "(SELECT " + ident(next, h.Column) + " FROM " + ident(h.Table) + " AS " + ident(next) + " WHERE " + ident(next, "id") + " = " + at + ")"
	}
	return at
}

func sqlValue(v any) string {
	if s, ok := v.(string); ok {
		return sqlString(s)
	}
	return fmt.Sprint(v)
}
