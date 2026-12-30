package gen_test

import (
	"os"
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/domain"
	"tmfoda/internal/effect"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
)

const partsBehavior = "../domain/testdata/parts.behavior.yaml"

// parts is the small API of the tests in a solution, with what a behavior says about it.
func parts(t *testing.T, change func(string) string) (*gen.Component, error) {
	t.Helper()
	doc, err := ir.Load("../ir/testdata/parts.bridge.json")
	if err != nil {
		t.Fatal(err)
	}
	doc.IR.Meta.Component = "parts"
	doc.Solution = &ir.Solution{Name: "test", Language: "en", TimeZone: "UTC", References: []ir.Reference{
		{Component: "parts", Resource: "partOrder", Path: "relatedPerson[role=Customer].who", To: []ir.ReferenceTarget{{Component: "people", Resource: "person"}}}}}
	data, err := os.ReadFile(partsBehavior)
	if err != nil {
		t.Fatal(err)
	}
	text := strings.ReplaceAll(string(data), "\r\n", "\n")
	if change != nil {
		changed := change(text)
		if changed == text {
			t.Fatal("the test does not fit the behavior any more")
		}
		text = changed
	}
	path := t.TempDir() + "/b.yaml"
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := domain.LoadBehavior(path, doc); err != nil {
		return nil, err
	}
	return gen.Build(doc)
}

func doing(t *testing.T, c *gen.Component, name string) *gen.Doing {
	t.Helper()
	for _, d := range c.Behavior.Actions {
		if d.Name == name {
			return d
		}
	}
	t.Fatalf("there is no action %s", name)
	return nil
}

func TestBehavior(t *testing.T) {
	c, err := parts(t, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !c.Has(gen.PartActions) || !c.Has(gen.PartNumbers) {
		t.Errorf("parts = %v", c.Parts)
	}
	var names []string
	for _, d := range c.Behavior.Actions {
		names = append(names, d.Full)
	}
	if want := []string{"parts.shelf.close", "parts.shelf.book", "parts.shelf.release", "parts.partOrder.hold", "parts.partOrder.approve", "parts.partOrder.cancel",
		"parts.partBill.issue", "parts.partBill.withdraw", "parts.partOrder.post"}; !slices.Equal(names, want) {
		t.Errorf("actions = %v", names)
	}
	book := doing(t, c, "book")
	if book.Address || !book.Creates || book.Inverse != doing(t, c, "release") || book.Undo || book.Effects[0].Resource != "Shelf" {
		t.Errorf("book = %+v", book.Action)
	}
	if want := []string{"parts.shelf.changed", "parts.booking.created"}; !slices.Equal(book.Emits, want) {
		t.Errorf("book tells %v", book.Emits)
	}
	if got := book.Codes(); !slices.Equal(got, []string{"nothing-there", "too-few"}) {
		t.Errorf("book refuses with %v", got)
	}
	if on := doing(t, c, "cancel").On; on == nil || on.Resource != "PartOrder" || !slices.Contains(on.From, "held") {
		t.Errorf("cancel is done to %+v", on)
	}
	issue := doing(t, c, "issue")
	if bill := putAt(issue.Effects[0].Set, "bill"); !issue.Address || bill == nil || bill.With != nil && bill.With["@type"] != "PartBillRef" {
		t.Errorf("issue = %+v", issue.Action)
	}
	// what an effect makes names its kind, as a version 5 API wants; a row only where the spec asks for it
	withdraw := doing(t, c, "withdraw")
	for _, x := range []struct {
		puts []effect.Put
		want any
	}{{issue.Effects[0].Set, "PartBillItem"}, {withdraw.Effects[0].Set, "PartBill"}, {withdraw.Effects[1].Set, nil}} {
		if p := putAt(x.puts, "@type"); x.want == nil && p != nil || x.want != nil && (p == nil || p.Is != x.want) {
			t.Errorf("@type of what an effect makes: want %v in %+v", x.want, x.puts)
		}
	}
	if !doing(t, c, "hold").Undo || doing(t, c, "withdraw").Undo {
		t.Error("which ones the service takes back by itself")
	}
	src := gen.Literal(c.Behavior.Resources, "effect")
	for _, want := range []string{`Name: "PartOrder", Status: "state"`, `Numbers: []effect.Number{`, `At: "id", Pattern: "PO-{yyyy}-{0000}"`, `Known: "billNo"`, `Managed: []string{"creationDate", "bookingState"}`, `Touched: "lastUpdate"`} {
		if !strings.Contains(src, want) {
			t.Errorf("the source of the resources lacks %s:\n%s", want, src)
		}
	}
	for _, r := range c.Resources { // the state has another name in the spec, and is told like any other
		if r.Name == "Shelf" && (r.StateField == nil || r.StateField.Wire != "shelfState") {
			t.Error("the status of a shelf")
		}
	}
}

// Every mistake is found, and the message says where.
func TestBehaviorRefuses(t *testing.T) {
	replace := func(a, b string) func(string) string {
		return func(s string) string { return strings.Replace(s, a, b, 1) }
	}
	for name, c := range map[string]struct {
		change func(string) string
		want   string
	}{
		"an attribute that is not there":      {replace("field: level\n            amount: { from: item.wanted }", "field: stock\n            amount: { from: item.wanted }"), "Booking.book.effects.1.field: stock: Shelf has no attribute stock"},
		"a value the spec does not have":      {replace("shelfState: open }\n              none", "shelfState: sold }\n              none"), `Booking.book.effects.1.where.shelfState: "sold" is none of open, shut`},
		"a status the spec does not have":     {replace("to: held\n        failed", "to: gone\n        failed"), `Booking.book: "gone" is none of`},
		"an inverse that is not there":        {replace("undo: release", "undo: relase"), "Booking.book.undo: Booking has no action relase"},
		"a refusal without words":             {replace("refuse: too-few", "refuse: too-fwe"), "too-fwe has no words"},
		"words nobody uses":                   {replace("refuse: too-few\n", "\n"), "nothing refuses with too-few"},
		"a record of another API":             {replace("record: item.taken", "record: item.goods.product"), "item.goods.product leads to no record of this component"},
		"what is no reference":                {replace("record: item.taken", "record: item.held"), "item.held is a quantity, not a reference"},
		"counting a status":                   {replace("amount: { from: item.held }", "amount: { from: item.state }"), "a choice cannot be counted together with a quantity"},
		"now for a text":                      {replace("cancelReason: { from: reason }", "cancelReason: now"), "now is a time, and this is a text"},
		"a time for money":                    {replace("left: { from: amount }", "left: { from: billDate }"), "billDate is a datetime, and this is a money"},
		"an answer nobody is asked for":       {replace("text: { from: ask.reason }", "text: { from: ask.why }"), "nobody is asked for why"},
		"a list without its rows":             {replace(`"partOrderItem[].state": going`, "partOrderItem.state: going"), "partOrderItem is a list: write partOrderItem[] or partOrderItem[0]"},
		"rows of what is no list":             {replace("each: bookingItem\n", "each: validFor\n"), "validFor is no list"},
		"personal in what a record is called": {replace("called: [number]", "called: [number, customer]"), "customer is personal"},
		"a number that is no id":              {replace("PO-{yyyy}-{0000}", "PO/{yyyy}/{0000}"), "cannot be an id"},
		"managed, and the spec asks for it":   {replace("- { name: bookingItem, label", "- { name: bookingItem, managed: true, label"), "Booking.bookingItem"},
		"a short name that is taken":          {replace("name: product, label: { id: Barang, en: Goods }, at: goods.product }\n      - { name: level", "name: name, label: { id: Barang, en: Goods }, at: goods.product }\n      - { name: level"), "the spec has an attribute of this name"},
		"an answer the spec knows nothing of": {replace("at: partOrder }\n", "at: partOrder }\n          - { name: extra, label: X, type: text }\n"), "this is the POST of the spec"},
		"the first row, looked for":           {replace("goods.product.id: { from: item.goods.product.id }", "\"goods[0].product.id\": { from: item.goods.product.id }"), "goods is no list"},
		"a condition about nothing":           {replace("field: ask.reason, filled: true", "field: ask.reason, full: true"), "ask.reason is not compared with anything"},
		"deleting what cannot be deleted":     {replace("undo: { never: { id: Terbitkan yang baru, en: Issue a new one } }", "undo: auto"), "a PartBill cannot be deleted"},
		"an effect that says too much":        {replace("- { do: append, list: note,", "- { do: append, list: note, min: 1,"), "append says nothing about min"},
		"text for a number":                   {replace("left.value: 0", "left.value: none"), "none does not fit a number"},
		"a target that is not there":          {replace("find: Shelf", "find: Stock"), "there is no resource Stock"},
		"what the test cannot make up":        {replace("        example: { input: { order: { id: PO-1 }, reason: Changed my mind } }\n", ""), "CancelPartOrder.cancel: give it an example"},
	} {
		_, err := parts(t, c.change)
		if err == nil {
			t.Errorf("%s: accepted", name)
		} else if !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: want %q, got:\n%v", name, c.want, err)
		}
	}
}

// Without a solution nothing of this is there.
func TestPlacesOfAModel(t *testing.T) {
	c, err := parts(t, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range []struct{ resource, place, kind string }{
		{"Shelf", "level", "quantity"}, {"Shelf", "level.amount", "number"}, {"Shelf", "shelfState", "choice"}, {"Shelf", "goods", "object"}, {"Shelf", "goods.product", "reference"},
		{"Booking", "bookingItem", "list"}, {"Booking", "bookingItem[]", "object"}, {"Booking", "bookingItem[0].taken.id", "text"}, {"Booking", "validFor", "period"},
		{"Booking", "relatedThing[role=for]", "reference"}, {"PartOrder", "relatedPerson[role=Customer].who", "reference"}, {"PartBill", "amount", "money"},
		{"PartBill", "lastUpdate", "datetime"}, {"PartOrder", "partOrderItem[].quantity", "integer"},
	} {
		for _, r := range c.Resources {
			if r.Name != x.resource {
				continue
			}
			if s, err := r.Root.Spot(x.place); err != nil || s.Kind() != x.kind {
				t.Errorf("%s %s: %v %v, want %s", x.resource, x.place, s, err, x.kind)
			}
		}
	}
}

func putAt(puts []effect.Put, at string) *effect.Put {
	for i := range puts {
		if puts[i].At == at {
			return &puts[i]
		}
	}
	return nil
}
