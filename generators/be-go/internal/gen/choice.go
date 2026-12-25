package gen

import (
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"

	"tmfoda/internal/ir"
)

// Rule is a condition in SQL for the table of a record that is chosen. Every ? is the id of
// what the record that refers to it has in With at that place, or NULL.
type Rule struct {
	SQL  string
	With []*Ref
}

// add puts one more condition to a rule.
func (r *Rule) add(sql string, with ...*Ref) {
	if r.SQL != "" {
		r.SQL += " AND "
	}
	r.SQL, r.With = r.SQL+sql, append(r.With, with...)
}

// choice takes over which records a reference can be given (docs/app-contract.md, 1.2). What
// they are like by themselves only counts when one is chosen; what they have in common with
// the other references of the record also when one of those changes.
func (r *resolver) choice(res *Resource, rf *Ref, spec ir.AppReference) error {
	table := rf.Model.Table
	if err := r.fitting(rf.Wire+".where", res.Root, rf, rf.Model, table, spec.Where, &rf.Itself, &rf.Beside); err != nil {
		return err
	}
	for _, name := range slices.Sorted(maps.Keys(spec.Where)) {
		if a, err := r.attr("", rf.Model, name); err == nil {
			if v, err := valueFor(a, spec.Where[name]); err == nil {
				rf.Where = append(rf.Where, Cond{Attr: a, Value: v})
			}
		}
	}
	period := func(where string, m *Model, table, from, until string) ([]string, error) {
		g := &getter{r: r, m: m}
		a, b := g.field(where+"from", from, TTime, TString), g.field(where+"until", until, TTime, TString)
		for _, f := range []*Field{a, b} {
			if g.fail == nil && f != nil && f.Base == TString && f.Format != "date" {
				return nil, fmt.Errorf("%s: %s.%s has to be of type date or datetime", strings.TrimSuffix(where, "."), m.Class, f.Wire)
			}
		}
		if g.fail != nil || a == nil && b == nil {
			return nil, g.fail
		}
		zone, err := r.c.Zone()
		return counts(table, zone, a, b), err
	}
	now, err := period(rf.Wire+".", rf.Model, table, spec.From, spec.Until)
	if err != nil {
		return err
	}
	for _, sql := range now {
		rf.Itself.add(sql)
	}
	h := spec.Has
	if h == nil {
		return nil
	}
	where := rf.Wire + ".has."
	other, err := r.res(where+"resource", h.Resource)
	if err != nil {
		return err
	}
	by, err := r.ref(where+"by", other.Root, h.By, r.c.ResourceOf(rf.Model))
	if err != nil {
		return err
	}
	const row = "_has"
	all := Rule{SQL: "EXISTS (SELECT 1 FROM " + ident(other.Root.Table) + " AS " + ident(row) + " WHERE " + ident(row, "deleted_at") + " IS NULL"}
	all.add(ident(row, by.FK.Column) + " = " + ident(table, "id"))
	if now, err = period(where, other.Root, row, h.From, h.Until); err != nil {
		return err
	}
	for _, sql := range now {
		all.add(sql)
	}
	if err := r.fitting(where+"where", res.Root, rf, other.Root, row, h.Where, &all, &all); err != nil {
		return err
	}
	to := &rf.Itself
	if len(all.With) > 0 {
		to = &rf.Beside
	}
	to.add(all.SQL+")", all.With...)
	return nil
}

// fitting adds the conditions for a row of m, which the query knows as table: values to
// itself, and what it has to have in common with a record of from to beside.
func (r *resolver) fitting(where string, from *Model, rf *Ref, m *Model, table string, given ir.Condition, itself, beside *Rule) error {
	for _, name := range slices.Sorted(maps.Keys(given)) {
		at := where + "." + name
		p, err := r.path(at, m, name)
		if err != nil {
			return err
		}
		if len(p.Hops) > 0 {
			p.Hops[0].Table = table
		}
		if other, ok := given[name].(map[string]any); ok {
			text, _ := other["same"].(string)
			q, err := r.path(at+".same", from, text)
			if err != nil {
				return err
			}
			if p.Field != nil || q.Field != nil || p.End() != q.End() {
				return fmt.Errorf("%s: %s and %s do not lead to records of the same resource", at, name, text)
			}
			first, _ := r.attr(at, from, strings.Split(text, ".")[0])
			if first.Ref == rf {
				return fmt.Errorf("%s: %s cannot be compared with itself", at, rf.Wire)
			}
			beside.add("(?::text IS NULL OR "+p.in("("+q.value()+")")+")", first.Ref, first.Ref)
			continue
		}
		end := Attr{Field: p.Field}
		if p.Field == nil {
			end, _ = r.attr(at, p.before(m), name[strings.LastIndex(name, ".")+1:])
		}
		v, err := valueFor(end, given[name])
		if err != nil {
			return fmt.Errorf("%s: %w", at, err)
		}
		switch {
		case p.Field == nil:
			itself.add(p.in("(" + literal(v) + ")"))
		case len(p.Hops) == 0:
			itself.add(ident(table, p.Field.Column) + " = " + literal(v))
		default:
			itself.add(p.in(`(SELECT "id" FROM ` + ident(p.End().Table) + " WHERE " + ident(p.Field.Column) + " = " + literal(v) + ")"))
		}
	}
	return nil
}

// before is the kind of record the last reference of a path belongs to; m is where it starts.
func (p *Path) before(m *Model) *Model {
	if n := len(p.Hops); n > 1 {
		return p.Hops[n-2].Target
	}
	return m
}

// value is the id a path without a field leads to, with ? for the first reference on it.
func (p *Path) value() string {
	at := "?"
	for _, h := range p.Hops[1:] {
		at = "(SELECT " + ident(h.Column) + " FROM " + ident(h.Table) + ` WHERE "id" = ` + at + ")"
	}
	return at
}

// literal is a value (valueFor) in SQL. A ? would be taken for a parameter.
func literal(v any) string {
	switch n := v.(type) {
	case string:
		return strings.ReplaceAll(sqlString(n), "?", "' || chr(63) || '")
	case float64:
		return strconv.FormatFloat(n, 'f', -1, 64)
	}
	return fmt.Sprint(v)
}

// Pick is a reference that somebody gives a record, and that not every record can be chosen for.
type Pick struct {
	*Ref
	Of     *Resource // the records that are offered
	Placed bool      // it says where the record belongs: only what the caller reaches
	Able   string    // the step whoever is chosen has to be able to take; "" = none
}

// PicksOf are those of the records of r, in the order of the definition.
func (c *Component) PicksOf(r *Resource) []Pick {
	var out []Pick
	placing := r.Placing()
	for _, rf := range r.Root.Refs {
		a := Attr{Ref: rf}
		given := r.Ops.Create || r.Ops.Update && r.Patches(a) || slices.ContainsFunc(r.Actions, func(x *Action) bool { return x.asks(a) })
		if rf.Managed && !slices.ContainsFunc(r.Actions, func(x *Action) bool { return x.asks(a) }) || !given {
			continue
		}
		p := Pick{Ref: rf, Of: c.ResourceOf(rf.Model), Placed: slices.Contains(placing, rf)}
		if f := c.FilledIn(r); f != nil && f.Who == rf {
			p.Able = "fill"
		}
		if p.Placed || p.Able != "" || rf.Itself.SQL != "" || rf.Beside.SQL != "" {
			out = append(out, p)
		}
	}
	return out
}

// Picks are the same by the resource they are of; those without are left out.
func (c *Component) Picks() map[string][]Pick {
	out := map[string][]Pick{}
	for _, r := range c.Resources {
		if picks := c.PicksOf(r); picks != nil {
			out[r.Segment] = picks
		}
	}
	return out
}

// Chosen reports whether records of r are offered for such a reference.
func (c *Component) Chosen(r *Resource) bool {
	return slices.ContainsFunc(slices.Concat(slices.Collect(maps.Values(c.Picks()))...), func(p Pick) bool { return p.Of == r })
}

// Part is a reference that decides whether a grant reaches a record.
type Part struct {
	*Ref
	Says  string // own, place or kind; as = the record it refers to does
	Value string // the id of the person, place or kind, with ? for the reference
}

// Parts are those of a resource with visible: the place first, as whoever is told that
// something is out of reach mostly has to look there.
func (r *Resource) Parts() []Part {
	v := r.Visible
	if v == nil {
		return nil
	}
	if v.As != nil {
		return []Part{{v.As, "as", "?"}}
	}
	var out []Part
	for _, x := range []struct {
		says string
		path *Path
	}{{"place", v.Place}, {"kind", v.Kind}, {"own", v.Own}} {
		if x.path == nil {
			continue
		}
		i := slices.IndexFunc(r.Root.Refs, func(rf *Ref) bool { return rf.FK.Column == x.path.Hops[0].Column })
		out = append(out, Part{r.Root.Refs[i], x.says, x.path.value()})
	}
	return out
}

// DependsOn names the other references of a record of r that decide what can be chosen for p,
// in the order of the definition.
func (p Pick) DependsOn(r *Resource) []string {
	with := slices.Clone(p.Beside.With)
	if p.Placed || p.Able != "" {
		for _, x := range r.Parts() {
			with = append(with, x.Ref)
		}
	}
	var out []string
	for _, rf := range r.Root.Refs {
		if rf != p.Ref && slices.Contains(with, rf) {
			out = append(out, rf.Wire)
		}
	}
	return out
}
