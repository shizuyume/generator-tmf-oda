package emit

import (
	"fmt"
	"strings"

	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/plan"
)

// Place is what an API is called in a solution. APIs of TM Forum often have tables of the same
// name (74 of them have a time_period), and one API can be there twice: with the id of the
// component in front of its names, none is taken for another. The zero value leaves an API the
// names it has by itself.
type Place struct {
	Component string // the id in solution.yaml: Go package, permissions, migrations, name in the outbox
	// Tables is what the names of its tables start with. Empty for an application that had its data
	// before it had a solution.yaml.
	Tables   string
	Exchange string // where its events go
	BasePath string // empty: that of the API
}

// Name gives doc the names of its place. It comes before gen.Build: from there on every name is
// read from the document.
func (p Place) Name(doc *ir.Document) error {
	if p.Component == "" {
		return nil
	}
	if err := plan.CheckComponent(p.Component); err != nil {
		return err
	}
	doc.IR.Meta.Component = p.Component
	if p.Exchange != "" {
		doc.IR.Meta.EventExchange = p.Exchange
	}
	if p.BasePath != "" {
		doc.IR.Meta.BasePath = strings.Trim(p.BasePath, "/")
	}
	tables := map[string]string{}
	for key, n := range doc.Names {
		table := gen.Identifier(p.Tables + n.TableName)
		if other, ok := tables[table]; ok && other != n.TableName {
			return fmt.Errorf("%s: tables %q and %q both become %q; give one of them another name (overrides)", p.Component, other, n.TableName, table)
		}
		tables[table] = n.TableName
		n.TableName = table
		doc.Names[key] = n
	}
	for i := range doc.Exceptions {
		doc.Exceptions[i].Table = gen.Identifier(p.Tables + doc.Exceptions[i].Table)
	}
	for i := range doc.References {
		doc.References[i].Table = gen.Identifier(p.Tables + doc.References[i].Table)
	}
	root := map[string]string{}
	for _, pl := range doc.Plans {
		root[pl.Resource] = doc.Names[pl.Root().Key].TableName
	}
	for i := range doc.IR.Resources {
		r := &doc.IR.Resources[i]
		r.TableName = root[r.Name]
		for j := range r.ResourceRefs {
			if t := root[r.ResourceRefs[j].TargetResource]; t != "" {
				r.ResourceRefs[j].TargetTable = t
			}
		}
	}
	return nil
}

// Solution is what the templates know of the solution a service is.
type Solution struct {
	ir.Solution
	// Shapes say which error body the paths of each API have.
	Shapes []Shape
	// Offers are what the orchestrator may ask of each component, as permissions: the actions and
	// queries of its capability list.
	Offers map[string][]string
	// Lists are the components that have such a list, by id.
	Lists []string
	Title string // what people call the application
	// SSO is how people sign in at a provider; nil when they only do so with a password.
	SSO *SSO
	// Doings are the actions of every component that has some, as the test of every action holds them to their list
	// (02-daftar-kemampuan.md, T10).
	Doings []DoingPlan
	// Collections are the resources of every component, as others ask for their records (platform/refs).
	Collections []RefCollection
	// Rules are the references a component asks the owners about before it stores a record (01-yaml-aplikasi.md, 3.7).
	Rules []RefRule
}

// DoingPlan is what the test of every action knows of one action beside its list.
type DoingPlan struct {
	Component, Name string   // Name: in full, parts.partOrder.hold
	Segment         string   // the resource of the record it is done to, or that it makes
	Writes          []Writes // what it may change of the records that are there, by resource
	Makes           []string // the resources it may add records to, by the segment of their address
	From            []string // the status its record has to have; none = any
	// Table and Column keep the status of its record; Status is that attribute. Empty when it makes its record.
	Table, Column, Status string
	// Takes are the amounts it takes away that may not go below a floor: too much is refused.
	Takes []Take
	// Failed is the status of the record it makes when it is refused, for a client that expects a record; FailedAt
	// is the attribute that has it. Empty when it has none.
	Failed, FailedAt string
}

// Take is an amount an action takes away from the records of a resource, and what has to stay.
type Take struct {
	Segment, Field, Min string // Min: decimal
}

// Writes are the attributes an action may change of the records of one resource.
type Writes struct {
	Segment string
	Attrs   []string
}

// RefCollection is how the records of one resource of a component are asked for.
type RefCollection struct {
	Component, Segment string
	List               bool // by their ids at once; else one by one
}

// RefRule is an attribute that names records of other components, with the addresses of those.
type RefRule struct {
	Component, Segment, Path string
	To                       []RefTarget
}

// RefTarget is one kind of record a reference can be to.
type RefTarget struct{ Component, Segment, Type string }

// Identity is who signs in and what they may do at first (identity in solution.yaml).
type Identity struct {
	Login  string           // the component that keeps the people; empty = a gateway does
	Grants map[string]Grant // by the id of a role
	SSO    *SSO
}

// Grant is what a role may do at first in other components: <component> or <component>.<resource>, and actions
// one by one.
type Grant struct {
	Read   []string `json:"read"`
	Create []string `json:"create"`
	Update []string `json:"update"`
	Delete []string `json:"delete"`
	All    []string `json:"all"`
	Do     []string `json:"do"`
}

// SSO is an OpenID Connect provider where people sign in.
type SSO struct {
	Kind  string            `json:"kind"`
	Roles map[string]string `json:"roles"` // a role there → the id of one here
}

// partOIDC comes with SSO (plan.Parts).
const partOIDC = "oidc"

// Shape is the error body of the paths below one base path.
type Shape struct {
	Path string // with the leading slash
	TMF  bool   // with "@type": "Error"
}
