package rules

import (
	"bytes"
	"encoding/json"
	"maps"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

var jakarta, _ = time.LoadLocation("Asia/Jakarta")

// flows are the three examples of the contract by name.
func flows(t testing.TB) map[string]map[string]any {
	t.Helper()
	data, err := os.ReadFile("testdata/flows.json")
	if err != nil {
		t.Fatal(err)
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.UseNumber()
	out := map[string]map[string]any{}
	for d.More() {
		var one map[string]any
		if err := d.Decode(&one); err != nil {
			t.Fatal(err)
		}
		out[one["name"].(string)] = one
	}
	return out
}

func parse(t testing.TB, raw map[string]any) *Document {
	t.Helper()
	data, err := json.Marshal(raw)
	if err != nil {
		t.Fatal(err)
	}
	d, problems := Parse(data)
	if len(problems) > 0 {
		t.Fatalf("%v: %+v", raw["name"], problems)
	}
	return d
}

func catalog(t testing.TB) *Catalog {
	t.Helper()
	var lists [][]byte
	for _, name := range []string{"stock", "order", "bill", "procurement", "inspection"} {
		data, err := os.ReadFile("testdata/" + name + ".json")
		if err != nil {
			t.Fatal(err)
		}
		lists = append(lists, data)
	}
	c, err := NewCatalog(lists...)
	if err != nil {
		t.Fatal(err)
	}
	c.Flows = map[string]FlowInfo{}
	for name, raw := range flows(t) {
		if d := parse(t, raw); d.Start.Manual != nil {
			c.Flows[name] = FlowInfo{Title: d.Called(), Ask: d.Start.Manual.Ask}
		}
	}
	c.Roles = map[string]string{}
	for _, role := range []string{"admin-penjualan", "manajer-penjualan", "kepala-bagian", "direktur", "wakil-direktur", "gudang", "pembelian"} {
		c.Roles[role] = role
	}
	return c
}

func said(problems []Problem) []string {
	out := make([]string, len(problems))
	for i, p := range problems {
		out[i] = strings.Join([]string{p.Level, p.Step, p.Field, p.Code}, " ")
	}
	return out
}

func TestExamplesCanBePublished(t *testing.T) {
	want := map[string][]string{
		"pesanan-sampai-tagihan": nil,
		"pembelian-barang": {
			"warning large branches.0.when maybe-empty",
			"warning accept refused refusal-open", "warning send refused refusal-open",
			"warning close refused refusal-open", "warning cancel-purchase refused refusal-open",
		},
		"periksa-barang": nil,
	}
	cat := catalog(t)
	for name, raw := range flows(t) {
		if got := said(Check(parse(t, raw), cat, "id")); !slices.Equal(got, want[name]) {
			t.Errorf("%s:\n  %s", name, strings.Join(got, "\n  "))
		}
	}
}

// step finds a step in a raw flow to change it.
func step(raw map[string]any, id string) map[string]any {
	for _, s := range raw["steps"].([]any) {
		if s := s.(map[string]any); s["id"] == id {
			return s
		}
	}
	return nil
}

func clone(v any) any {
	switch x := v.(type) {
	case map[string]any:
		out := maps.Clone(x)
		for k := range out {
			out[k] = clone(out[k])
		}
		return out
	case []any:
		out := slices.Clone(x)
		for i := range out {
			out[i] = clone(out[i])
		}
		return out
	}
	return v
}

// Every code of flow-api.md, 6, has a flow that is wrong in that one thing.
func TestEveryCode(t *testing.T) {
	const order, purchase, manual = "pesanan-sampai-tagihan", "pembelian-barang", "periksa-barang"
	type m = map[string]any
	set := func(id string, pairs ...any) func(m) {
		return func(raw m) {
			s := step(raw, id)
			for i := 0; i < len(pairs); i += 2 {
				if pairs[i+1] == nil {
					delete(s, pairs[i].(string))
				} else {
					s[pairs[i].(string)] = pairs[i+1]
				}
			}
		}
	}
	add := func(steps ...any) func(m) {
		return func(raw m) { raw["steps"] = append(raw["steps"].([]any), steps...) }
	}
	branch := func(id string, i int, pairs ...any) func(m) {
		return func(raw m) {
			b := step(raw, id)["branches"].([]any)[i].(m)
			for j := 0; j < len(pairs); j += 2 {
				b[pairs[j].(string)] = pairs[j+1]
			}
		}
	}
	condition := func(c m) func(m) { return branch("big-order", 0, "when", c) }
	cases := []struct {
		flow, want string
		change     func(m)
	}{
		{order, "error  start.next start-missing", func(raw m) { raw["start"].(m)["next"] = "gone" }},
		{order, "error  start start-missing", func(raw m) { delete(raw["start"].(m), "event") }},
		{order, "error done id id-taken", add(m{"id": "done", "type": "end", "title": "Lagi"})},
		{order, "error make-bill next next-missing", set("make-bill", "next", nil)},
		{order, "error big-order otherwise.next next-missing", set("big-order", "otherwise", m{"title": "Lainnya"})},
		{order, "error make-bill next step-missing", set("make-bill", "next", "gone")},
		{order, "error big-order branches branch-missing", set("big-order", "branches", []any{})},
		{purchase, "error prepare branches branch-missing", func(raw m) { s := step(raw, "prepare"); s["branches"] = s["branches"].([]any)[:1] }},
		{order, "error approve outcomes outcome-missing", set("approve", "outcomes", []any{})},
		{order, "error alone id unreachable", add(m{"id": "alone", "type": "wait", "title": "Sendiri", "for": "1d", "next": "done"})},
		{purchase, "error complaints next no-end", func(raw m) {
			set("complaints", "next", "again")(raw)
			add(m{"id": "again", "type": "wait", "title": "Lagi", "for": "1d", "next": "complaints"})(raw)
		}},
		{order, "error accept-order next loop", set("make-bill", "next", "accept-order")},
		{purchase, "error send next outside-branch", set("send", "next", "close")},
		{purchase, "error stop-here type end-in-branch", func(raw m) {
			set("send", "next", "stop-here")(raw)
			add(m{"id": "stop-here", "type": "end", "title": "Selesai"})(raw)
		}},
		{purchase, "error prepare branches.1.next no-join", set("make-room", "outcomes", []any{m{"id": "ready", "title": "Siap", "next": "attention"}})},
		{order, "error reserve action action-missing", set("reserve", "action", nil)},
		{order, "error reserve action action-gone", set("reserve", "action", "stock.productStock.borrow")},
		{purchase, "error arrive event event-missing", set("arrive", "event", nil)},
		{purchase, "error arrive event event-gone", set("arrive", "event", "procurement.purchaseOrder.informationRequired")},
		{purchase, "error latest find find-missing", set("latest", "find", nil)},
		{purchase, "error latest find find-gone", set("latest", "find", "procurement.supplier.find")},
		{purchase, "error check-line flow flow-missing", set("check-line", "flow", nil)},
		{purchase, "error check-line flow flow-gone", set("check-line", "flow", "tidak-ada")},
		{order, "error make-bill input.customer input-required", func(raw m) { delete(step(raw, "make-bill")["input"].(m), "customer") }},
		{order, "error make-bill input.colour input-unknown", func(raw m) { step(raw, "make-bill")["input"].(m)["colour"] = "merah" }},
		{order, "error reserve input.items.size input-unknown", func(raw m) { step(raw, "reserve")["input"].(m)["items"].(m)["as"].(m)["size"] = "XL" }},
		{order, "error reserve input.items.product input-required", func(raw m) { delete(step(raw, "reserve")["input"].(m)["items"].(m)["as"].(m), "product") }},
		{order, "error make-bill input.amount input-type", func(raw m) { step(raw, "make-bill")["input"].(m)["amount"] = m{"from": "start.creationDate"} }},
		{order, "error make-bill input.customer input-type", func(raw m) {
			step(raw, "make-bill")["input"].(m)["customer"] = m{"from": "start.productOrderItem[0].productOffering"}
		}},
		{order, "error make-bill input.subject many-values", func(raw m) {
			step(raw, "make-bill")["input"].(m)["subject"] = m{"from": "start.productOrderItem.quantity"}
		}},
		{order, "error big-order branches.0.when input-type", condition(m{"field": "start.state", "is": "lunas"})},
		{order, "error big-order branches.0.when operator-type", condition(m{"field": "start.state", "atLeast": json.Number("3")})},
		{order, "error big-order branches.0.when operator-type", condition(m{"field": "start.total", "before": "2026-12-26"})},
		{order, "error big-order branches.0.when many-values", condition(m{"field": "start.productOrderItem.quantity", "moreThan": json.Number("3")})},
		{order, "error big-order branches.0.when field-unknown", condition(m{"field": "start.colour", "is": "merah"})},
		{order, "error big-order branches.0.when field-unknown", condition(m{"some": "start.productOrderItem", "where": m{"field": "item.colour", "is": "merah"}})},
		{order, "error big-order branches.0.when field-later", condition(m{"field": "steps.approve.outcome", "is": "approved"})},
		{purchase, "error accept input.reason field-later", func(raw m) { step(raw, "accept")["input"].(m)["reason"] = m{"from": "steps.approve-director.note"} }},
		{order, "error  stop.0.match match-missing", func(raw m) { delete(raw["stop"].([]any)[0].(m), "match") }},
		{purchase, "error arrive match match-missing", set("arrive", "match", nil)},
		{purchase, "error send undo undo-open", set("send", "undo", nil)},
		{order, "error approve who who-missing", set("approve", "who", nil)},
		{order, "error approve who.role who-unknown", set("approve", "who", m{"role": "raja"})},
		{purchase, "error complaints for too-long", set("complaints", "for", "60w")},
		{order, "error reserve retry.for too-long", set("reserve", "retry", m{"for": "31d"})},
		{order, "warning done title title-missing", set("done", "title", nil)},
		{order, "warning big-order branches.0.when maybe-empty", func(raw m) { s := step(raw, "big-order"); s["branches"] = s["branches"].([]any)[:1] }},
		{order, "warning hold-order refused refusal-open", func(raw m) { delete(raw["defaults"].(m), "refused") }},
		{order, "warning approve due due-open", set("approve", "due", nil)},
		{order, "warning approve overdue overdue-open", set("approve", "overdue", nil)},
		{manual, "warning  start.about about-open", func(raw m) {
			delete(raw["start"].(m), "about")
			ask := raw["start"].(m)["manual"].(m)
			ask["ask"] = append(ask["ask"].([]any), m{"name": "site", "type": "reference", "to": "inspection.site"})
		}},
		{order, "warning big-order branches.0.when unit-open", condition(m{"field": "start.total", "atLeast": json.Number("10000000")})},
		{order, "warning accept-order undo undo-blocked", set("accept-order", "undo", nil)},
		{order, "warning hold-order action starts-itself", func(raw m) { raw["start"].(m)["event"] = "order.productOrder.changed" }},
		{manual, "error  start.when field-unknown", func(raw m) { raw["start"].(m)["when"] = m{"field": "start.colour", "is": "merah"} }},
	}
	cat, codes := catalog(t), map[string]bool{}
	for _, c := range cases {
		raw := clone(flows(t)[c.flow]).(m)
		c.change(raw)
		got := said(Check(parse(t, raw), cat, "id"))
		if !slices.Contains(got, c.want) {
			t.Errorf("want %q, got:\n  %s", c.want, strings.Join(got, "\n  "))
		}
		codes[c.want[strings.LastIndex(c.want, " ")+1:]] = true
	}
	// said by the shape, by a schedule, or by a component that is retired or not safe to call twice
	for _, elsewhere := range []string{"shape", "submitter-unknown", "retired", "action-unsafe", "too-many"} {
		codes[elsewhere] = true
	}
	for _, code := range contractCodes(t) {
		if !codes[code] {
			t.Errorf("no case for %q", code)
		}
	}
}

// contractCodes are the codes in the two tables of flow-api.md, 6.
func contractCodes(t *testing.T) []string {
	data, err := os.ReadFile("../../../../../docs/solution-engine/kontrak/flow-api.md")
	if err != nil {
		t.Log(err) // the plans may be gone one day
		return nil
	}
	_, part, _ := strings.Cut(string(data), "\n## 6. ")
	part, _, _ = strings.Cut(part, "\n## 7. ")
	var out []string
	for line := range strings.Lines(part) {
		cells := strings.Split(line, "|")
		if len(cells) < 3 || !strings.HasPrefix(strings.TrimSpace(cells[1]), "`") || strings.Contains(cells[1], "code") {
			continue
		}
		for _, code := range strings.Split(cells[1], ",") {
			out = append(out, strings.Trim(strings.TrimSpace(code), "`"))
		}
	}
	if len(out) < 40 {
		t.Fatalf("only %d codes found in flow-api.md", len(out))
	}
	return out
}

func TestRetiredAndUnsafeActions(t *testing.T) {
	cat, no := catalog(t), false
	a := cat.Action("stock.productStock.reserve")
	a.Call.Idempotent = &no
	a.Retired = &struct {
		Instead string `json:"instead"`
	}{"stock.productStock.release"}
	got := said(Check(parse(t, flows(t)["pesanan-sampai-tagihan"]), cat, "id"))
	for _, want := range []string{"warning reserve action retired", "warning reserve action action-unsafe"} {
		if !slices.Contains(got, want) {
			t.Errorf("no %q in %q", want, got)
		}
	}
}

func TestShape(t *testing.T) {
	type m = map[string]any
	for want, change := range map[string]func(m){
		"error approve wo shape":        func(raw m) { step(raw, "approve")["wo"] = true },
		"error approve type shape":      func(raw m) { step(raw, "approve")["type"] = "vote" },
		"error approve show.2.of shape": func(raw m) { step(raw, "approve")["show"].([]any)[2].(m)["of"] = []any{} },
		"error reserve retry.for shape": func(raw m) { step(raw, "reserve")["retry"] = m{"for": "soon"} },
		"error big-order branches.0.when shape": func(raw m) {
			step(raw, "big-order")["branches"].([]any)[0].(m)["when"] = m{"field": "start.a", "is": true, "isNot": false}
		},
		"error  start shape": func(raw m) { raw["start"].(m)["manual"] = m{} },
		"error  name shape":  func(raw m) { raw["name"] = "Pesanan" },
		"error  steps shape": func(raw m) { delete(raw, "steps") },
	} {
		raw := clone(flows(t)["pesanan-sampai-tagihan"]).(m)
		change(raw)
		data, _ := json.Marshal(raw)
		if _, problems := Parse(data); !slices.Contains(said(problems), want) {
			t.Errorf("want %q, got %q", want, said(problems))
		}
	}
	if _, problems := Parse([]byte(`{"apiVersion":`)); len(problems) != 1 || problems[0].Code != "shape" {
		t.Errorf("half a document: %v", problems)
	}
}

func TestFingerprintForgetsTheDrawing(t *testing.T) {
	raw := clone(flows(t)["pesanan-sampai-tagihan"]).(map[string]any)
	print := func() string {
		data, _ := json.Marshal(raw)
		sum, err := Fingerprint(data)
		if err != nil {
			t.Fatal(err)
		}
		return sum
	}
	before := print()
	raw["view"] = map[string]any{"folded": []any{"approve"}}
	if print() != before {
		t.Error("folding a step made another flow of it")
	}
	raw["title"] = "Pesanan"
	if print() == before {
		t.Error("a new title is the same flow")
	}
}
