package emit

import (
	"cmp"
	"fmt"
	"slices"
	"strings"

	"tmfoda/internal/gen"
	"tmfoda/internal/rights"
)

// partRights comes with the component that keeps the people (plan.Parts): in a solution its matrix is about all
// the others too.
const partRights = "rights"

// Grant is what a role may do at first in other components.
type Grant = rights.Grant

// Rights is what the matrix of roles has besides the component it is in.
type Rights struct {
	Rows []rights.Feature
	// Components have the collections of every other component, with all that can be done with them.
	Components []rights.Component
	// Gifts are given when a row is new.
	Gifts []rights.Gift
	// Needs are those of every row of the matrix that has some.
	Needs map[string][]rights.Need
}

// rights adds the rows of all other components to the matrix of the one that keeps the people.
func (s *solution) rights() error {
	var people *gen.Component
	for _, comp := range s.built {
		if comp.Security != nil {
			people = comp
		}
	}
	if people == nil {
		if len(s.o.Identity.Grants) > 0 {
			return fmt.Errorf("identity.grants: there is no component that keeps people and their roles")
		}
		return nil
	}
	m := people.Security.Matrix
	if err := takesRows(people); err != nil {
		return err
	}
	var offered []string
	for _, c := range m.Columns {
		offered = append(offered, c.Name)
	}
	out := &Rights{}
	for i, in := range s.in {
		if in.Place.Component == people.Package {
			continue
		}
		c, err := s.asks(in, s.comps[i].Title)
		if err != nil {
			return err
		}
		rows, missing := c.Features(offered)
		if m.Buttons == nil {
			for j := range rows {
				for _, b := range rows[j].Buttons {
					missing = append(missing, c.ID+":"+b.Collection+":"+b.Action)
				}
				rows[j].Buttons = nil
			}
		}
		for _, right := range missing {
			s.res.Warnings = append(s.res.Warnings, fmt.Sprintf("%s: the matrix of %s has no place for %s, so nobody can do it", c.ID, people.Package, right))
		}
		out.Components, out.Rows = append(out.Components, c), append(out.Rows, rows...)
	}
	var err error
	if out.Gifts, err = rights.Gifts(out.Components, out.Rows, s.o.Identity.Grants, people.Package); err != nil {
		return err
	}
	var references []rights.Reference
	for _, r := range s.o.Solution.References {
		ref := rights.Reference{From: r.Component + "." + r.Resource}
		for _, t := range r.To {
			ref.To = append(ref.To, t.Component+"."+t.Resource)
		}
		references = append(references, ref)
	}
	own := slices.Clone(people.Security.Features)
	rights.Needs(out.Components, out.Rows, references, func(resource string) []string { return readable(resource, out.Rows, people, own) })
	out.Needs = map[string][]rights.Need{}
	for _, row := range out.Rows {
		if len(row.Needs) > 0 {
			out.Needs[row.ID] = row.Needs
		}
		f := gen.Feature{ID: row.ID}
		if slices.ContainsFunc(own, func(o gen.Feature) bool { return o.ID == row.ID }) {
			return fmt.Errorf("access.features of %s: %s is the row of a page of %s; give it another id", people.Package, row.ID, row.Component)
		}
		for _, c := range row.Columns {
			f.Rights = append(f.Rights, gen.Right{Column: c.Name, Segment: row.Component + ":" + c.Collection, Actions: c.Actions})
		}
		for _, b := range row.Buttons {
			button := gen.Button{Segment: row.Component + ":" + b.Collection, Action: b.Action, Label: b.Label}
			if most := m.Button.MaxLength(); most > 0 && len(button.Name()) > most || len(m.Button.Enum) > 0 {
				return fmt.Errorf("access.matrix.buttons of %s: %s has no room for %s", people.Package, m.Button.Wire, button.Name())
			}
			if m.Button.Labels == nil {
				m.Button.Labels = map[string]string{}
			}
			m.Button.Labels[button.Name()] = b.Label // the audit log calls it what the screen calls it
			f.Buttons = append(f.Buttons, button)
		}
		people.Security.Features = append(people.Security.Features, f)
	}
	s.people = out
	return nil
}

// readable are the rows of the matrix by which the records of a resource can be seen.
func readable(resource string, rows []rights.Feature, people *gen.Component, own []gen.Feature) (out []string) {
	component, name, _ := strings.Cut(resource, ".")
	for _, f := range rows {
		if f.Component == component && f.Resource == name && slices.ContainsFunc(f.Columns, func(c rights.Column) bool { return c.Name == "read" }) {
			out = append(out, f.ID)
		}
	}
	if component != people.Package {
		return out
	}
	for _, r := range people.Resources {
		for _, f := range own {
			if r.Camel() == name && slices.ContainsFunc(f.Rights, func(x gen.Right) bool { return x.Segment == r.Segment && slices.Contains(x.Actions, "list") }) {
				out = append(out, f.ID)
			}
		}
	}
	return out
}

// asks is what the routes of a component ask a right for. Who hears of every event of it (hub) and who sends it
// events (listener) is not in the matrix: that is for systems, by RBAC_FILE.
func (s *solution) asks(in Input, title string) (rights.Component, error) {
	id := in.Place.Component
	out := rights.Component{ID: id, Title: cmp.Or(title, id)}
	if in.Doc == nil {
		if b := builtins[in.Builtin]; b.Rights != nil {
			out.Collections, out.Actions = b.Rights(id, s.o.Solution.Language)
		}
		return out, nil
	}
	comp := s.built[id]
	for _, r := range comp.Resources {
		c := rights.Collection{Name: r.Segment, Resource: r.Camel(), Title: r.Name, Actions: comp.ActionsOf(r), Labels: map[string]string{}}
		for _, a := range r.Actions {
			c.Labels[a.Name] = a.Label
		}
		out.Collections = append(out.Collections, c)
	}
	if list := s.capabilities[id]; list != nil {
		return out, out.Describe(list)
	}
	return out, nil
}

// takesRows refuses a definition whose features need more than what is known of the pages of other components.
func takesRows(people *gen.Component) error {
	m := people.Security.Matrix
	root := m.FeatureRes.Root
	for _, f := range root.Fields {
		if f.Required && f != root.WireField("name") && f != m.Group && f.Role == "" {
			return fmt.Errorf("access.matrix.feature of %s: %s.%s is required, and nobody has it for the pages of the other components", people.Package, m.FeatureRes.Name, f.Wire)
		}
	}
	for _, r := range root.Refs {
		if r.Required {
			return fmt.Errorf("access.matrix.feature of %s: %s.%s is required, and nobody has it for the pages of the other components", people.Package, m.FeatureRes.Name, r.Wire)
		}
	}
	return nil
}
