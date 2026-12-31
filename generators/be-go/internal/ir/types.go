// Package ir holds the Go view of the document the Node bridge prints: tmfgen's IR
// plus its resolved entity plan. The Go generator never re-derives names, tables or
// nesting; it reads them from here (decision D-A).
package ir

import "encoding/json"

// SupportedBridgeVersion is the only bridge output version this generator reads.
const SupportedBridgeVersion = 1

// DialectDomain is the dialect of a domain definition; the others are versions of OpenAPI.
const DialectDomain = "domain"

// Document is the full bridge output.
type Document struct {
	BridgeVersion int               `json:"bridgeVersion"`
	Options       BridgeOptions     `json:"options"`
	IR            IR                `json:"ir"`
	Plans         []Plan            `json:"plans"`
	Names         map[string]Name   `json:"names"`
	Merged        []json.RawMessage `json:"merged"`
	Warnings      []string          `json:"warnings"`
	// CTK is tmfgen's Open API CTK kit (collection, runner, README), paths
	// relative to the component's ctk/ directory.
	CTK []TextFile `json:"ctk"`
	// Exceptions are the columns that stay JSON although the tables are in third normal form, and
	// References where the spec repeats itself, so that only a reference is kept.
	Exceptions []Exception `json:"exceptions,omitempty"`
	References []CutOff    `json:"references,omitempty"`
	// OpenAPI is the contract of an API that has only some of the resources of its spec. Empty: the
	// spec file is the contract.
	OpenAPI string `json:"openapi,omitempty"`
	// App is only there for a domain definition.
	App *App `json:"-"`
	// Behavior is what a behavior file adds to a TMF spec (internal/domain); nil = nothing.
	Behavior *Behavior `json:"-"`
	// Solution is only there for a component of a solution. What is generated for the others does
	// not depend on it (scripts/same-output.sh).
	Solution *Solution `json:"-"`
}

// Solution is what a component has to know of the solution it is part of (solution.yaml).
type Solution struct {
	Name     string // as in solution.yaml, the same in every process
	Language string // of what people read: id, en
	TimeZone string
	Currency string // of an amount that does not say; may be empty
	// References are the attributes of this component that refer to records of others.
	References []Reference
}

// Reference is an attribute that refers to records of other components.
type Reference struct {
	Component string `json:"component"` // the one whose records refer
	Resource  string `json:"resource"`  // as in its path: productOrder
	// Path is the attribute, written as in behavior/v1: productOrderItem.productOffering, or only of
	// some entries of a list, relatedParty[role=Customer].partyOrPartyRole.
	Path string `json:"path"`
	// To are the kinds of record it can be; with more than one, @referredType says which.
	To []ReferenceTarget `json:"to"`
}

// ReferenceTarget is one kind of record a reference can be to.
type ReferenceTarget struct {
	Component string `json:"component"`
	Resource  string `json:"resource"`
	Type      string `json:"type"` // @type of the record: Organization
}

// TextFile is a generated text file.
type TextFile struct {
	Path string `json:"path"`
	Text string `json:"text"`
}

// BridgeOptions echoes the planning options the bridge ran with.
type BridgeOptions struct {
	RefStrategy  string `json:"refStrategy"`
	SoftDelete   string `json:"softDelete"`
	NestedRoutes bool   `json:"nestedRoutes"`
	Normal       string `json:"normal"`
}

// NormalFull is the option for tables in third normal form (be-nest/emit/normalPlan.mjs).
const NormalFull = "full"

// Full reports whether the tables are in third normal form.
func (d *Document) Full() bool { return d.Options.Normal == NormalFull }

// Exception is a column that stays JSON, and why.
type Exception struct {
	Table  string `json:"table"`
	Column string `json:"column"`
	Path   string `json:"path"`
	Reason string `json:"reason"`
}

// CutOff is where the spec has something inside of itself again, through something else: only a
// reference to it is kept there, and what the spec has below is refused.
type CutOff struct {
	Path    string   `json:"path"`
	Table   string   `json:"table"`
	To      string   `json:"to"`
	Refused []string `json:"refused"`
}

// IR is tmfgen's intermediate representation (src/ir/buildIR.mjs).
type IR struct {
	Meta      Meta       `json:"meta"`
	Resources []Resource `json:"resources"`
	Hub       Hub        `json:"hub"`
	Listeners []Listener `json:"listeners"`
	Warnings  []string   `json:"warnings"`
}

// Meta describes the API the IR was built from.
type Meta struct {
	// Component is what the API is called in a solution, the id in solution.yaml. Its Go package, its
	// permissions, its migrations, and its events are called so. Empty: tmf<number>, or the domain.
	Component             string `json:"component,omitempty"`
	TMFNumber             string `json:"tmfNumber"`
	SpecTitle             string `json:"specTitle"`
	SpecVersion           string `json:"specVersion"`
	VersionMajor          string `json:"versionMajor"`
	Dialect               string `json:"dialect"`
	BasePath              string `json:"basePath"`
	BasePathSource        string `json:"basePathSource"`
	DatabaseType          string `json:"databaseType"`
	EventExchange         string `json:"eventExchange"`
	ServiceNameSuggestion string `json:"serviceNameSuggestion"`
	SourceSpec            string `json:"sourceSpec"`
	GeneratorVersion      string `json:"generatorVersion"`
}

// Resource is one TMF resource (a collection path in the spec).
type Resource struct {
	Name               string                `json:"name"`
	SpecName           string                `json:"specName"`
	CamelName          string                `json:"camelName"`
	KebabName          string                `json:"kebabName"`
	TableName          string                `json:"tableName"`
	PathSegment        string                `json:"pathSegment"`
	PathKey            string                `json:"pathKey"`
	ParentSegments     []string              `json:"parentSegments"`
	Nested             bool                  `json:"nested"`
	Description        string                `json:"description"`
	Required           []string              `json:"required"`
	Fields             []Field               `json:"fields"`
	ResourceRefs       []ResourceRef         `json:"resourceRefs"`
	CreateShape        *Shape                `json:"createShape"`
	UpdateShape        *Shape                `json:"updateShape"`
	SeedExamples       []json.RawMessage     `json:"seedExamples"`
	Operations         map[string]*Operation `json:"operations"`
	Paths              Paths                 `json:"paths"`
	NotificationEvents []Event               `json:"notificationEvents"`
}

// Field is a root-level spec property as classified by nesting.mjs.
type Field struct {
	Kind        string `json:"kind"`
	Name        string `json:"name"`
	Expose      string `json:"expose,omitempty"`
	TSType      string `json:"tsType"`
	EnumValues  []any  `json:"enumValues"`
	Nullable    bool   `json:"nullable"`
	Description string `json:"description"`
}

// ResourceRef is a many-to-one reference to another resource of the same API.
type ResourceRef struct {
	Name           string `json:"name"`
	TargetResource string `json:"targetResource"`
	External       bool   `json:"-"` // of a domain definition: to a record of another component, kept in a row of its own
	TargetTable    string `json:"targetTable"`
	JoinColumn     string `json:"joinColumn"`
	Required       bool   `json:"required"`
	Description    string `json:"description"`
}

// Shape is the create (_FVO) or update (_MVO) payload of a resource.
type Shape struct {
	SchemaName     string   `json:"schemaName"`
	Required       []string `json:"required"`
	Properties     []string `json:"properties"`
	OmitsHref      bool     `json:"omitsHref"`
	AllowsClientID bool     `json:"allowsClientId"`
}

// Operation keys used by tmfgen: list, create, retrieve, update, delete.
var OperationKeys = []string{"list", "create", "retrieve", "update", "delete"}

// Operation is one declared operation of a resource.
type Operation struct {
	OperationID string   `json:"operationId"`
	Summary     string   `json:"summary"`
	Description string   `json:"description"`
	Params      []Param  `json:"params"`
	Statuses    []string `json:"statuses"`
}

// Param is an operation parameter.
type Param struct {
	Name        string `json:"name"`
	In          string `json:"in"`
	Description string `json:"description"`
	Required    bool   `json:"required"`
}

// Paths holds the collection and item paths of a resource.
type Paths struct {
	Collection string `json:"collection"`
	Item       string `json:"item"`
}

// Event is a notification the spec declares for a resource.
type Event struct {
	EventName  string `json:"eventName"`
	EventKind  string `json:"eventKind"`
	EnumMember string `json:"enumMember"`
}

// Hub records which hub operations the spec declares.
type Hub struct {
	Present     bool            `json:"present"`
	SpecMethods map[string]bool `json:"specMethods"`
}

// Listener is one /listener/<event> path of the spec.
type Listener struct {
	Path        string `json:"path"`
	EventName   string `json:"eventName"`
	Resource    string `json:"resource"`
	EventKind   string `json:"eventKind"`
	OperationID string `json:"operationId"`
}

// Plan is the entity plan of one resource (src/emit/entityPlan.mjs).
type Plan struct {
	Resource string          `json:"resource"`
	Entities []Entity        `json:"entities"`
	Nested   json.RawMessage `json:"nested"`
}

// Entity kinds produced by entityPlan.mjs.
const (
	KindRoot  = "root"
	KindChild = "child"
	KindRef   = "ref"
)

// Entity is one table of a resource's aggregate.
type Entity struct {
	Key               string     `json:"key"`
	Kind              string     `json:"kind"`
	RefLike           bool       `json:"refLike"`
	OwnerKey          string     `json:"ownerKey"`
	OwnerField        string     `json:"ownerField"`
	TargetRef         string     `json:"targetRef"`
	Description       string     `json:"description"`
	Columns           []Column   `json:"columns"`
	Relations         []Relation `json:"relations"`
	SoftDelete        bool       `json:"softDelete"`
	Audit             bool       `json:"audit"`
	MinItems          *int       `json:"minItems"`
	CorrelationColumn string     `json:"correlationColumn"`
	CorrelationWire   string     `json:"correlationWireKey"`
	RequiredFields    []string   `json:"requiredFields"`
	List              bool       `json:"list"` // a row is one value of a list
}

// Column is one column of an entity.
type Column struct {
	Name         string      `json:"name"`
	TSType       string      `json:"tsType"`
	Primary      bool        `json:"primary"`
	Spec         *ColumnSpec `json:"column"`
	Optional     bool        `json:"optional"`
	Housekeeping bool        `json:"housekeeping"`
	Expose       string      `json:"expose"`
	SourceProp   string      `json:"sourceProp"`
	Description  string      `json:"description"`
	EnumValues   []any       `json:"enumValues"`
	IsVersion    bool        `json:"isVersion"`
	Immutable    bool        `json:"immutable"`
	DeleteDate   bool        `json:"deleteDateColumn"`
	CreateDate   bool        `json:"createDateColumn"`
	UpdateDate   bool        `json:"updateDateColumn"`
	Variant      *Variant    `json:"variant"`
	Reason       string      `json:"reason"` // why it is JSON, in third normal form
}

// Variant makes a column the one for a kind of value of an attribute that has several.
type Variant struct {
	Of   string `json:"of"`   // the attribute
	Kind string `json:"kind"` // text, number, boolean or object
}

// ColumnSpec is the database side of a column.
type ColumnSpec struct {
	Type      string `json:"type"`
	Length    int    `json:"length"`
	Nullable  bool   `json:"nullable"`
	Default   any    `json:"default"`
	Precision int    `json:"precision"`
	Scale     int    `json:"scale"`
}

// Relation kinds produced by entityPlan.mjs.
const (
	RelOneToMany       = "one-to-many"
	RelManyToOneOwner  = "many-to-one-owner"
	RelManyToOneRef    = "many-to-one-ref"
	RelManyToOneTarget = "many-to-one"
	// Of a table with rows inside of its own rows, in third normal form.
	RelSelfMany   = "self-many"
	RelSelfParent = "self-parent"
	RelSelfRoot   = "self-root"
)

// Relation links two entities.
type Relation struct {
	Kind           string `json:"kind"`
	Property       string `json:"property"`
	TargetKey      string `json:"targetKey"`
	Inverse        string `json:"inverse"`
	MinItems       *int   `json:"minItems"`
	JoinColumnFrom string `json:"joinColumnFrom"`

	// In third normal form (be-nest/emit/normalPlan.mjs); JoinColumn is there for others too.
	Wire       string   `json:"wire"`
	JoinColumn string   `json:"joinColumn"`
	Nullable   bool     `json:"nullable"`
	Checks     string   `json:"checks"` // the resource of this API a reference is about
	Required   bool     `json:"required"`
	Reference  string   `json:"reference"` // what is only referred to here
	Refused    []string `json:"refused"`   // its attributes that are kept with the record itself
	Variant    string   `json:"variant"`   // the attribute this is the list form of
}

// Name is the resolved class and table name of an entity key.
type Name struct {
	ClassName string `json:"className"`
	TableName string `json:"tableName"`
}

// WireName is the JSON name of a column: its exposed name, else its source
// property, else its own name.
func (c Column) WireName() string {
	switch {
	case c.Expose != "":
		return c.Expose
	case c.SourceProp != "":
		return c.SourceProp
	default:
		return c.Name
	}
}
