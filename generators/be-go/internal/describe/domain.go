package describe

import (
	"cmp"

	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/names"
)

// domainNames are what a domain definition calls its records, their attributes and the values of these: what it says,
// or else the names they have in it, as the portal does (docs/app-contract.md, 1.1). Nothing has to be made up.
func domainNames(c *gen.Component, app *ir.App) *names.Names {
	out := map[string]*names.Resource{}
	for _, r := range c.Resources {
		said := app.Resources[r.Name]
		res := &names.Resource{Title: ir.Text{"": cmp.Or(said.Label, spoken(r.Name))}}
		if said.Plural != "" {
			res.Plural = ir.Text{"": said.Plural}
		}
		res.Fields = append(res.Fields, domainFields(r.Root, "")...)
		for _, rf := range r.Root.Refs {
			res.Fields = append(res.Fields, names.Field{Place: rf.Wire, Text: ir.Text{"": cmp.Or(rf.Label, spoken(rf.Wire))}})
		}
		for _, ch := range r.Root.Children {
			res.Fields = append(res.Fields, names.Field{Place: ch.Wire, Text: ir.Text{"": cmp.Or(ch.Label, spoken(ch.Wire))}})
			res.Fields = append(res.Fields, domainFields(ch.Model, ch.Wire+".")...)
		}
		out[r.Name] = res
	}
	return names.Of(out)
}

// domainFields are the attributes of a record, or of the rows of one of its lists, with their values.
func domainFields(m *gen.Model, under string) []names.Field {
	var out []names.Field
	for _, f := range m.WireFields() {
		if f.Wire == "id" || f.Wire == "href" {
			continue
		}
		field := names.Field{Place: under + f.Wire, Text: ir.Text{"": cmp.Or(f.Label, spoken(f.Wire))}}
		for _, v := range f.Enum {
			field.Values = append(field.Values, names.Value{Is: v, Text: ir.Text{"": cmp.Or(f.Labels[v], v)}})
		}
		out = append(out, field)
	}
	return out
}
