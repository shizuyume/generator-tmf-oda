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
}

// Shape is the error body of the paths below one base path.
type Shape struct {
	Path string // with the leading slash
	TMF  bool   // with "@type": "Error"
}
