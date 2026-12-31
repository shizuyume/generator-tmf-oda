// Package gen turns a bridge document into the data the templates render: Go
// models (one per resolved class), their columns, wire names and relations, and
// per-resource service metadata. Every decision a template would otherwise make
// with string tricks is made here, in tested Go.
package gen

import (
	"cmp"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"tmfoda/internal/ir"
	"tmfoda/internal/naming"
	"tmfoda/internal/plan"
)

// Base types a field can have.
const (
	TString  = "string"
	TInt     = "int64"
	TFloat   = "float64"
	TBool    = "bool"
	TTime    = "time"
	TDecimal = "decimal"
	TJSON    = "json"
)

// Field roles. A field with a role is handled by generated plumbing, not by the
// generic scalar mapping.
const (
	RolePK            = "pk"     // primary key
	RoleWireID        = "wireID" // refId: the wire "id" of a child or ref
	RoleType          = "type"   // @type
	RoleSchemaLoc     = "schemaLocation"
	RoleBaseType      = "baseType"
	RoleDeletedAt     = "deletedAt"
	RoleDeletedBy     = "deletedBy"
	RoleDeletedReason = "deletedReason"
	RoleCreated       = "created"
	RoleUpdated       = "updated"
	RoleSortOrder     = "sortOrder"
	RoleRowVersion    = "rowVersion"
	RoleOwnerFK       = "ownerFK"
	RoleRefFK         = "refFK"
	// Of tables in third normal form (normal.go).
	RoleParent = "parent" // the row of the same table it is inside of
	RoleRoot   = "root"   // the one all of them are in
	RoleKind   = "kind"   // one kind of value of an attribute that has several
	RoleValue  = "value"  // the value of a row of a list
)

// Field is one column of a model.
type Field struct {
	Name      string // Go field name
	Column    string // SQL column
	Wire      string // JSON name; empty when the field is not on the wire
	Base      string // one of the T* constants
	GoType    string // Go type in the model, e.g. *string
	DBType    string // SQL type
	NotNull   bool
	Default   string // SQL default literal, empty for none
	Enum      []string
	JSONArray bool // TJSON: the wire value must be an array (else an object)
	Required  bool // required in a create payload
	Role      string
	IsVersion bool // the "version" of a ref or an entry, managed by the server
	// Initial is the value of a new record when the client sends none.
	Initial     string
	Description string

	// Of a domain definition (app.go).
	Managed    bool              // only the service writes it
	AutoNumber string            // pattern of its numbers
	Label      string            // what it is called; may be empty, as for the others
	Labels     map[string]string // what its values are called
	Personal   bool              // somebody's own data (of a domain definition)
	Format     string            // date, time or file: how the text is to be read
	File       *FileRule
}

// OnWire reports whether the field is part of the JSON representation.
func (f *Field) OnWire() bool { return f.Wire != "" }

// Child is a one-to-many collection.
type Child struct {
	Wire     string // property name
	Name     string // Go field name
	Model    *Model
	MinItems int
	Label    string // of a domain definition (app.go)

	// Of tables in third normal form (normal.go).
	Mixed   bool     // the list form of a mixed attribute
	Of      string   // what the elements are only references to
	Refused []string // what it has that is kept with the record itself
}

// Ref is a many-to-one reference: an owned ref row (Resource=false) or another
// root resource of the same API (Resource=true).
type Ref struct {
	Wire     string
	Name     string // Go field name of the association
	FK       *Field // the FK column on the owning model
	Model    *Model
	Resource bool
	Required bool
	// Projected wire properties of a resource reference (tmfgen projectedProps).
	Projected []string
	// For resource references: the target's path segment and whether it has a
	// name column (projected into the reference).
	TargetSegment string
	TargetName    *Field
	TargetClass   string

	// Of a domain definition (app.go).
	Label   string
	Where   []Cond // values the record referred to has to have
	Itself  Rule   // which records can be chosen (choice.go), Where among it
	Beside  Rule   // which of them go with what else the record refers to
	Managed bool   // only the service writes it
	Mine    bool   // whoever makes the record, when the request does not say

	// Of tables in third normal form (normal.go).
	Checks  *Model   // the record of this API it is about has to be there
	Of      string   // what it is only a reference to
	Refused []string // what that has that is kept with the record itself
}

// Model is one table / Go struct.
type Model struct {
	Class      string
	Table      string
	Kind       string // root, child, ref
	RefLike    bool   // child that is a reference wrapper (echoes client href)
	Refers     string // of a reference: what the spec calls it (CategoryRef), whatever name was left for its class
	Fields     []*Field
	Children   []*Child
	Refs       []*Ref
	Owner      *Field // owner FK for children
	OwnerModel *Model
	SoftDelete bool
	Keys       []string // bridge entity keys that resolved to this class
	Unique     []*Field // texts no two live records may share
	UniqueSets []UniqueSet
	Once       []*Once    // of which there is at most one live record
	LookUps    [][]string // columns that records are looked up by, together

	// Of tables in third normal form (normal.go).
	Full  bool
	List  bool // a row is one value of a list
	Mixed []*Mixed
	Nest  *Nest
}

// Field returns the field with the given role, or nil.
func (m *Model) FieldByRole(role string) *Field {
	for _, f := range m.Fields {
		if f.Role == role {
			return f
		}
	}
	return nil
}

// WireFields returns the scalar fields on the wire, in column order.
func (m *Model) WireFields() []*Field {
	var out []*Field
	for _, f := range m.Fields {
		if f.OnWire() {
			out = append(out, f)
		}
	}
	return out
}

// Component is one TMF API: its models and resources.
type Component struct {
	Package       string // tmf736
	TMF           string
	Title         string
	SpecVersion   string
	VersionMajor  int
	BasePath      string // without leading slash
	Exchange      string
	Models        []*Model // sorted by class
	Resources     []*Resource
	Listeners     []ir.Listener
	Hub           bool
	Access        bool // GET /access is free for the platform
	Warnings      []string
	SeedOrder     []*Resource
	Full          bool // the tables are in third normal form (normal.go)
	Exceptions    []ir.Exception
	References    []ir.CutOff
	modelsByClass map[string]*Model

	// Of a domain definition (app.go, security.go, forms.go).
	Language string
	TimeZone string
	Parts    []string  // Part…
	Security *Security // nil: callers and their rights come from outside
	Audit    *Audit
	Forms    []*Form

	// Behavior is what a behavior file says about a TMF API (behavior.go); nil = nothing.
	Behavior *Behavior
}

// Ops are the operations a resource declares.
type Ops struct{ List, Create, Retrieve, Update, Delete bool }

// Actions names the operations as permissions do.
func (o Ops) Actions() []string {
	var out []string
	for _, a := range []struct {
		on   bool
		name string
	}{{o.List, "list"}, {o.Retrieve, "read"}, {o.Create, "create"}, {o.Update, "update"}, {o.Delete, "delete"}} {
		if a.on {
			out = append(out, a.name)
		}
	}
	return out
}

// Resource is one API resource with its aggregate.
type Resource struct {
	Name        string // PartyRevSharingAlgorithm
	Package     string // partyrevsharingalgorithm
	Segment     string // partyRevSharingAlgorithm
	Description string
	Root        *Model
	Models      []*Model // root first, then every model reachable from it
	OwnModels   []*Model // models whose struct lives in this resource's model file
	Ops         Ops
	CreateProps []string          // wire properties accepted on create (nil = all, empty = none)
	UpdateProps []string          // wire properties accepted on PATCH (nil = all, empty = none)
	Events      map[string]string // event kind → event name
	StateField  *Field
	Seeds       []string // JSON objects (compact)
	Preloads    []Preload

	// Of a domain definition (app.go).
	SeedProps []string // wire properties examples may set, managed ones too (nil = all)
	Files     []*Field // attributes that hold a file
	Actions   []*Action
	History   *History
	Visible   *Visible
	Audited   bool
	Editable  []string // the statuses in which PATCH and DELETE take a record; none = all
}

// Preload is one GORM preload path, ordered by sort_order for collections.
type Preload struct {
	Path    string
	Wire    string // the top-level attribute it is part of
	Ordered bool
}

// Build converts a bridge document into a component.
func Build(doc *ir.Document) (*Component, error) {
	for _, p := range doc.Plans {
		if len(p.Nested) > 0 && string(p.Nested) != "null" {
			return nil, fmt.Errorf("%s: nested routes are not supported by the Go generator yet; emit without nestedRoutes (the resource is then served flat, as tmfgen does by default)", p.Resource)
		}
	}
	if doc.Options.RefStrategy != "" && doc.Options.RefStrategy != "table" {
		return nil, fmt.Errorf("refStrategy %q is not supported by the Go generator (use table)", doc.Options.RefStrategy)
	}
	m := doc.IR.Meta
	major := 0
	fmt.Sscanf(m.VersionMajor, "%d", &major)
	c := &Component{
		Package: plan.ComponentPackage(m), TMF: m.TMFNumber, Title: m.SpecTitle, SpecVersion: m.SpecVersion,
		VersionMajor: major, BasePath: strings.Trim(m.BasePath, "/"), Exchange: m.EventExchange,
		Listeners: doc.IR.Listeners, Hub: doc.IR.Hub.Present, Warnings: doc.Warnings,
		Full: doc.Full(), Exceptions: doc.Exceptions, References: doc.References,
		modelsByClass: map[string]*Model{},
	}
	if c.Full {
		c.addPart(PartTree)
	}

	entities := map[string]ir.Entity{}
	for _, p := range doc.Plans {
		for _, e := range p.Entities {
			entities[e.Key] = e
		}
	}
	// Pass 1: one model per resolved class, fields from the first entity seen.
	for _, p := range doc.Plans {
		for _, e := range p.Entities {
			n := doc.Names[e.Key]
			if mdl, ok := c.modelsByClass[n.ClassName]; ok {
				mdl.Keys = append(mdl.Keys, e.Key)
				continue
			}
			mdl, err := buildModel(e, n, c.Full)
			if err != nil {
				return nil, err
			}
			c.modelsByClass[n.ClassName] = mdl
		}
	}
	// Pass 2: relations.
	classOf := func(key string) *Model { return c.modelsByClass[doc.Names[key].ClassName] }
	done := map[*Model]bool{}
	for _, p := range doc.Plans {
		for _, e := range p.Entities {
			mdl := classOf(e.Key)
			if done[mdl] {
				continue
			}
			done[mdl] = true
			for _, rel := range e.Relations {
				if c.Full {
					addNormalRelation(mdl, rel, classOf)
					continue
				}
				if err := addRelation(c, mdl, rel, classOf, entities); err != nil {
					return nil, fmt.Errorf("%s.%s: %w", e.Key, rel.Property, err)
				}
			}
		}
	}
	for _, mdl := range c.modelsByClass {
		if err := checkUnique(mdl); err != nil {
			return nil, err
		}
		c.Models = append(c.Models, mdl)
	}
	slices.SortFunc(c.Models, func(a, b *Model) int { return strings.Compare(a.Class, b.Class) })
	if c.Full {
		nameKeys(c.Models)
	}

	// Resources.
	owned := map[*Model]bool{}
	for _, p := range doc.Plans {
		r, _ := doc.Resource(p.Resource)
		res, err := buildResource(c, r, classOf(p.Root().Key))
		if err != nil {
			return nil, err
		}
		for _, mdl := range res.Models {
			if !owned[mdl] {
				owned[mdl] = true
				res.OwnModels = append(res.OwnModels, mdl)
			}
		}
		c.Resources = append(c.Resources, res)
	}
	// Resource references: resolve the target segment, and seed in dependency
	// order (a referenced resource first).
	segByRoot := map[*Model]string{}
	for _, r := range c.Resources {
		segByRoot[r.Root] = r.Segment
	}
	for _, mdl := range c.Models {
		for _, rf := range mdl.Refs {
			if rf.Resource {
				rf.TargetSegment = segByRoot[rf.Model]
				rf.TargetName = rf.Model.WireField("name")
				rf.TargetClass = rf.Model.Class
			}
		}
	}
	if err := c.applyApp(doc.App); err != nil {
		return nil, err
	}
	if err := c.applyBehavior(doc); err != nil {
		return nil, err
	}
	if doc.Solution != nil {
		c.joins(doc.Solution.References)
		if err := c.leavesCapabilities(); err != nil {
			return nil, err
		}
		if err := c.applySteps(doc); err != nil {
			return nil, err
		}
	} else if err := alone(doc.App); err != nil {
		return nil, err
	}
	c.SeedOrder = seedOrder(c.Resources)
	// A spec resource whose path is "hub" or "listener" owns that route; the
	// platform endpoints step aside (gin would panic on a duplicate route).
	c.Access = true
	for _, r := range c.Resources {
		switch r.Segment {
		case "access":
			c.Access = false
			c.Warnings = append(c.Warnings, r.Name+": the resource path /access belongs to the spec; the endpoint that tells callers what they may do is not registered")
		case "hub":
			if c.Hub {
				c.Hub = false
				c.Warnings = append(c.Warnings, r.Name+": the resource path /hub is the spec's own resource; the generated hub endpoints are not registered for this API")
			}
		case "listener":
			if len(c.Listeners) > 0 {
				c.Listeners = nil
				c.Warnings = append(c.Warnings, r.Name+": the resource path /listener belongs to the spec; listener endpoints are not registered")
			}
		}
	}
	return c, nil
}

// leavesCapabilities refuses a resource at /capabilities: there a component of a solution says what it
// can do (02-daftar-kemampuan.md, 3.6), and gin takes no second route at one address.
func (c *Component) leavesCapabilities() error {
	for _, r := range c.Resources {
		if r.Segment == "capabilities" {
			return fmt.Errorf("%s: the address /capabilities is where a component of a solution says what it can do; give the resource another path", r.Name)
		}
	}
	return nil
}

func buildModel(e ir.Entity, n ir.Name, full bool) (*Model, error) {
	mdl := &Model{Class: n.ClassName, Table: n.TableName, Kind: e.Kind, RefLike: e.RefLike, Refers: e.TargetRef, SoftDelete: e.SoftDelete, Keys: []string{e.Key}, Full: full, List: e.List}
	required := map[string]bool{}
	for _, r := range e.RequiredFields {
		required[r] = true
	}
	for _, col := range e.Columns {
		f, err := buildField(e, col)
		if err != nil {
			return nil, fmt.Errorf("%s.%s: %w", e.Key, col.Name, err)
		}
		if f == nil {
			continue
		}
		if f.OnWire() && required[f.Wire] {
			f.Required = true
		}
		mdl.Fields = append(mdl.Fields, f)
		if col.Variant != nil {
			mdl.addMixed(f, col.Variant)
		}
	}
	if e.Kind == ir.KindRoot {
		// The version of the record itself is an ordinary attribute of the API (it is in the
		// request bodies of the spec, and the CTK changes it): only a first value is ours.
		for _, f := range mdl.Fields {
			if f.IsVersion {
				f.IsVersion, f.Initial = false, "1.0"
			}
		}
		// Optimistic lock (parity sheet X-11). Not named "version": TMF resources
		// often have a spec field called version.
		mdl.Fields = append(mdl.Fields, &Field{Name: "RowVersion", Column: "row_version", Base: TInt, GoType: "int64",
			DBType: "bigint", NotNull: true, Default: "0", Role: RoleRowVersion})
	}
	return mdl, nil
}

func buildField(e ir.Entity, col ir.Column) (*Field, error) {
	f := &Field{Name: naming.Exported(col.Name), Column: naming.Snake(col.Name), Description: col.Description, IsVersion: col.IsVersion}
	for _, v := range col.EnumValues {
		f.Enum = append(f.Enum, fmt.Sprint(v))
	}
	switch {
	case col.Primary:
		f.Role, f.Name, f.Column = RolePK, "ID", "id"
	case col.DeleteDate:
		f.Role = RoleDeletedAt
	case col.CreateDate:
		f.Role = RoleCreated
	case col.UpdateDate:
		f.Role = RoleUpdated
	case col.Housekeeping && col.Name == "deletedBy":
		f.Role = RoleDeletedBy
	case col.Housekeeping && col.Name == "deletedReason":
		f.Role = RoleDeletedReason
	case col.Housekeeping && (col.Name == "sortOrder" || col.Name == "rowOrder"): // the spec may have a sortOrder too
		f.Role = RoleSortOrder
	case col.Housekeeping:
		return nil, fmt.Errorf("unknown housekeeping column")
	case col.Expose == "@type":
		f.Role = RoleType
	case col.Expose == "@schemaLocation":
		f.Role = RoleSchemaLoc
	case col.Expose == "@baseType":
		f.Role = RoleBaseType
	case e.Kind != ir.KindRoot && col.SourceProp == "id":
		f.Role = RoleWireID
	case col.Variant != nil:
		f.Role = RoleKind
	case e.List && !col.Primary:
		f.Role = RoleValue
	}

	// Wire name: the root PK is "id"; child/ref PKs are surrogates and stay off
	// the wire (their wire id is the refId column). Housekeeping stays internal.
	switch {
	case f.Role == RolePK && e.Kind == ir.KindRoot:
		f.Wire = "id"
	case f.Role == RolePK, f.Role == RoleKind, f.Role == RoleValue, col.Housekeeping:
	default:
		f.Wire = col.WireName()
	}

	spec := col.Spec
	if spec == nil {
		spec = &ir.ColumnSpec{}
	}
	switch {
	case col.TSType == "Date":
		f.Base, f.DBType = TTime, "timestamptz"
	case spec.Type == "numeric" && col.Variant != nil:
		f.Base, f.DBType = TDecimal, "numeric" // whatever number a client has
	case spec.Type == "numeric":
		p, s := spec.Precision, spec.Scale
		if p == 0 {
			p, s = 18, 2
		}
		f.Base, f.DBType = TDecimal, fmt.Sprintf("numeric(%d,%d)", p, s)
	case spec.Type == "jsonb" || spec.Type == "simple-json":
		f.Base, f.DBType, f.JSONArray = TJSON, "jsonb", strings.HasSuffix(col.TSType, "[]")
	case spec.Type == "boolean":
		f.Base, f.DBType = TBool, "boolean"
	case spec.Type == "int" || spec.Type == "integer" || spec.Type == "bigint":
		// Integers without a format are stored as bigint: a 32-bit column would
		// turn an out-of-range value into a 500.
		f.Base, f.DBType = TInt, "bigint"
	case spec.Type == "float" || spec.Type == "double precision" || spec.Type == "real":
		f.Base, f.DBType = TFloat, "double precision"
	case spec.Type == "text":
		f.Base, f.DBType = TString, "text"
	case spec.Type == "varchar":
		f.Base = TString
		n := spec.Length
		// Every identifier column is varchar(100), fixing tmfgen's 36/100 mix.
		if f.Role == RolePK || f.Role == RoleWireID || n == 36 {
			n = 100
		}
		if n == 0 {
			n = 255
		}
		f.DBType = fmt.Sprintf("varchar(%d)", n)
	default:
		return nil, fmt.Errorf("unsupported column type tsType=%q db=%q", col.TSType, spec.Type)
	}

	switch f.Role {
	case RolePK:
		f.NotNull = true
	case RoleCreated, RoleUpdated:
		f.NotNull, f.Default = true, "now()"
	case RoleType:
		if d, ok := spec.Default.(string); ok && d != "" {
			f.NotNull, f.Default = true, sqlString(d)
		}
	default:
		f.NotNull = !spec.Nullable && !col.Optional && e.Kind == ir.KindRoot
	}
	f.GoType = goType(f)
	return f, nil
}

func goType(f *Field) string {
	if f.Role == RolePK || f.Role == RoleRowVersion {
		if f.Base == TInt {
			return "int64"
		}
		return "string"
	}
	switch f.Base {
	case TJSON:
		return "json.RawMessage"
	case TTime:
		return "*time.Time"
	case TDecimal:
		return "*tmf.Decimal"
	case TString:
		return "*string"
	case TInt:
		return "*int64"
	case TFloat:
		return "*float64"
	case TBool:
		return "*bool"
	}
	return "any"
}

func addRelation(c *Component, mdl *Model, rel ir.Relation, classOf func(string) *Model, entities map[string]ir.Entity) error {
	switch rel.Kind {
	case ir.RelOneToMany:
		target := classOf(rel.TargetKey)
		if target == nil {
			return fmt.Errorf("unknown target %s", rel.TargetKey)
		}
		ch := &Child{Wire: rel.Property, Name: naming.Exported(rel.Property), Model: target}
		if rel.MinItems != nil {
			ch.MinItems = *rel.MinItems
		}
		mdl.Children = append(mdl.Children, ch)
	case ir.RelManyToOneOwner:
		owner := classOf(rel.TargetKey)
		if owner == nil {
			return fmt.Errorf("unknown owner %s", rel.TargetKey)
		}
		if mdl.Owner != nil {
			return nil // merged class: the owner FK is already set
		}
		mdl.Owner = &Field{Name: naming.Exported(rel.Property) + "ID", Column: naming.Snake(rel.Property) + "_id",
			Base: TString, GoType: "string", DBType: "varchar(100)", NotNull: true, Role: RoleOwnerFK}
		mdl.OwnerModel = owner
		mdl.Fields = append(mdl.Fields, mdl.Owner)
	case ir.RelManyToOneRef, "many-to-one-resource":
		target := classOf(rel.TargetKey)
		if target == nil {
			return fmt.Errorf("unknown target %s", rel.TargetKey)
		}
		fk := &Field{Name: naming.Exported(rel.Property) + "ID", Column: naming.Snake(rel.Property) + "_id",
			Base: TString, GoType: "*string", DBType: "varchar(100)", Role: RoleRefFK}
		ref := &Ref{Wire: rel.Property, Name: naming.Exported(rel.Property), FK: fk, Model: target, Resource: rel.Kind != ir.RelManyToOneRef}
		if ref.Resource {
			ref.Projected = []string{"id", "href", "name", "@referredType"}
		}
		mdl.Fields = append(mdl.Fields, fk)
		mdl.Refs = append(mdl.Refs, ref)
	default:
		return fmt.Errorf("unsupported relation kind %q", rel.Kind)
	}
	return nil
}

// checkUnique rejects a model whose Go names, columns or wire names collide.
func checkUnique(m *Model) error {
	names, cols, wires := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, f := range m.Fields {
		if names[f.Name] || cols[f.Column] {
			return fmt.Errorf("model %s: duplicate field %s / column %s", m.Class, f.Name, f.Column)
		}
		names[f.Name], cols[f.Column] = true, true
		if f.OnWire() {
			if wires[f.Wire] {
				return fmt.Errorf("model %s: duplicate wire name %q", m.Class, f.Wire)
			}
			wires[f.Wire] = true
		}
	}
	for _, ch := range m.Children {
		if names[ch.Name] || wires[ch.Wire] {
			return fmt.Errorf("model %s: collection %s collides with a field", m.Class, ch.Wire)
		}
		names[ch.Name], wires[ch.Wire] = true, true
	}
	for _, r := range m.Refs {
		if names[r.Name] || wires[r.Wire] {
			return fmt.Errorf("model %s: reference %s collides with a field", m.Class, r.Wire)
		}
		names[r.Name], wires[r.Wire] = true, true
	}
	if m.Nest != nil && (names[m.Nest.Name] || wires[m.Nest.Wire]) {
		return fmt.Errorf("model %s: collection %s collides with a field", m.Class, m.Nest.Wire)
	}
	return nil
}

func buildResource(c *Component, r ir.Resource, root *Model) (*Resource, error) {
	res := &Resource{
		Name: r.Name, Package: plan.ResourcePackage(r), Segment: r.PathSegment, Description: r.Description,
		Root: root, Events: map[string]string{},
	}
	res.Ops = Ops{List: r.Operations["list"] != nil, Create: r.Operations["create"] != nil,
		Retrieve: r.Operations["retrieve"] != nil, Update: r.Operations["update"] != nil, Delete: r.Operations["delete"] != nil}
	if r.CreateShape != nil {
		// A required property is always accepted, even when the spec forgot to
		// list it in the payload schema (TMF688 requires "id" but omits it).
		res.CreateProps = r.CreateShape.Properties
		for _, k := range r.CreateShape.Required {
			if res.CreateProps != nil && !slices.Contains(res.CreateProps, k) {
				res.CreateProps = append(res.CreateProps, k)
			}
		}
		// On create, the payload schema decides what is required (the resource
		// schema may require "id", which the server assigns).
		req := map[string]bool{}
		for _, k := range r.CreateShape.Required {
			req[k] = true
		}
		for _, f := range root.Fields {
			if f.OnWire() {
				f.Required = req[f.Wire]
			}
		}
	} else {
		for _, f := range root.Fields {
			if f.OnWire() && f.NotNull && f.Default == "" && f.Role == "" {
				f.Required = true
			}
		}
	}
	if r.UpdateShape != nil {
		res.UpdateProps = r.UpdateShape.Properties
	}
	for _, ev := range r.NotificationEvents {
		res.Events[ev.EventKind] = ev.EventName
	}
	for _, f := range root.Fields {
		if f.Base == TString && (f.Wire == "lifecycleStatus" || f.Wire == "state" || f.Wire == "status") {
			res.StateField = f
			break
		}
	}
	for _, s := range r.SeedExamples {
		var v any
		if err := json.Unmarshal(s, &v); err != nil {
			return nil, fmt.Errorf("%s: seed example: %w", r.Name, err)
		}
		o, ok := v.(map[string]any)
		if !ok {
			continue
		}
		// An OpenAPI example object keeps the payload under "value".
		if inner, ok := o["value"].(map[string]any); ok && o["@type"] == nil && inner["@type"] != nil {
			v = inner
		}
		buf, _ := json.Marshal(v)
		res.Seeds = append(res.Seeds, string(buf))
	}

	if c.Full {
		res.Models = reachable(root) // package tree reads them, without preloads
		return res, nil
	}

	// Reachable models and preload paths (depth-first, deterministic). The plan
	// is a tree per resource, so the walk terminates; the depth guard only
	// protects against a malformed document.
	seen := map[*Model]bool{}
	var walk func(m *Model, path, wire string, depth int)
	walk = func(m *Model, path, wire string, depth int) {
		if depth > 8 {
			return
		}
		if !seen[m] {
			seen[m] = true
			res.Models = append(res.Models, m)
		}
		for _, rf := range m.Refs {
			p := join(path, rf.Name)
			top := cmp.Or(wire, rf.Wire)
			res.Preloads = append(res.Preloads, Preload{Path: p, Wire: top})
			if !rf.Resource {
				walk(rf.Model, p, top, depth+1)
			}
		}
		for _, ch := range m.Children {
			p := join(path, ch.Name)
			top := cmp.Or(wire, ch.Wire)
			res.Preloads = append(res.Preloads, Preload{Path: p, Wire: top, Ordered: ch.Model.FieldByRole(RoleSortOrder) != nil})
			walk(ch.Model, p, top, depth+1)
		}
	}
	walk(root, "", "", 0)
	for _, rr := range r.ResourceRefs {
		for _, rf := range root.Refs {
			if (rf.Resource || rr.External) && rf.Wire == rr.Name {
				rf.Required = rr.Required
			}
		}
	}
	return res, nil
}

func seedOrder(rs []*Resource) []*Resource {
	byRoot := map[*Model]*Resource{}
	for _, r := range rs {
		byRoot[r.Root] = r
	}
	var out []*Resource
	state := map[*Resource]int{} // 1 visiting, 2 done
	var visit func(r *Resource)
	visit = func(r *Resource) {
		if state[r] != 0 {
			return // done, or a reference cycle: keep the order found so far
		}
		state[r] = 1
		for _, m := range r.Models {
			for _, rf := range m.Refs {
				if dep := byRoot[rf.Model]; rf.Resource && dep != nil && dep != r {
					visit(dep)
				}
				if dep := byRoot[rf.Checks]; dep != nil && dep != r {
					visit(dep)
				}
			}
		}
		state[r] = 2
		out = append(out, r)
	}
	for _, r := range rs {
		visit(r)
	}
	return out
}

func join(a, b string) string {
	if a == "" {
		return b
	}
	return a + "." + b
}

func sqlString(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }

// Identifier shortens an SQL identifier (constraint or index name) to
// PostgreSQL's 63-byte limit with a stable hash suffix.
func Identifier(s string) string {
	if len(s) <= 63 {
		return s
	}
	sum := sha1.Sum([]byte(s))
	return strings.TrimRight(s[:54], "_") + "_" + hex.EncodeToString(sum[:])[:8]
}
