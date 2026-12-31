// Package domain reads an enterprise domain definition (YAML) and turns it into
// the same document the TMF bridge produces, so the rest of the generator is
// unchanged: a new domain (procurement, ERP, SAP integration, ...) is a YAML
// file, not a change to the generator core. No Node is needed for this input.
package domain

import (
	"bytes"
	"cmp"
	_ "embed"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"go.yaml.in/yaml/v3"

	"tmfoda/internal/ir"
	"tmfoda/internal/naming"
)

//go:embed domain.schema.json
var schemaJSON []byte

// Definition is a parsed domain file.
type Definition struct {
	Domain    string     `json:"domain"`
	Number    string     `json:"number"`
	Title     string     `json:"title"`
	Version   string     `json:"version"`
	BasePath  string     `json:"basePath"`
	Resources []Resource `json:"resources"`

	// What the service does beyond keeping data (docs/app-contract.md).
	Language string        `json:"language"`
	TimeZone string        `json:"timeZone"`
	Access   *ir.Access    `json:"access"`
	Audit    *ir.AuditSpec `json:"audit"`
	Forms    []ir.FormSpec `json:"forms"`
}

// Resource is one domain resource.
type Resource struct {
	Name        string           `json:"name"`
	Path        string           `json:"path"`
	Description string           `json:"description"`
	Fields      []Field          `json:"fields"`
	Collections []Collection     `json:"collections"`
	References  []Reference      `json:"references"`
	Operations  []string         `json:"operations"`
	Events      []string         `json:"events"`
	Examples    []map[string]any `json:"examples"`

	Unique  [][]string      `json:"unique"` // attributes and references no two live records share
	Label   string          `json:"label"`
	Plural  string          `json:"plural"`
	Visible *ir.VisibleSpec `json:"visible"`
	Actions []ir.ActionSpec `json:"actions"`
	History *ir.HistorySpec `json:"history"`
	Audit   *bool           `json:"audit"`
	Offers  []string        `json:"offers"` // create: making one is an action of a solution
	// Editable are the statuses in which a record can be changed and deleted; none = all of them.
	Editable []string `json:"editable"`
}

// Field is a scalar or free-form property.
type Field struct {
	Name        string   `json:"name"`
	Type        string   `json:"type"`
	Required    bool     `json:"required"`
	MaxLength   int      `json:"maxLength"`
	Precision   int      `json:"precision"`
	Scale       int      `json:"scale"`
	Enum        []string `json:"enum"`
	Description string   `json:"description"`
	Label       string   `json:"label"`

	Unique     bool              `json:"unique"`
	Managed    bool              `json:"managed"` // only the service writes it
	Initial    any               `json:"initial"`
	AutoNumber string            `json:"autoNumber"`
	Labels     map[string]string `json:"labels"` // what the values are called
	Accept     []string          `json:"accept"` // type file
	MaxSizeKb  int               `json:"maxSizeKb"`
	Public     bool              `json:"public"`
	Personal   bool              `json:"personal"`
}

// Collection is an owned list of rows.
type Collection struct {
	Name        string  `json:"name"`
	Label       string  `json:"label"`
	Description string  `json:"description"`
	MinItems    int     `json:"minItems"`
	Fields      []Field `json:"fields"`
}

// Reference points at another resource of the domain.
type Reference struct {
	Name     string `json:"name"`
	Resource string `json:"resource"`
	External bool   `json:"external"` // a record of another component of the solution
	Required bool   `json:"required"`
	Label    string `json:"label"`

	Where   ir.Condition `json:"where"`
	From    string       `json:"from"`
	Until   string       `json:"until"`
	Has     *ir.HasSpec  `json:"has"`
	Managed bool         `json:"managed"`
	Initial string       `json:"initial"` // me = whoever makes the record
}

// Load reads, validates and converts a domain file.
func Load(path string) (*ir.Document, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	def, err := Parse(data)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	doc, err := def.Document()
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	doc.IR.Meta.SourceSpec = path
	return doc, nil
}

// asWritten keeps a day without quotes (2026-01-31) the text it is, as the portal generator
// reads it: turned into a moment, an example would no longer fit its own field.
func asWritten(n *yaml.Node) {
	if n.Tag == "!!timestamp" {
		n.Tag = "!!str"
	}
	for _, c := range n.Content {
		asWritten(c)
	}
}

// Parse validates YAML against the embedded schema.
func Parse(data []byte) (*Definition, error) {
	js, err := validated(data, "domain.schema.json", schemaJSON)
	if err != nil {
		return nil, fmt.Errorf("invalid domain definition: %w", err)
	}
	var def Definition
	if err := json.Unmarshal(js, &def); err != nil {
		return nil, err
	}
	return &def, nil
}

// validated is a YAML file as JSON, when it is what the schema says.
func validated(data []byte, name string, schema []byte) ([]byte, error) {
	var tree yaml.Node
	if err := yaml.Unmarshal(data, &tree); err != nil {
		return nil, fmt.Errorf("parse yaml: %w", err)
	}
	asWritten(&tree)
	var raw any
	if err := tree.Decode(&raw); err != nil {
		return nil, fmt.Errorf("parse yaml: %w", err)
	}
	js, err := json.Marshal(raw)
	if err != nil {
		return nil, err
	}
	inst, err := jsonschema.UnmarshalJSON(bytes.NewReader(js))
	if err != nil {
		return nil, err
	}
	doc, err := jsonschema.UnmarshalJSON(bytes.NewReader(schema))
	if err != nil {
		return nil, err
	}
	c := jsonschema.NewCompiler()
	if err := c.AddResource(name, doc); err != nil {
		return nil, err
	}
	sch, err := c.Compile(name)
	if err != nil {
		return nil, err
	}
	return js, sch.Validate(inst)
}

// Document converts the definition to a bridge-equivalent document.
func (d *Definition) Document() (*ir.Document, error) {
	number := d.Number
	if number == "" {
		number = strings.ReplaceAll(d.Domain, "-", "")
	}
	title := d.Title
	if title == "" {
		title = d.Domain
	}
	major := strings.SplitN(d.Version, ".", 2)[0]
	doc := &ir.Document{
		BridgeVersion: ir.SupportedBridgeVersion,
		Options:       ir.BridgeOptions{RefStrategy: "table", SoftDelete: "roots"},
		Names:         map[string]ir.Name{},
		IR: ir.IR{Meta: ir.Meta{
			TMFNumber: number, SpecTitle: title, SpecVersion: d.Version, VersionMajor: major, Dialect: ir.DialectDomain,
			BasePath: strings.Trim(d.BasePath, "/"), BasePathSource: "domain definition", DatabaseType: "postgres",
			EventExchange: d.Domain + ".events", ServiceNameSuggestion: d.Domain + "-service",
		}},
	}
	names := map[string]bool{}
	for _, r := range d.Resources {
		if names[r.Name] {
			return nil, fmt.Errorf("resource %s defined twice", r.Name)
		}
		names[r.Name] = true
	}
	for _, r := range d.Resources {
		res, plan, err := d.resource(r, names)
		if err != nil {
			return nil, err
		}
		doc.IR.Resources = append(doc.IR.Resources, res)
		doc.Plans = append(doc.Plans, plan)
		for _, e := range plan.Entities {
			doc.Names[e.Key] = ir.Name{ClassName: className(e.Key), TableName: tableName(e.Key)}
		}
	}
	if err := doc.Validate(); err != nil {
		return nil, err
	}
	doc.App = d.app()
	return doc, nil
}

// app is what the definition says beyond its data; the names in it are looked up
// by internal/gen.
func (d *Definition) app() *ir.App {
	a := &ir.App{Language: cmp.Or(d.Language, "en"), TimeZone: cmp.Or(d.TimeZone, "UTC"), Access: d.Access, Audit: d.Audit,
		Forms: d.Forms, Resources: map[string]ir.AppResource{}}
	for i := range a.Forms {
		p := &a.Forms[i].Definition.Publish
		p.Ask = ir.Asks(p.RawAsk)
	}
	for _, r := range d.Resources {
		res := ir.AppResource{Label: r.Label, Plural: r.Plural, Unique: r.Unique, Visible: r.Visible, Actions: r.Actions, History: r.History, Audit: r.Audit, Offers: r.Offers, Editable: r.Editable,
			Fields: map[string]ir.AppField{}, References: map[string]ir.AppReference{}, Collections: map[string]ir.AppCollection{}}
		for i := range res.Actions {
			res.Actions[i].Ask = ir.Asks(res.Actions[i].RawAsk)
		}
		for _, f := range r.Fields {
			own := ir.AppField{Unique: f.Unique, Managed: f.Managed || f.AutoNumber != "" || f.Type == "file", Initial: f.Initial,
				AutoNumber: f.AutoNumber, Accept: f.Accept, MaxSizeKb: f.MaxSizeKb, Public: f.Public, Label: f.Label, Labels: f.Labels, Personal: f.Personal}
			if f.Type == "date" || f.Type == "time" || f.Type == "file" {
				own.Format = f.Type
			}
			res.Fields[f.Name] = own
		}
		for _, ref := range r.References {
			res.References[ref.Name] = ir.AppReference{Label: ref.Label, Where: ref.Where, From: ref.From, Until: ref.Until, Has: ref.Has, Managed: ref.Managed, Mine: ref.Initial == "me"}
		}
		for _, c := range r.Collections {
			own := ir.AppCollection{Label: c.Label, Fields: map[string]ir.AppField{}}
			for _, f := range c.Fields {
				own.Fields[f.Name] = ir.AppField{Label: f.Label, Labels: f.Labels, Personal: f.Personal}
			}
			res.Collections[c.Name] = own
		}
		a.Resources[r.Name] = res
	}
	return a
}

// free refuses a name the generated code has another use for: every record answers with its
// href, and every row, that of an entry too, knows its tableName.
func (r Resource) free() error {
	bad := func(in, name string) error {
		return fmt.Errorf("%s.%s: the service needs this name itself; give the attribute another one", in, name)
	}
	names := []string{}
	for _, f := range r.Fields {
		names = append(names, f.Name)
	}
	for _, ref := range r.References {
		names = append(names, ref.Name)
	}
	for _, c := range r.Collections {
		names = append(names, c.Name)
		if slices.ContainsFunc(c.Fields, func(f Field) bool { return f.Name == "tableName" }) {
			return bad(r.Name+"."+c.Name, "tableName")
		}
	}
	for _, name := range names {
		if name == "href" || name == "tableName" {
			return bad(r.Name, name)
		}
	}
	return nil
}

func (d *Definition) resource(r Resource, known map[string]bool) (ir.Resource, ir.Plan, error) {
	if err := r.free(); err != nil {
		return ir.Resource{}, ir.Plan{}, err
	}
	path := r.Path
	if path == "" {
		path = strings.ToLower(r.Name[:1]) + r.Name[1:]
	}
	ops := r.Operations
	if ops == nil {
		ops = ir.OperationKeys
	}
	res := ir.Resource{Name: r.Name, SpecName: r.Name, CamelName: path, KebabName: naming.Kebab(r.Name),
		TableName: naming.Snake(r.Name), PathSegment: path, Description: r.Description,
		Operations: map[string]*ir.Operation{}, Paths: ir.Paths{Collection: "/" + path, Item: "/" + path + "/{id}"}}
	for _, op := range ops {
		res.Operations[op] = &ir.Operation{OperationID: op + r.Name}
	}
	events := r.Events
	if events == nil {
		events = []string{"Create", "AttributeValueChange", "StateChange", "Delete"}
	}
	for _, ev := range events {
		name := strings.ToLower(r.Name[:1]) + r.Name[1:] + ev + "Event"
		res.NotificationEvents = append(res.NotificationEvents, ir.Event{EventName: name, EventKind: ev})
	}
	for _, ex := range r.Examples {
		data, _ := json.Marshal(ex)
		res.SeedExamples = append(res.SeedExamples, data)
	}

	root := ir.Entity{Key: r.Name, Kind: ir.KindRoot, SoftDelete: true, Audit: true}
	root.Columns = append(root.Columns, ir.Column{Name: "id", TSType: "string", Primary: true, Spec: &ir.ColumnSpec{Type: "varchar", Length: 100}})
	var required []string
	for _, f := range r.Fields {
		col, err := column(f, true)
		if err != nil {
			return res, ir.Plan{}, fmt.Errorf("%s.%s: %w", r.Name, f.Name, err)
		}
		root.Columns = append(root.Columns, col)
		if f.Required {
			required = append(required, f.Name)
		}
	}
	root.Columns = append(root.Columns,
		ir.Column{Name: "deletedAt", TSType: "Date", DeleteDate: true, Optional: true, Housekeeping: true},
		ir.Column{Name: "deletedBy", TSType: "string", Housekeeping: true, Optional: true, Spec: &ir.ColumnSpec{Type: "varchar", Length: 100, Nullable: true}},
		ir.Column{Name: "deletedReason", TSType: "string", Housekeeping: true, Optional: true, Spec: &ir.ColumnSpec{Type: "varchar", Length: 255, Nullable: true}},
		ir.Column{Name: "createdDate", TSType: "Date", CreateDate: true, Housekeeping: true},
		ir.Column{Name: "lastUpdate", TSType: "Date", UpdateDate: true, Housekeeping: true},
	)
	root.RequiredFields = required
	res.Required = required
	res.CreateShape = &ir.Shape{Required: required}

	plan := ir.Plan{Resource: r.Name}
	for _, c := range r.Collections {
		key := r.Name + "." + c.Name
		child := ir.Entity{Key: key, Kind: ir.KindChild, OwnerKey: r.Name, OwnerField: c.Name}
		child.Columns = append(child.Columns,
			ir.Column{Name: "id", TSType: "string", Primary: true, Spec: &ir.ColumnSpec{Type: "varchar", Length: 100}},
			ir.Column{Name: "sortOrder", TSType: "number", Optional: true, Housekeeping: true, Spec: &ir.ColumnSpec{Type: "int", Nullable: true}},
			ir.Column{Name: "refId", TSType: "string", Optional: true, SourceProp: "id", Spec: &ir.ColumnSpec{Type: "varchar", Length: 100, Nullable: true}},
		)
		for _, f := range c.Fields {
			col, err := column(f, false)
			if err != nil {
				return res, ir.Plan{}, fmt.Errorf("%s.%s.%s: %w", r.Name, c.Name, f.Name, err)
			}
			child.Columns = append(child.Columns, col)
			if f.Required {
				child.RequiredFields = append(child.RequiredFields, f.Name)
			}
		}
		child.Relations = []ir.Relation{{Kind: ir.RelManyToOneOwner, Property: "owner", TargetKey: r.Name, Inverse: c.Name}}
		min := c.MinItems
		root.Relations = append(root.Relations, ir.Relation{Kind: ir.RelOneToMany, Property: c.Name, TargetKey: key, Inverse: "owner", MinItems: &min})
		plan.Entities = append(plan.Entities, child)
	}
	for _, ref := range r.References {
		if ref.External {
			e := external(r.Name, ref)
			root.Relations = append(root.Relations, ir.Relation{Kind: ir.RelManyToOneRef, Property: ref.Name, TargetKey: e.Key})
			res.ResourceRefs = append(res.ResourceRefs, ir.ResourceRef{Name: ref.Name, External: true, Required: ref.Required})
			plan.Entities = append(plan.Entities, e)
			continue
		}
		if !known[ref.Resource] {
			return res, ir.Plan{}, fmt.Errorf("%s.%s references unknown resource %s", r.Name, ref.Name, ref.Resource)
		}
		root.Relations = append(root.Relations, ir.Relation{Kind: "many-to-one-resource", Property: ref.Name, TargetKey: ref.Resource})
		res.ResourceRefs = append(res.ResourceRefs, ir.ResourceRef{Name: ref.Name, TargetResource: ref.Resource, Required: ref.Required})
	}
	plan.Entities = append([]ir.Entity{root}, plan.Entities...)
	return res, plan, nil
}

// external is the row that keeps a reference to a record of another component: its id, and what it was called and where
// it was when it was chosen, as an API of TM Forum keeps one.
func external(resource string, ref Reference) ir.Entity {
	text := func(name, wire string, length int) ir.Column {
		return ir.Column{Name: name, TSType: "string", Optional: true, SourceProp: wire, Spec: &ir.ColumnSpec{Type: "varchar", Length: length, Nullable: true}}
	}
	return ir.Entity{Key: resource + "." + ref.Name, Kind: ir.KindRef, OwnerKey: resource, OwnerField: ref.Name, RequiredFields: []string{"id"}, Columns: []ir.Column{
		{Name: "id", TSType: "string", Primary: true, Spec: &ir.ColumnSpec{Type: "varchar", Length: 100}},
		text("refId", "id", 100), text("name", "name", 255), text("href", "href", 1000), text("referredType", "@referredType", 100),
	}}
}

func column(f Field, root bool) (ir.Column, error) {
	c := ir.Column{Name: f.Name, Description: f.Description, Optional: !f.Required}
	nullable := !f.Required || !root
	for _, e := range f.Enum {
		c.EnumValues = append(c.EnumValues, e)
	}
	switch f.Type {
	case "string":
		n := f.MaxLength
		if n == 0 {
			n = 255
		}
		c.TSType, c.Spec = "string", &ir.ColumnSpec{Type: "varchar", Length: n, Nullable: nullable}
	case "text":
		c.TSType, c.Spec = "string", &ir.ColumnSpec{Type: "text", Nullable: nullable}
	case "integer":
		c.TSType, c.Spec = "number", &ir.ColumnSpec{Type: "bigint", Nullable: nullable}
	case "number":
		c.TSType, c.Spec = "number", &ir.ColumnSpec{Type: "float", Nullable: nullable}
	case "decimal":
		p, s := f.Precision, f.Scale
		if p == 0 {
			p, s = 18, 2
		}
		if s > p {
			return c, fmt.Errorf("scale %d exceeds precision %d", s, p)
		}
		c.TSType, c.Spec = "number", &ir.ColumnSpec{Type: "numeric", Precision: p, Scale: s, Nullable: nullable}
	case "boolean":
		c.TSType, c.Spec = "boolean", &ir.ColumnSpec{Type: "boolean", Nullable: nullable}
	case "datetime":
		c.TSType, c.Spec = "Date", &ir.ColumnSpec{Type: "timestamptz", Nullable: nullable}
	case "date": // a day or an hour is the same everywhere, so no point in time: its text
		c.TSType, c.Spec = "string", &ir.ColumnSpec{Type: "varchar", Length: 10, Nullable: nullable}
	case "time":
		c.TSType, c.Spec = "string", &ir.ColumnSpec{Type: "varchar", Length: 5, Nullable: nullable}
	case "file": // the id of a stored file
		c.TSType, c.Spec = "string", &ir.ColumnSpec{Type: "varchar", Length: 100, Nullable: true}
	case "object":
		c.TSType, c.Spec = "Record<string, any>", &ir.ColumnSpec{Type: "jsonb", Nullable: true}
	case "array":
		c.TSType, c.Spec = "Record<string, any>[]", &ir.ColumnSpec{Type: "jsonb", Nullable: true}
	default:
		return c, fmt.Errorf("unknown type %q", f.Type)
	}
	if len(f.Enum) > 0 && f.Type != "string" {
		return c, fmt.Errorf("enum is only allowed on string fields")
	}
	return c, nil
}

func className(key string) string {
	parts := strings.Split(key, ".")
	out := parts[0]
	for _, p := range parts[1:] {
		out += naming.Exported(p)
	}
	return out
}

func tableName(key string) string {
	var parts []string
	for _, p := range strings.Split(key, ".") {
		parts = append(parts, naming.Snake(p))
	}
	t := strings.Join(parts, "_")
	if len(t) > 63 {
		t = t[:63]
	}
	return t
}

var _ = slices.Contains[[]string]
