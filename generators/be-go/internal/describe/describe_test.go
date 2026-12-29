package describe

import (
	"bytes"
	"encoding/json"
	"flag"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/santhosh-tekuri/jsonschema/v6"

	"tmfoda/internal/capability"
	"tmfoda/internal/domain"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/names"
)

var update = flag.Bool("update", false, "write testdata/parts.capabilities.json")

func parts(t *testing.T, language string) Component {
	t.Helper()
	doc, err := ir.Load("../ir/testdata/parts.bridge.json")
	if err != nil {
		t.Fatal(err)
	}
	doc.IR.Meta.Component = "parts"
	doc.Solution = &ir.Solution{Language: language, References: []ir.Reference{
		{Component: "parts", Resource: "partOrder", Path: "relatedPerson[role=Customer].who", To: []ir.ReferenceTarget{{Component: "people", Resource: "person"}, {Component: "people", Resource: "team"}}},
		{Component: "parts", Resource: "partBill", Path: "relatedPerson.who", To: []ir.ReferenceTarget{{Component: "people", Resource: "person"}}},
		{Component: "parts", Resource: "booking", Path: "bookingItem.goods.product", To: []ir.ReferenceTarget{{Component: "catalog", Resource: "goods"}}}}}
	if err := domain.LoadBehavior("../domain/testdata/parts.behavior.yaml", doc); err != nil {
		t.Fatal(err)
	}
	model, err := gen.Build(doc)
	if err != nil {
		t.Fatal(err)
	}
	n, err := names.Load("testdata/names", "tmf900")
	if err != nil {
		t.Fatal(err)
	}
	return Component{Doc: doc, Model: model, Names: n}
}

func schema(t *testing.T) *jsonschema.Schema {
	t.Helper()
	data, err := os.ReadFile("../../../shared/capabilities/capabilities.schema.json")
	if err != nil {
		t.Fatal(err)
	}
	doc, err := jsonschema.UnmarshalJSON(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	c := jsonschema.NewCompiler()
	if err := c.AddResource("capabilities.schema.json", doc); err != nil {
		t.Fatal(err)
	}
	return c.MustCompile("capabilities.schema.json")
}

func TestList(t *testing.T) {
	const golden = "testdata/parts.capabilities.json"
	got, missing, err := List(parts(t, "en"))
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"PartBillItem"}; !slices.Equal(missing, want) {
		t.Errorf("names that had to be made up: %q, want %q", missing, want)
	}
	inst, err := jsonschema.UnmarshalJSON(bytes.NewReader(got))
	if err != nil {
		t.Fatal(err)
	}
	if err := schema(t).Validate(inst); err != nil {
		t.Errorf("the list does not fit its schema: %v", err)
	}
	if *update {
		if err := os.WriteFile(golden, got, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	want, err := os.ReadFile(golden)
	if err != nil {
		t.Fatal(err)
	}
	if strings.ReplaceAll(string(want), "\r\n", "\n") != string(got) {
		t.Errorf("%s is out of date: go test ./internal/describe -update, and look at the difference", golden)
	}
	again, _, _ := List(parts(t, "en"))
	if !bytes.Equal(got, again) {
		t.Error("the same input gives another list")
	}
	other, _, err := List(parts(t, "id"))
	if err != nil || !strings.Contains(string(other), `"title": "Rak dibuat"`) || strings.Contains(string(other), "Shelf created") {
		t.Errorf("in another language: %v", err)
	}
}

// What the list says can be asked for: every example becomes a request, and every search too.
func TestListWorks(t *testing.T) {
	data, _, err := List(parts(t, "en"))
	if err != nil {
		t.Fatal(err)
	}
	l, err := capability.Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	for name, a := range l.Actions {
		if a.Undo.Action != "" && l.Actions[a.Undo.Action] == nil {
			t.Errorf("%s is taken back by %s, which is not there", name, a.Undo.Action)
		}
		for _, e := range a.Emits {
			if l.Events[e] == nil {
				t.Errorf("%s tells %s, which is not there", name, e)
			}
		}
		if a.Example != nil {
			if _, err := l.Request(name, a.Example); err != nil {
				t.Errorf("%s: its example: %v", name, err)
			}
		}
	}
	for name, q := range l.Queries {
		fields := l.Resources[q.Resource].Fields
		for _, key := range q.Filters {
			v := map[string]any{"number": json.Number("1"), "integer": json.Number("1"), "boolean": true, "reference": map[string]any{"id": "x"}}[fields[key].Type]
			if v == nil {
				v = "x"
			}
			if _, err := l.Search(name, map[string]any{key: v}, capability.Page{}); err != nil {
				t.Errorf("%s by %s: %v", name, key, err)
			}
		}
	}
	r, err := l.Request("parts.shelf.book", l.Actions["parts.shelf.book"].Example)
	if err != nil {
		t.Fatal(err)
	}
	if want := `{"bookingItem":[{"goods":{"product":{"@referredType":"Goods","id":"g-1"}},"id":"1","wanted":{"amount":2}},{"goods":{"product":{"@referredType":"Goods","id":"g-2"}},"id":"2","wanted":{"amount":1}}],"relatedThing":[{"@referredType":"PartOrder","id":"PO-1","role":"for"}]}`; strings.Replace(r.Body, `"@type":"Booking",`, "", 1) != want {
		t.Errorf("the request of the example:\n%s\n%s", r.Body, want)
	}
}

func TestWords(t *testing.T) {
	for name, want := range map[string]string{"requestedStartDate": "Requested start date", "inProgress.accepted": "In progress accepted", "SKU": "S k u", "in_stock": "In stock", "": ""} {
		if got := spoken(name); got != want {
			t.Errorf("%q is spoken %q, want %q", name, got, want)
		}
	}
	if inside("Tagihan") != "tagihan" || inside("SKU") != "SKU" {
		t.Error("a name in the middle of a sentence")
	}
}
