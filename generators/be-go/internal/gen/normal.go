package gen

import (
	"cmp"
	"slices"
	"strconv"

	"tmfoda/internal/ir"
	"tmfoda/internal/naming"
)

// Tables in third normal form (option normal: full). The plan comes from be-nest/emit/normalPlan.mjs,
// by the rules N1 to N8 of docs/solution-engine/06-eksekusi.md. What such a model has that others do
// not is here; its templates are resource/tree_*.go.tmpl, and platform/tree reads its rows.

// PartTree is the part of a service whose records are rows of many tables.
const PartTree = "tree"

// Mixed is an attribute whose kind of value differs from one record to the next: it has a column for
// each kind, and rows for a list.
type Mixed struct {
	Wire, Name                    string
	Text, Number, Boolean, Object *Field // nil: it is never one
	List                          *Child
}

// Nest are the rows of a model that are inside of another row of it.
type Nest struct {
	Wire, Name   string
	MinItems     int
	Parent, Root *Field // the row it is in, and the one all of them are in
}

// Keys are the two columns that lead to rows of the same table.
func (n *Nest) Keys() []*Field { return []*Field{n.Parent, n.Root} }

// Kinds are the names tree.Any has for what a mixed attribute can be.
func (x *Mixed) Kinds() []string {
	var out []string
	for _, k := range []struct {
		name string
		on   bool
	}{{"Text", x.Text != nil}, {"Number", x.Number != nil}, {"Boolean", x.Boolean != nil}, {"Object", x.Object != nil}, {"List", x.List != nil}} {
		if k.on {
			out = append(out, k.name)
		}
	}
	return out
}

// addMixed puts the column of one kind to its attribute.
func (m *Model) addMixed(f *Field, v *ir.Variant) {
	x := m.mixed(v.Of)
	switch v.Kind {
	case "text":
		x.Text = f
	case "number":
		x.Number = f
	case "boolean":
		x.Boolean = f
	default:
		x.Object = f
	}
}

func (m *Model) mixed(wire string) *Mixed {
	for _, x := range m.Mixed {
		if x.Wire == wire {
			return x
		}
	}
	x := &Mixed{Wire: wire, Name: naming.Exported(wire)}
	m.Mixed = append(m.Mixed, x)
	return x
}

// addNormalRelation is addRelation for a table in third normal form.
func addNormalRelation(m *Model, rel ir.Relation, classOf func(string) *Model) {
	column := rel.JoinColumn
	key := &Field{Name: naming.Exported(column), Column: column, Base: TString, GoType: "*string", DBType: "varchar(100)"}
	target := classOf(rel.TargetKey)
	minItems := 0
	if rel.MinItems != nil {
		minItems = *rel.MinItems
	}
	wire := cmp.Or(rel.Wire, rel.Property)
	switch rel.Kind {
	case ir.RelOneToMany:
		ch := &Child{Wire: wire, Name: naming.Exported(rel.Property), Model: target, MinItems: minItems, Refused: rel.Refused, Of: rel.Reference}
		m.Children = append(m.Children, ch)
		if rel.Variant != "" {
			ch.Mixed = true
			m.mixed(rel.Variant).List = ch
		}
	case ir.RelManyToOneOwner:
		key.Role = RoleOwnerFK
		if !rel.Nullable {
			key.GoType, key.NotNull = "string", true
		}
		m.Owner, m.OwnerModel = key, target
		m.Fields = append(m.Fields, key)
	case ir.RelManyToOneRef:
		key.Role = RoleRefFK
		ref := &Ref{Wire: wire, Name: naming.Exported(rel.Property), FK: key, Model: target, Refused: rel.Refused, Of: rel.Reference, Required: rel.Required}
		if rel.Checks != "" {
			ref.Checks = classOf(rel.Checks)
		}
		m.Fields = append(m.Fields, key)
		m.Refs = append(m.Refs, ref)
	case ir.RelSelfMany:
		m.nest().Wire, m.nest().Name, m.nest().MinItems = wire, naming.Exported(rel.Property), minItems
	case ir.RelSelfParent:
		key.Role = RoleParent
		m.nest().Parent = key
		m.Fields = append(m.Fields, key)
	case ir.RelSelfRoot:
		key.Role = RoleRoot
		m.nest().Root = key
		m.Fields = append(m.Fields, key)
	}
}

func (m *Model) nest() *Nest {
	if m.Nest == nil {
		m.Nest = &Nest{}
	}
	return m.Nest
}

// nameKeys makes sure that a key and the row it leads to have no field of the same name. GORM looks for
// the key of an association in the other table first: with QuoteItemID in both, it would take what an
// item refers to for something that belongs to the item, and write the wrong column.
func nameKeys(models []*Model) {
	done := map[*Model]bool{}
	var name func(m *Model)
	name = func(m *Model) {
		if done[m] {
			return
		}
		done[m] = true
		for _, ch := range m.Children {
			name(ch.Model)
		}
		for _, rf := range m.Refs {
			name(rf.Model) // its keys have their names before ours are chosen
			for i := 2; hasField(rf.Model, rf.FK.Name); i++ {
				if rf.FK.Name = "KeyOf" + rf.Name; hasField(rf.Model, rf.FK.Name) {
					rf.FK.Name += strconv.Itoa(i)
				}
			}
		}
	}
	for _, m := range models {
		name(m)
	}
}

func hasField(m *Model, name string) bool {
	return slices.ContainsFunc(m.Fields, func(f *Field) bool { return f.Name == name })
}

// reachable are the models of a record, each once, the record first.
func reachable(root *Model) []*Model {
	var out []*Model
	seen := map[*Model]bool{}
	var walk func(m *Model)
	walk = func(m *Model) {
		if seen[m] {
			return
		}
		seen[m] = true
		out = append(out, m)
		for _, rf := range m.Refs {
			walk(rf.Model)
		}
		for _, ch := range m.Children {
			walk(ch.Model)
		}
	}
	walk(root)
	return out
}

// Value is the column of a list of plain values of one kind; nil for one of several kinds.
func (m *Model) Value() *Field {
	if !m.List || len(m.Mixed) > 0 {
		return nil
	}
	i := slices.IndexFunc(m.Fields, func(f *Field) bool { return f.Role == RoleValue })
	return m.Fields[i]
}

// Several is what a row of a list of values of several kinds holds; nil for one of one kind.
func (m *Model) Several() *Mixed {
	if !m.List || len(m.Mixed) == 0 {
		return nil
	}
	return m.Mixed[0]
}

// ItemType is the Go type of one element of a collection in a request.
func (c *Child) ItemType() string {
	switch {
	case !c.Model.List:
		return "*" + c.Model.InputName()
	case c.Model.Several() != nil:
		return "tree.Any"
	}
	return c.Model.Value().WireType()
}

// ShownType is the Go type of one element of a collection in a response.
func (c *Child) ShownType() string {
	if c.Model.List {
		return c.ItemType()
	}
	return c.Model.Class + "Response"
}

// Maker is the method that makes the rows of an input: with rows inside of rows it also says where
// each of them is.
func (m *Model) Maker() string {
	if m.Nest != nil {
		return "toTree"
	}
	return "toModel"
}

// WireChildren are the collections with a name in JSON of their own.
func (m *Model) WireChildren() []*Child {
	return slices.DeleteFunc(slices.Clone(m.Children), func(c *Child) bool { return c.Mixed })
}

// Comment is what the database says about a table: where in the spec it comes from.
func (m *Model) Comment() string {
	more := ""
	if n := len(m.Keys); n > 1 {
		more = " …"
	}
	return m.Keys[0] + more
}

// CheckedModels are the references of r to records that have to be there.
func (r *Resource) CheckedModels() []*Model {
	var out []*Model
	for _, m := range r.Models {
		for _, rf := range m.Refs {
			if rf.Checks != nil && !slices.Contains(out, rf.Model) {
				out = append(out, rf.Model)
			}
		}
	}
	return out
}

// NeedsOthers reports whether a new record has to refer to another one that is there, so that a
// payload made up by itself cannot be created.
func (r *Resource) NeedsOthers() bool {
	return r.RequiresResourceRefs() || slices.ContainsFunc(r.Root.Refs, func(rf *Ref) bool { return rf.Checks != nil && rf.Required })
}
