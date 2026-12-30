package rights

import (
	"maps"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
)

var crud = []string{"list", "read", "create", "update", "delete"}

var matrix = []string{"create", "read", "update", "delete"}

// shop is a small application: orders with an action that makes a record of another collection, customers, and
// something built in that has no list.
func shop(t *testing.T) []Component {
	t.Helper()
	order := Component{ID: "order", Title: "Pesanan", Collections: []Collection{
		{Name: "productOrder", Resource: "productOrder", Actions: append(slices.Clone(crud), "hold")},
		{Name: "cancelProductOrder", Resource: "cancelProductOrder", Actions: []string{"list", "read", "create"}},
	}}
	if err := order.Describe([]byte(`{
		"resources": {"productOrder": {"title": "Pesanan"}, "cancelProductOrder": {"title": "Pembatalan pesanan"}},
		"actions": {
			"order.productOrder.create": {"title": "Buat pesanan", "resource": "productOrder", "permission": "order:productOrder:create", "input": {
				"customer": {"to": ["party.individual", "party.organization"], "required": true},
				"items": {"required": true, "of": {"product": {"to": "catalog.offering", "required": true}, "shelf": {"to": "stock.shelf"}}}}},
			"order.productOrder.hold": {"title": "Tahan pesanan", "resource": "productOrder", "permission": "order:productOrder:hold", "input": {"record": {"to": "order.productOrder", "required": true}}},
			"order.productOrder.cancel": {"title": "Batalkan pesanan", "resource": "productOrder", "permission": "order:cancelProductOrder:create", "input": {"by": {"to": "party.individual", "required": true}}},
			"order.productOrder.unhold": {"title": "Lepas", "resource": "productOrder", "permission": "order:productOrder:hold", "hidden": true}
		}}`)); err != nil {
		t.Fatal(err)
	}
	return []Component{
		order,
		{ID: "party", Title: "Pelanggan", Collections: []Collection{
			{Name: "individual", Resource: "individual", Title: "Perorangan", Actions: crud}, {Name: "organization", Resource: "organization", Title: "Perusahaan", Actions: crud}}},
		{ID: "catalog", Title: "Katalog", Collections: []Collection{{Name: "offering", Resource: "offering", Title: "Barang", Actions: []string{"list", "read"}}}},
		{ID: "flow", Title: "Alur", Collections: []Collection{{Name: "run", Resource: "run", Title: "Proses", Actions: []string{"read", "start", "handle"}, Labels: map[string]string{"handle": "Tangani proses"}}},
			Actions: []Action{{Name: "flow.run.start", Resource: "run", Title: "Mulai proses", Permission: "flow:run:start"}}},
	}
}

func all(components []Component) (out []Feature) {
	for _, c := range components {
		features, _ := c.Features(matrix)
		out = append(out, features...)
	}
	return out
}

// asked are all the rights the routes of the components ask for.
func asked(components []Component) (out []string) {
	for _, c := range components {
		for _, x := range c.Collections {
			for _, a := range x.Actions {
				out = append(out, c.ID+":"+x.Name+":"+a)
			}
		}
	}
	slices.Sort(out)
	return out
}

func TestEveryRightIsInOnePlace(t *testing.T) {
	components := shop(t)
	var given []string
	for _, f := range all(components) {
		for _, permissions := range f.Gives() {
			given = append(given, permissions...)
		}
	}
	slices.Sort(given)
	if want := asked(components); !reflect.DeepEqual(given, want) {
		t.Errorf("got  %v\nwant %v", given, want)
	}
}

func TestRows(t *testing.T) {
	features := all(shop(t))
	order, cancelled, run := features[0], features[1], features[5]
	if order.ID != "order-productOrder" || order.Name != "Pesanan" || order.Group != "Pesanan" || cancelled.Name != "Pembatalan pesanan" || run.ID != "flow-run" {
		t.Errorf("got %+v, %+v, %+v", order, cancelled, run)
	}
	if want := []Button{{"productOrder", "hold", "Tahan pesanan"}, {"cancelProductOrder", "create", "Batalkan pesanan"}}; !reflect.DeepEqual(order.Buttons, want) {
		t.Errorf("got %+v", order.Buttons)
	}
	// cancelling has its button, so the cancellations have no column for the same right
	if want := []string{"read"}; !reflect.DeepEqual(names(cancelled), want) {
		t.Errorf("got %v", names(cancelled))
	}
	if want := map[string][]string{"read": {"flow:run:read"}, "flow:run.start": {"flow:run:start"}, "flow:run.handle": {"flow:run:handle"}}; !reflect.DeepEqual(run.Gives(), want) {
		t.Errorf("got %v", run.Gives())
	}
	if run.Buttons[1].Label != "Tangani proses" {
		t.Errorf("got %+v", run.Buttons)
	}
}

func names(f Feature) (out []string) {
	for _, c := range f.Columns {
		out = append(out, c.Name)
	}
	return out
}

func TestOneRightForTwoActions(t *testing.T) {
	c := Component{ID: "a", Collections: []Collection{{Name: "x", Resource: "x"}, {Name: "y", Resource: "y", Actions: []string{"create"}}},
		Actions: []Action{{Name: "a.x.one", Resource: "x", Title: "One", Permission: "a:y:create"}, {Name: "a.x.two", Resource: "x", Title: "Two", Permission: "a:y:create"}}}
	features, _ := c.Features(matrix)
	if got := features[0].Buttons; len(got) != 1 || got[0].Label != "One / Two" || len(features[1].Columns) != 0 {
		t.Errorf("got %+v", features)
	}
}

func TestColumnsTheMatrixLacks(t *testing.T) {
	features, missing := shop(t)[1].Features([]string{"read", "create", "update"})
	if want := []string{"party:individual:delete", "party:organization:delete"}; !reflect.DeepEqual(missing, want) || slices.Contains(names(features[0]), "delete") {
		t.Errorf("got %v", missing)
	}
}

func TestNeeds(t *testing.T) {
	components := shop(t)
	features := all(components)
	Needs(components, features, []Reference{{From: "order.productOrder", To: []string{"party.organization", "party.individual"}}, {From: "party.individual", To: []string{"elsewhere.thing"}}},
		func(resource string) []string {
			if id := strings.ReplaceAll(resource, ".", "-"); slices.ContainsFunc(features, func(f Feature) bool { return f.ID == id }) {
				return []string{id}
			}
			return nil
		})
	want := []Need{{"create", []string{"party-individual", "party-organization"}}, {"create", []string{"catalog-offering"}}, {"order:cancelProductOrder.create", []string{"party-individual"}}}
	if !reflect.DeepEqual(features[0].Needs, want) {
		t.Errorf("got %+v", features[0].Needs)
	}
	for _, f := range features[1:] {
		if f.Needs != nil {
			t.Errorf("%s needs %+v", f.ID, f.Needs)
		}
	}
}

func TestGifts(t *testing.T) {
	components := shop(t)
	features := all(components)
	got, err := Gifts(components, features, map[string]Grant{
		"manager": {Read: []string{"order", "flow.run"}, Do: []string{"order.productOrder.cancel", "flow.run.start"}},
		"clerk":   {All: []string{"party.individual", "catalog"}, Create: []string{"order"}, Do: []string{"order.productOrder.create"}},
	}, "people")
	if err != nil {
		t.Fatal(err)
	}
	want := []Gift{
		{"clerk", "order-productOrder", []string{"create"}, nil},
		{"clerk", "party-individual", []string{"create", "delete", "read", "update"}, nil},
		{"clerk", "catalog-offering", []string{"read"}, nil},
		{"manager", "order-productOrder", []string{"read"}, []string{"order:cancelProductOrder.create"}},
		{"manager", "order-cancelProductOrder", []string{"read"}, nil},
		{"manager", "flow-run", []string{"read"}, []string{"flow:run.start"}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got  %+v\nwant %+v", got, want)
	}
	for text, grant := range map[string]Grant{
		"nothing like that": {Read: []string{"orders"}}, "nothing like that ": {Read: []string{"order.order"}}, "no such right": {Delete: []string{"catalog"}},
		"no such action": {Do: []string{"order.productOrder.burn"}}, "in the examples of people": {Read: []string{"people"}}, "in the examples of people ": {Do: []string{"people.person.activate"}},
	} {
		if _, err := Gifts(components, features, map[string]Grant{"x": grant}, "people"); err == nil || !strings.Contains(err.Error(), strings.TrimSpace(text)) {
			t.Errorf("%+v: got %v", grant, err)
		}
	}
}

// The list the generator writes for a component can be read, whatever is in it.
func TestDescribeReadsTheContract(t *testing.T) {
	list, err := os.ReadFile("../../../../docs/solution-engine/kontrak/capabilities.example.json")
	if err != nil {
		t.Fatal(err)
	}
	c := Component{ID: "stock", Collections: []Collection{{Name: "productStock", Resource: "productStock", Actions: crud}, {Name: "reserveProductStock", Resource: "reserveProductStock", Actions: append(slices.Clone(crud), "release")}}}
	if err := c.Describe(list); err != nil {
		t.Fatal(err)
	}
	features, _ := c.Features(matrix)
	gives := features[0].Gives()
	if features[0].Name != "Stok barang" || !slices.Contains(slices.Collect(maps.Keys(gives)), "stock:reserveProductStock.create") || slices.Contains(names(features[1]), "create") {
		t.Errorf("got %+v", features)
	}
	if a := c.Actions[0]; !reflect.DeepEqual(a.Asks, [][]string{{"catalog.productOffering"}}) {
		t.Errorf("got %+v", a)
	}
}
