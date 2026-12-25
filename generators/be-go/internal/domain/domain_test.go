package domain

import (
	"strings"
	"testing"

	"tmfoda/internal/gen"
)

func TestProcurement(t *testing.T) {
	doc, err := Load("testdata/procurement.domain.yaml")
	if err != nil {
		t.Fatal(err)
	}
	c, err := gen.Build(doc)
	if err != nil {
		t.Fatal(err)
	}
	if c.Package != "procurement" || c.BasePath != "api/procurement/v1" || len(c.Resources) != 2 {
		t.Fatalf("component = %+v", c)
	}
	po := c.Resources[1]
	if po.Name != "PurchaseOrder" || len(po.Root.Refs) != 1 || !po.Root.Refs[0].Resource || !po.Root.Refs[0].Required {
		t.Fatalf("purchase order refs = %+v", po.Root.Refs)
	}
	if po.Root.Children[0].MinItems != 1 || po.Root.Children[0].Model.Table != "purchase_order_line" {
		t.Fatalf("lines = %+v", po.Root.Children[0])
	}
	if f := c.Resources[0].Root.WireField("creditLimit"); f == nil || f.Base != gen.TDecimal || f.DBType != "numeric(18,2)" {
		t.Fatalf("creditLimit = %+v", f)
	}
	if c.SeedOrder[0].Name != "Supplier" {
		t.Fatal("a referenced resource must be seeded first")
	}
}

// A day needs no quotes: it is the text that is in the file, wherever it stands.
func TestDaysAsWritten(t *testing.T) {
	def, err := Parse([]byte("domain: x\nversion: '1.0'\nbasePath: a\nresources:\n" +
		"  - name: A\n    fields: [{name: on, type: date}, {name: at, type: datetime}]\n" +
		"    examples: [{on: 2026-01-31, at: 2026-01-31T08:00:00Z}, {on: '2026-02-01'}]\n"))
	if err != nil {
		t.Fatal(err)
	}
	doc, err := def.Document()
	if err != nil {
		t.Fatal(err)
	}
	seeds := doc.IR.Resources[0].SeedExamples
	if got := string(seeds[0]) + string(seeds[1]); got != `{"at":"2026-01-31T08:00:00Z","on":"2026-01-31"}{"on":"2026-02-01"}` {
		t.Fatalf("examples = %s", got)
	}
}

func TestRejects(t *testing.T) {
	cases := map[string]string{
		"unknown key":  "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: A, fields: [{name: a, type: string}]}]\nextra: 1\n",
		"bad type":     "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: A, fields: [{name: a, type: money}]}]\n",
		"lower name":   "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: a, fields: [{name: a, type: string}]}]\n",
		"enum on int":  "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: A, fields: [{name: a, type: integer, enum: ['1']}]}]\n",
		"unknown ref":  "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: A, fields: [{name: a, type: string}], references: [{name: b, resource: B}]}]\n",
		"no resources": "domain: x\nversion: '1.0'\nbasePath: a\nresources: []\n",
		// names the generated code needs itself
		"href":              "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: A, fields: [{name: href, type: string}]}]\n",
		"tableName":         "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: A, fields: [{name: tableName, type: string}]}]\n",
		"a reference href":  "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: A, fields: [{name: a, type: string}], references: [{name: href, resource: A}]}]\n",
		"a list href":       "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: A, fields: [{name: a, type: string}], collections: [{name: href, fields: [{name: a, type: string}]}]}]\n",
		"tableName, inside": "domain: x\nversion: '1.0'\nbasePath: a\nresources: [{name: A, fields: [{name: a, type: string}], collections: [{name: b, fields: [{name: tableName, type: string}]}]}]\n",
	}
	for name, src := range cases {
		def, err := Parse([]byte(src))
		if err == nil {
			_, err = def.Document()
		}
		if err == nil {
			t.Errorf("%s: accepted", name)
		} else if testing.Verbose() {
			t.Logf("%s: %s", name, strings.SplitN(err.Error(), "\n", 2)[0])
		}
	}
}
