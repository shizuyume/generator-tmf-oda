package capability

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// before is a list of a component as it was; each case changes a copy of it.
const before = `{
  "apiVersion": "capabilities/v1", "component": "stock", "title": "Stok", "language": "id", "source": { "spec": "tmf687/4.0.0" },
  "revision": "525fb7b2edb5d35f", "basePath": "/tmf-api/stock/v4",
  "resources": {
    "productStock": {
      "title": "Stok barang", "nameField": "name", "path": "/productStock",
      "fields": {
        "name": { "type": "text", "title": "Nama" },
        "status": { "type": "choice", "title": "Status", "options": [{ "value": "available", "title": "Tersedia" }, { "value": "reserved", "title": "Dipesan" }] },
        "level": { "type": "quantity", "title": "Jumlah tersedia" },
        "kind": { "type": "text", "title": "Jenis" },
        "product": { "type": "reference", "title": "Barang", "at": "stockedProduct.productOffering", "to": "catalog.productOffering" },
        "place": { "type": "reference", "title": "Lokasi", "to": null }
      },
      "states": { "field": "status", "moves": [] }
    },
    "reserveProductStock": {
      "title": "Pemesanan stok", "nameField": ["creationDate"], "path": "/reserveProductStock",
      "fields": {
        "state": { "type": "choice", "title": "Status", "options": [{ "value": "accepted", "title": "Ditahan" }, { "value": "done", "title": "Selesai" }] },
        "creationDate": { "type": "datetime", "title": "Dibuat" },
        "items": { "type": "list", "title": "Barang", "of": { "quantityRequested": { "type": "quantity", "title": "Jumlah diminta" } } }
      },
      "states": { "field": "state", "moves": [{ "from": null, "to": "accepted", "action": "stock.productStock.reserve" }] }
    }
  },
  "events": {
    "stock.productStock.changed": { "title": "Stok barang berubah", "resource": "productStock", "eventType": "ProductStockAttributeValueChangeEvent",
      "exchange": "stock.events", "permission": "stock:productStock:read" },
    "stock.reserveProductStock.created": { "title": "Pemesanan stok dibuat", "resource": "reserveProductStock", "eventType": "ReserveProductStockCreateEvent",
      "exchange": "stock.events", "permission": "stock:reserveProductStock:read" }
  },
  "actions": {
    "stock.productStock.reserve": {
      "title": "Pesan stok", "description": "Menahan barang untuk pesanan.", "resource": "productStock", "kind": "create", "to": "accepted",
      "call": { "method": "POST", "path": "/reserveProductStock", "headers": { "Prefer": "handling=strict" }, "idempotent": true, "keptFor": "forever" },
      "input": {
        "items": { "type": "list", "title": "Barang", "required": true, "at": "reserveProductStockItem", "of": {
          "product": { "type": "reference", "title": "Barang", "to": "catalog.productOffering", "required": true, "at": "requestedProduct.productOffering" },
          "quantity": { "type": "number", "title": "Jumlah", "min": 1, "required": true, "at": "quantityRequested.amount" } } },
        "note": { "type": "text", "title": "Catatan", "maxLength": 200 },
        "priority": { "type": "choice", "title": "Prioritas", "options": [{ "value": "low", "title": "Rendah" }, { "value": "high", "title": "Tinggi" }] }
      },
      "output": {
        "record": { "type": "record", "title": "Pemesanan stok", "to": "stock.reserveProductStock" },
        "done": { "type": "text", "title": "Nomor pelaksanaan", "at": "header:X-Action-Id", "hidden": true }
      },
      "does": ["Mengurangi jumlah tersedia pada stok barang"],
      "emits": ["stock.productStock.changed", "stock.reserveProductStock.created"],
      "refusals": [{ "code": "not-enough", "title": "Stok tidak cukup" }],
      "undo": { "action": "stock.productStock.release", "input": { "record": "output.record" }, "title": "Lepas stok" },
      "permission": "stock:reserveProductStock:create",
      "example": { "items": [{ "product": { "id": "off-1" }, "quantity": 2 }] }
    },
    "stock.productStock.release": {
      "title": "Lepas stok", "resource": "productStock", "kind": "change", "from": ["accepted"], "to": "done",
      "call": { "method": "POST", "path": "/reserveProductStock/{record}/release", "idempotent": true, "keptFor": "forever" },
      "input": { "record": { "type": "reference", "title": "Pemesanan stok", "to": "stock.reserveProductStock", "required": true } },
      "output": { "record": { "type": "record", "title": "Pemesanan stok", "to": "stock.reserveProductStock" } },
      "refusals": [{ "code": "status", "title": "Tidak bisa pada status pemesanan stok sekarang" }],
      "undo": { "never": "Barang yang sudah dilepas bisa langsung dipakai pesanan lain." },
      "permission": "stock:reserveProductStock:release"
    }
  },
  "queries": {
    "stock.productStock.find": { "title": "Cari stok barang", "resource": "productStock", "call": { "method": "GET", "path": "/productStock" },
      "filters": ["name", "status", "product"], "permission": "stock:productStock:list" }
  }
}`

type obj = map[string]any

// in is the object at the end of the keys.
func in(v any, keys ...string) obj {
	for _, k := range keys {
		v = v.(obj)[k]
	}
	return v.(obj)
}

func open(t *testing.T) obj {
	t.Helper()
	var l obj
	dec := json.NewDecoder(strings.NewReader(before))
	dec.UseNumber()
	if err := dec.Decode(&l); err != nil {
		t.Fatal(err)
	}
	return l
}

func listOf(t *testing.T, l obj) *List {
	t.Helper()
	text, err := Text(l)
	if err != nil {
		t.Fatal(err)
	}
	out, err := Parse([]byte(text))
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// short is a change as the cases say it: class, where, what.
func short(c Change) string {
	if len(c.Where) == 0 {
		return c.Class + " " + c.What
	}
	return c.Class + " " + strings.Join(c.Where, "/") + ": " + c.What
}

const (
	reserve = "actions/stock.productStock.reserve"
	release = "actions/stock.productStock.release"
	stocks  = "resources/stock.productStock"
	find    = "queries/stock.productStock.find"
)

// Every row of 02-daftar-kemampuan.md 3.9, and what lies between them.
func TestDiff(t *testing.T) {
	for _, c := range []struct {
		row   string
		first func(l obj) // done to both lists
		edit  func(l obj) // done to the new one
		want  []string
	}{
		// ── breaking ──
		{row: "breaking: an action is gone", edit: func(l obj) { delete(in(l, "actions"), "stock.productStock.release") },
			want: []string{"breaking " + release + ": gone"}},
		{row: "breaking: an event is gone", edit: func(l obj) { delete(in(l, "events"), "stock.productStock.changed") },
			want: []string{"breaking events/stock.productStock.changed: gone"}},
		{row: "breaking: a search is gone", edit: func(l obj) { delete(in(l, "queries"), "stock.productStock.find") },
			want: []string{"breaking " + find + ": gone"}},
		{row: "breaking: what a search looks by is gone", edit: func(l obj) { in(l, "queries", "stock.productStock.find")["filters"] = []any{"name", "status"} },
			want: []string{"breaking " + find + "/filters/product: gone"}},
		{row: "breaking: a field is gone", edit: func(l obj) { delete(in(l, "resources", "productStock", "fields"), "level") },
			want: []string{"breaking " + stocks + "/fields/level: gone"}},
		{row: "breaking: a field in the rows of a list is gone", edit: func(l obj) {
			delete(in(l, "resources", "reserveProductStock", "fields", "items", "of"), "quantityRequested")
		}, want: []string{"breaking resources/stock.reserveProductStock/fields/items/of/quantityRequested: gone"}},
		{row: "breaking: a kind of record is gone, and its fields with it", edit: func(l obj) { delete(in(l, "resources"), "reserveProductStock") },
			want: []string{"breaking resources/stock.reserveProductStock: gone"}},
		{row: "breaking: a value to choose is gone", edit: func(l obj) {
			in(l, "resources", "productStock", "fields", "status")["options"] = []any{obj{"value": "available", "title": "Tersedia"}}
		}, want: []string{"breaking " + stocks + "/fields/status/options/reserved: gone"}},
		{row: "breaking: a value an input takes is gone", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve", "input", "priority")["options"] = []any{obj{"value": "low", "title": "Rendah"}}
		}, want: []string{"breaking " + reserve + "/input/priority/options/high: gone"}},
		{row: "breaking: an output is gone", edit: func(l obj) { delete(in(l, "actions", "stock.productStock.reserve", "output"), "done") },
			want: []string{"breaking " + reserve + "/output/done: gone"}},
		{row: "breaking: an input is gone, and whoever gives it is refused", edit: func(l obj) { delete(in(l, "actions", "stock.productStock.reserve", "input"), "note") },
			want: []string{"breaking " + reserve + "/input/note: gone"}},
		{row: "breaking: a refusal is gone, and so is the way a flow took when it came", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve")["refusals"] = []any{}
		}, want: []string{"breaking " + reserve + "/refusals/not-enough: gone"}},
		{row: "breaking: the type of a field changes", edit: func(l obj) { in(l, "resources", "productStock", "fields", "level")["type"] = "number" },
			want: []string{"breaking " + stocks + "/fields/level: type"}},
		{row: "breaking: the type of an input changes, and nothing else of it is told", edit: func(l obj) {
			note := in(l, "actions", "stock.productStock.reserve", "input", "note")
			note["type"], note["title"] = "integer", "Nomor"
		}, want: []string{"breaking " + reserve + "/input/note: type"}},
		{row: "breaking: a reference leads to another kind of record", edit: func(l obj) { in(l, "resources", "productStock", "fields", "product")["to"] = "catalog.product" },
			want: []string{"breaking " + stocks + "/fields/product: to"}},
		{row: "breaking: an action of another kind is another action", edit: func(l obj) {
			a := in(l, "actions", "stock.productStock.release")
			a["kind"], a["title"] = "create", "Lepas"
		}, want: []string{"breaking " + release + ": kind"}},
		{row: "breaking: a new input has to be given", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve", "input")["shelf"] = obj{"type": "text", "title": "Rak", "required": true}
		}, want: []string{"breaking " + reserve + "/input/shelf: new"}},
		{row: "breaking: an input has to be given now", edit: func(l obj) { in(l, "actions", "stock.productStock.reserve", "input", "note")["required"] = true },
			want: []string{"breaking " + reserve + "/input/note: required"}},
		{row: "breaking: an input that has to be given loses the value it took when it was not", first: func(l obj) {
			in(l, "actions", "stock.productStock.release", "input")["reason"] = obj{"type": "text", "title": "Alasan", "required": true, "default": "-"}
		}, edit: func(l obj) { delete(in(l, "actions", "stock.productStock.release", "input", "reason"), "default") },
			want: []string{"breaking " + release + "/input/reason: default"}},
		{row: "safe: a new input that has to be given, with a value it takes when it is not", edit: func(l obj) {
			in(l, "actions", "stock.productStock.release", "input")["reason"] = obj{"type": "text", "title": "Alasan", "required": true, "default": "-"}
		}, want: []string{"safe " + release + "/input/reason: new"}},
		{row: "breaking: a least value goes up", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve", "input", "items", "of", "quantity")["min"] = json.Number("2")
		}, want: []string{"breaking " + reserve + "/input/items/of/quantity: min"}},
		{row: "breaking: a greatest value comes", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve", "input", "items", "of", "quantity")["max"] = json.Number("100")
		}, want: []string{"breaking " + reserve + "/input/items/of/quantity: max"}},
		{row: "breaking: a text may be shorter", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve", "input", "note")["maxLength"] = json.Number("100")
		}, want: []string{"breaking " + reserve + "/input/note: maxLength"}},
		{row: "breaking: an input takes only the values it offers now", first: func(l obj) {
			in(l, "actions", "stock.productStock.reserve", "input", "priority")["open"] = true
		}, edit: func(l obj) { delete(in(l, "actions", "stock.productStock.reserve", "input", "priority"), "open") },
			want: []string{"breaking " + reserve + "/input/priority: open"}},
		{row: "look: an input takes values it does not offer now", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve", "input", "priority")["open"] = true
		}, want: []string{"look " + reserve + "/input/priority: open"}},
		{row: "breaking: a record has no status any more", edit: func(l obj) { delete(in(l, "resources", "productStock"), "states") },
			want: []string{"breaking " + stocks + ": states"}},

		// ── look ──
		{row: "look: undo becomes never", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve")["undo"] = obj{"never": "Barang yang dipesan langsung dikirim."}
		}, want: []string{"look " + reserve + ": undo"}},
		{row: "look: a new refusal", edit: func(l obj) {
			a := in(l, "actions", "stock.productStock.reserve")
			a["refusals"] = append(a["refusals"].([]any), obj{"code": "no-stock", "title": "Barang ini belum punya stok"})
		}, want: []string{"look " + reserve + "/refusals/no-stock: new"}},
		{row: "look: a new value to choose", edit: func(l obj) {
			f := in(l, "resources", "productStock", "fields", "status")
			f["options"] = append(f["options"].([]any), obj{"value": "unknown", "title": "Belum diketahui"})
		}, want: []string{"look " + stocks + "/fields/status/options/unknown: new"}},
		{row: "look: from changes", edit: func(l obj) { in(l, "actions", "stock.productStock.release")["from"] = []any{"accepted", "inProgress"} },
			want: []string{"look " + release + "/from/inProgress: new"}},
		{row: "look: does changes", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve")["does"] = []any{"Mengurangi jumlah pada stok barang"}
		}, want: []string{"look " + reserve + "/does/Mengurangi jumlah tersedia pada stok barang: gone", "look " + reserve + "/does/Mengurangi jumlah pada stok barang: new"}},
		{row: "look: the permission changes", edit: func(l obj) {
			in(l, "actions", "stock.productStock.reserve")["permission"] = "stock:productStock:reserve"
		}, want: []string{"look " + reserve + ": permission"}},
		{row: "look: what an action leads to, and what it tells", edit: func(l obj) {
			a := in(l, "actions", "stock.productStock.release")
			a["to"], a["emits"] = "inProgress", []any{"stock.productStock.changed"}
		}, want: []string{"look " + release + ": to", "look " + release + "/emits/stock.productStock.changed: new"}},
		{row: "look: how an action is asked for", edit: func(l obj) {
			call := in(l, "actions", "stock.productStock.reserve", "call")
			call["path"], call["keptFor"], call["idempotent"] = "/reserveProductStock/new", "24h", false
		}, want: []string{"look " + reserve + ": call.idempotent", "look " + reserve + ": call.keptFor", "look " + reserve + ": call.path"}},
		{row: "look: the address, where the events go, and another version of the contract", edit: func(l obj) {
			l["basePath"], l["apiVersion"] = "/tmf-api/stock/v5", "capabilities/v2"
			in(l, "events", "stock.productStock.changed")["exchange"] = "stocks.events"
		}, want: []string{"look apiVersion", "look basePath", "look events/stock.productStock.changed: exchange"}},
		{row: "look: a reference leads to more kinds, another to none here", edit: func(l obj) {
			fields := in(l, "resources", "productStock", "fields")
			in(fields, "product")["to"] = []any{"catalog.productOffering", "catalog.product"}
			in(l, "actions", "stock.productStock.release", "output", "record")["to"] = nil
		}, want: []string{"look " + stocks + "/fields/product: to", "look " + release + "/output/record: to"}},
		{row: "look: a text gets values to suggest", edit: func(l obj) {
			in(l, "resources", "productStock", "fields")["kind"] = obj{"type": "choice", "title": "Jenis", "open": true, "options": []any{obj{"value": "a", "title": "A"}}}
		}, want: []string{"look " + stocks + "/fields/kind: type"}},
		{row: "look: values that are not offered may come", edit: func(l obj) { in(l, "resources", "productStock", "fields", "status")["open"] = true },
			want: []string{"look " + stocks + "/fields/status: open"}},
		{row: "look: what is personal, where a field is, what is hidden", edit: func(l obj) {
			f := in(l, "resources", "productStock", "fields")
			in(f, "name")["personal"] = true
			in(f, "product")["at"] = "stockedProduct.product"
			in(l, "actions", "stock.productStock.reserve", "output", "record")["hidden"] = true
		}, want: []string{"look " + stocks + "/fields/name: personal", "look " + stocks + "/fields/product: at", "look " + reserve + "/output/record: hidden"}},
		{row: "look: an action is retired", edit: func(l obj) {
			in(l, "actions", "stock.productStock.release")["retired"] = obj{"since": "2026-12-30", "instead": "stock.productStock.reserve"}
		}, want: []string{"look " + release + ": retired"}},
		{row: "look: the status is another field", edit: func(l obj) { in(l, "resources", "productStock", "states")["field"] = "kind" },
			want: []string{"look " + stocks + ": states.field"}},
		{row: "look: what nobody has said anything about", edit: func(l obj) { in(l, "resources", "productStock")["colour"] = "red" },
			want: []string{"look " + stocks + ": colour"}},

		// ── safe ──
		{row: "safe: what is added", edit: func(l obj) {
			in(l, "actions")["stock.productStock.count"] = obj{"title": "Hitung", "resource": "productStock", "kind": "change"}
			in(l, "events")["stock.productStock.created"] = obj{"title": "Stok barang dibuat", "resource": "productStock"}
			in(l, "queries")["stock.reserveProductStock.find"] = obj{"title": "Cari pemesanan stok", "resource": "reserveProductStock"}
			in(l, "resources")["adjustProductStock"] = obj{"title": "Penyesuaian stok", "path": "/adjustProductStock"}
			in(l, "resources", "productStock", "fields")["minStockLevel"] = obj{"type": "quantity", "title": "Batas minimum"}
			in(l, "actions", "stock.productStock.reserve", "input")["for"] = obj{"type": "reference", "title": "Untuk", "to": "order.productOrder"}
			in(l, "actions", "stock.productStock.release", "output")["done"] = obj{"type": "text", "title": "Nomor pelaksanaan"}
			in(l, "queries", "stock.productStock.find")["filters"] = []any{"name", "status", "product", "level"}
		}, want: []string{
			"safe resources/stock.adjustProductStock: new", "safe " + stocks + "/fields/minStockLevel: new", "safe events/stock.productStock.created: new",
			"safe actions/stock.productStock.count: new", "safe " + release + "/output/done: new", "safe " + reserve + "/input/for: new",
			"safe " + find + "/filters/level: new", "safe queries/stock.reserveProductStock.find: new",
		}},
		{row: "safe: titles", edit: func(l obj) {
			l["title"] = "Gudang"
			in(l, "resources", "productStock")["title"] = "Stok"
			in(l, "resources", "productStock", "fields", "level")["title"] = "Jumlah"
			in(l, "events", "stock.productStock.changed")["title"] = "Stok berubah"
			a := in(l, "actions", "stock.productStock.reserve")
			a["title"], a["description"], a["icon"] = "Pesan barang", "Menahan barang.", "Package"
			in(a, "undo")["title"] = "Lepas barang"
			in(l, "queries", "stock.productStock.find")["title"] = "Cari stok"
		}, want: []string{
			"safe title", "safe " + stocks + ": title", "safe " + stocks + "/fields/level: title", "safe events/stock.productStock.changed: title",
			"safe " + reserve + ": title", "safe " + reserve + ": description", "safe " + reserve + ": icon", "safe " + reserve + ": undo.title",
			"safe " + find + ": title",
		}},
		{row: "safe: the title of a value and of a refusal", edit: func(l obj) {
			in(l, "resources", "productStock", "fields", "status")["options"] = []any{obj{"value": "available", "title": "Ada"}, obj{"value": "reserved", "title": "Dipesan"}}
			in(l, "actions", "stock.productStock.reserve")["refusals"] = []any{obj{"code": "not-enough", "title": "Kurang"}}
		}, want: []string{"safe " + stocks + "/fields/status/options/available: title", "safe " + reserve + "/refusals/not-enough: title"}},
		{row: "safe: limits that allow more, and an input that need not be given", edit: func(l obj) {
			input := in(l, "actions", "stock.productStock.reserve", "input")
			delete(in(input, "items", "of", "quantity"), "min")
			in(input, "note")["maxLength"] = json.Number("500")
			delete(in(input, "items"), "required")
		}, want: []string{"safe " + reserve + "/input/items/of/quantity: min", "safe " + reserve + "/input/items: required", "safe " + reserve + "/input/note: maxLength"}},
		{row: "safe: what can be taken back now, and why it cannot in other words", edit: func(l obj) {
			in(l, "actions", "stock.productStock.release")["undo"] = obj{"action": "stock.productStock.reserve", "input": obj{"items": "input.items"}}
		}, want: []string{"safe " + release + ": undo"}},
		{row: "safe: a reference that leads to records of this application now, an answer kept longer", first: func(l obj) {
			in(l, "actions", "stock.productStock.release", "call")["keptFor"] = "24h"
		}, edit: func(l obj) {
			in(l, "resources", "productStock", "fields", "place")["to"] = "place.geographicSite"
			in(l, "actions", "stock.productStock.release", "call")["keptFor"] = "forever"
			delete(in(l, "actions", "stock.productStock.reserve"), "example")
		}, want: []string{"safe " + stocks + "/fields/place: to", "safe " + release + ": call.keptFor", "safe " + reserve + ": example"}},

		// ── nothing ──
		{row: "nothing: another revision, a comment, members in another order", edit: func(l obj) {
			l["revision"], l["$comment"] = "0123456789abcdef", "made again"
			in(l, "resources", "productStock", "states")["moves"] = []any{obj{"from": "a", "to": "b", "action": "stock.productStock.release"}}
		}},
	} {
		old, l := open(t), open(t)
		if c.first != nil {
			c.first(old)
			c.first(l)
		}
		c.edit(l)
		got, err := Diff(listOf(t, old), listOf(t, l))
		if err != nil {
			t.Errorf("%s: %v", c.row, err)
			continue
		}
		var have []string
		for _, change := range got {
			have = append(have, short(change))
		}
		if !slices.Equal(have, c.want) {
			t.Errorf("%s:\n have %q\n want %q", c.row, have, c.want)
		}
	}
}

func TestDiffWholeLists(t *testing.T) {
	stock := listOf(t, open(t))
	if got, err := Diff(stock, nil); err != nil || len(got) != 1 || short(got[0]) != "breaking gone" || got[0].String() != "gone" {
		t.Errorf("a component that is gone: %v %v", got, err)
	}
	if got, err := Diff(nil, stock); err != nil || len(got) != 1 || short(got[0]) != "safe new" {
		t.Errorf("a component that is new: %v %v", got, err)
	}
	if got, err := Diff(stock, listOf(t, open(t))); err != nil || got != nil {
		t.Errorf("the same list: %v %v", got, err)
	}
	other := open(t)
	other["component"] = "stocks"
	if _, err := Diff(stock, listOf(t, other)); err == nil {
		t.Error("the lists of two components are compared")
	}
	data, err := json.Marshal(Change{Class: Breaking, Where: []string{}, What: "gone"})
	if err != nil || string(data) != `{"class":"breaking","where":[],"what":"gone"}` {
		t.Errorf("in JSON: %s %v", data, err)
	}
}

// What a change says in a line, for whoever reads it in a terminal or in the report of generate.
func TestChangeInWords(t *testing.T) {
	for _, c := range []struct {
		change Change
		want   string
	}{
		{Change{Breaking, strings.Split(reserve+"/input/items/of/quantity", "/"), "min", json.Number("1"), json.Number("2")},
			"action stock.productStock.reserve, input items.quantity: min 1 → 2"},
		{Change{Breaking, strings.Split(stocks+"/fields/status/options/reserved", "/"), "gone", nil, nil},
			`resource stock.productStock, field status, value "reserved": gone`},
		{Change{Breaking, strings.Split(reserve+"/input/shelf", "/"), "new", nil, "required"},
			"action stock.productStock.reserve, input shelf: new, required"},
		{Change{Look, strings.Split(find+"/filters/name", "/"), "gone", nil, nil}, "search stock.productStock.find, filter name: gone"},
		{Change{Look, []string{"actions", "stock.productStock.reserve", "does", "Membuat catatan"}, "new", nil, nil},
			`action stock.productStock.reserve, does "Membuat catatan": new`},
		{Change{Look, []string{}, "basePath", "/a", "/b"}, `basePath "/a" → "/b"`},
		{Change{Breaking, strings.Split(reserve+"/input/note", "/"), "maxLength", nil, json.Number("100")},
			"action stock.productStock.reserve, input note: maxLength none → 100"},
		{Change{Breaking, strings.Split(reserve+"/input/note", "/"), "required", false, true},
			"action stock.productStock.reserve, input note: required false → true"},
	} {
		if got := c.change.String(); got != c.want {
			t.Errorf("have %s\nwant %s", got, c.want)
		}
	}
}

// What the flows use decides which changes are told: those of what they use, and nothing else.
func TestUsed(t *testing.T) {
	used, err := ParseUsed([]byte(`{
		"actions": { "stock.productStock.reserve": ["items", "note"] },
		"events": { "stock.productStock.changed": [] },
		"queries": { "stock.productStock.find": ["name"] },
		"resources": { "stock.productStock": ["status", "validFor"] },
		"flows": {
			"pesanan": { "actions": { "stock.productStock.reserve": ["items"] } },
			"laporan": { "resources": { "stock.productStock": ["level"] } }
		}}`))
	if err != nil {
		t.Fatal(err)
	}
	at := func(where string) []string {
		if where == "" {
			return []string{}
		}
		return strings.Split(where, "/")
	}
	for _, c := range []struct {
		class, where, what string
		touched            bool
		flows              []string
	}{
		{Breaking, reserve, "gone", true, []string{"pesanan"}},
		{Breaking, release, "gone", false, nil},
		{Breaking, reserve + "/input/note", "gone", true, nil},
		{Breaking, reserve + "/input/priority", "gone", false, nil},
		{Breaking, reserve + "/input/shelf", "new", true, []string{"pesanan"}},
		{Breaking, reserve + "/input/note", "required", true, []string{"pesanan"}},
		{Breaking, reserve + "/input/priority", "required", true, []string{"pesanan"}},
		{Look, reserve + "/input/priority", "at", false, nil},
		{Breaking, reserve + "/input/items/of/quantity", "min", true, []string{"pesanan"}},
		{Breaking, reserve + "/output/done", "gone", true, []string{"pesanan"}},
		{Breaking, stocks + "/fields/status/options/reserved", "gone", true, nil},
		{Breaking, stocks + "/fields/level", "gone", true, []string{"laporan"}},
		{Breaking, stocks + "/fields/validFor.startDateTime", "gone", true, nil},
		{Breaking, stocks + "/fields/name", "gone", false, nil},
		{Look, stocks, "nameField", true, []string{"laporan"}},
		{Breaking, "resources/stock.reserveProductStock", "gone", false, nil},
		{Breaking, find + "/filters/name", "gone", true, nil},
		{Breaking, find + "/filters/product", "gone", false, nil},
		{Look, find, "permission", true, nil},
		{Breaking, "events/stock.productStock.changed", "gone", true, nil},
		{Breaking, "events/stock.reserveProductStock.created", "gone", false, nil},
		{Look, "", "basePath", true, []string{"laporan", "pesanan"}},
	} {
		touched, flows := used.Whom("stock", Change{Class: c.class, Where: at(c.where), What: c.what})
		if touched != c.touched || !reflect.DeepEqual(flows, c.flows) {
			t.Errorf("%s %s: %v %v, want %v %v", c.where, c.what, touched, flows, c.touched, c.flows)
		}
	}
	if touched, _ := used.Whom("order", Change{Class: Breaking, Where: []string{}, What: "gone"}); touched {
		t.Error("a component nobody uses is used")
	}
	if _, err := ParseUsed([]byte(`{"actions": ["x"]}`)); err == nil {
		t.Error("names without what they use are taken")
	}
	if u, err := ParseUsed([]byte(`{}`)); err != nil || u.anyOf("stock") {
		t.Errorf("nothing used: %v", err)
	}
}
