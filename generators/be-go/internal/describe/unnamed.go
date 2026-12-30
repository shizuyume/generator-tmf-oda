package describe

import (
	"fmt"
	"regexp"
	"slices"
	"strings"

	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
)

// Unnamed is something nobody has written a name for: a kind of record, an attribute of it (Place), or one
// value of that (Value). The list calls it as the spec does. Needed: nobody can be kept from seeing it (a
// kind of record, a status and its values, a value of what has to be given), so no application is made
// without its name (02-daftar-kemampuan.md, 3.7).
type Unnamed struct {
	Resource, Place, Value string
	Needed                 bool
}

// String is ProductOrder, ProductOrder.state, or ProductOrder.state = held.
func (u Unnamed) String() string {
	switch {
	case u.Place == "":
		return u.Resource
	case u.Value == "":
		return u.Resource + "." + u.Place
	}
	return u.Resource + "." + u.Place + " = " + u.Value
}

// Lacking is what has no name in a component: what its list had to make up and, with all, every attribute
// of a record that is not shown because it has none, with its values. Of a list that is the rows too, and
// nothing deeper.
func Lacking(c Component, all bool) ([]Unnamed, error) {
	_, out, err := List(c)
	if err != nil || !all {
		return out, err
	}
	l := &list{Component: c}
	for _, r := range c.Model.Resources {
		out = l.unshown(out, r, r.Root, "")
	}
	return out, nil
}

// technical are attributes nobody is shown.
var technical = regexp.MustCompile(`^(@.*|href|id)$`)

// unshown adds the attributes of m that have no name; under is the list whose rows m is.
func (l *list) unshown(out []Unnamed, r *gen.Resource, m *gen.Model, under string) []Unnamed {
	add := func(u Unnamed) {
		if !slices.ContainsFunc(out, func(x Unnamed) bool { return x.String() == u.String() }) {
			out = append(out, u)
		}
	}
	attribute := func(wire string, values []string) {
		place := under + wire
		if technical.MatchString(wire) || l.named(r, place) {
			return
		}
		add(Unnamed{Resource: r.Name, Place: place})
		for _, v := range values {
			add(Unnamed{Resource: r.Name, Place: place, Value: v})
		}
	}
	for _, f := range m.WireFields() {
		attribute(f.Wire, f.Enum)
	}
	for _, rf := range m.Refs {
		attribute(rf.Wire, nil)
	}
	for _, ch := range m.WireChildren() {
		attribute(ch.Wire, nil)
		if under == "" && !technical.MatchString(ch.Wire) {
			out = l.unshown(out, r, ch.Model, ch.Wire+".")
		}
	}
	return out
}

// named reports whether an attribute has a name: in the behavior, or in the names of the API.
func (l *list) named(r *gen.Resource, place string) bool {
	if l.Names.Field(r.Name, place) != nil {
		return true
	}
	b := l.behavior(r)
	return b != nil && slices.ContainsFunc(b.Fields, func(f ir.BehaviorField) bool {
		return strings.ReplaceAll(f.Name, "[].", ".") == place && f.Label != nil
	})
}

// lack is what one kind of record lacks.
type lack struct {
	resource string
	title    *Unnamed
	places   []string
	place    map[string]*Unnamed  // the attribute itself
	values   map[string][]Unnamed // by attribute
}

// Skeleton writes what is lacking as names/v1, to be filled in and put into specs/names/<api>.yaml: kinds of
// record in the order they came, and below them what they lack. An attribute that has a name already gets
// only the values it lacks. What generate needs is marked so.
func Skeleton(api string, lacking []Unnamed) string {
	var all []*lack
	of := func(resource string) *lack {
		i := slices.IndexFunc(all, func(x *lack) bool { return x.resource == resource })
		if i < 0 {
			all = append(all, &lack{resource: resource, place: map[string]*Unnamed{}, values: map[string][]Unnamed{}})
			i = len(all) - 1
		}
		return all[i]
	}
	for _, u := range lacking {
		x := of(u.Resource)
		switch {
		case u.Place == "":
			x.title = &u
			continue
		case !slices.Contains(x.places, u.Place):
			x.places = append(x.places, u.Place)
		}
		if u.Value == "" {
			x.place[u.Place] = &u
		} else {
			x.values[u.Place] = append(x.values[u.Place], u)
		}
	}
	var b strings.Builder
	fmt.Fprintf(&b, "# What specs/names/%s.yaml lacks (names/v1). Write both languages and put it into the file;\n", api)
	b.WriteString("# generate stops until every name marked needed is there. What has no name is not shown.\n")
	fmt.Fprintf(&b, "apiVersion: names/v1\nspec: %s\n", api)
	if len(all) == 0 {
		b.WriteString("resources: {} # it lacks nothing\n")
		return b.String()
	}
	b.WriteString("resources:\n")
	for _, x := range all {
		x.write(&b)
	}
	return b.String()
}

const blank = `{ id: "", en: "" }`

func (x *lack) write(b *strings.Builder) {
	fmt.Fprintf(b, "  %s:\n", yamlKey(x.resource))
	if x.title != nil {
		fmt.Fprintf(b, "    title: %s%s\n", blank, needed(x.title))
	}
	if len(x.places) == 0 {
		return
	}
	b.WriteString("    fields:\n")
	for _, place := range x.places {
		self, values := x.place[place], x.values[place]
		if len(values) == 0 {
			fmt.Fprintf(b, "      %s: %s%s\n", yamlKey(place), blank, needed(self))
			continue
		}
		fmt.Fprintf(b, "      %s:\n", yamlKey(place))
		if self != nil {
			fmt.Fprintf(b, "        id: \"\"%s\n        en: \"\"\n", needed(self))
		}
		b.WriteString("        values:\n")
		for _, v := range values {
			fmt.Fprintf(b, "          %s: %s%s\n", yamlKey(v.Value), blank, needed(&v))
		}
	}
}

func needed(u *Unnamed) string {
	if u != nil && u.Needed {
		return " # needed"
	}
	return ""
}

var plainKey = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_ .-]*[A-Za-z0-9_.-]$|^[A-Za-z_]$`)

// yamlKey is a key as YAML takes it: as it is when it cannot be taken for anything else, else in quotes.
func yamlKey(s string) string {
	if plainKey.MatchString(s) && !slices.Contains([]string{"true", "false", "null", "yes", "no", "on", "off", "y", "n"}, strings.ToLower(s)) {
		return s
	}
	return quote(s)
}
