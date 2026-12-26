package domain

import (
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"

	"tmfoda/internal/ir"
)

const small = `apiVersion: behavior/v1
kind: Behavior
spec: tmf736/5.0.0
title: { id: Bagi hasil, en: Revenue sharing }
resources:
  - name: PartyRevSharingModel
    called: [name]
    fields:
      - { name: lifecycleStatus, initial: { from: baseType, or: active } }
      - { name: number, label: Nomor, at: id, autoNumber: "RSM-{yyyy}-{000}" }
      - { name: closedAt, initial: now, managed: true }
    actions:
      - name: close
        label: { id: Tutup, en: Close }
        from: [active]
        to: closed
        reason: { label: Alasan }
        set: { closedAt: now, "note[].text": null, count: 3, by: me }
        effects:
          - { do: append, list: note, when: { field: ask.reason, filled: true }, set: { text: { from: ask.reason } } }
          - do: subtract
            each: item
            record: { find: Stock, where: { id: { same: item.stock.id }, state: open }, none: no-stock }
            field: level
            amount: { from: item.level }
            min: 0
            refuse: too-few
            fill: { state: done }
        refusals: { no-stock: Tidak ada stok, too-few: { id: Kurang, en: Too few } }
        undo: auto
      - name: open
        kind: create
        label: Buka
        ask: [{ name: rows, label: Baris, at: item, of: [{ name: amount, label: Jumlah, at: level.amount, min: 1.5 }] }]
        send: { "item[].id": "{n}" }
        failed: refused
        undo: { never: Tidak bisa }
`

func TestBehavior(t *testing.T) {
	b, err := ParseBehavior([]byte(small))
	if err != nil {
		t.Fatal(err)
	}
	if b.Title.In("en") != "Revenue sharing" || b.Title.In("fr") != "" || b.Resources[0].Fields[1].Label.In("en") != "Nomor" {
		t.Errorf("texts = %v", b.Title)
	}
	r := b.Resource("PartyRevSharingModel")
	if f := r.Fields[0].Initial; f.Kind != ir.ValueFrom || f.From != "baseType" || f.Or.Is != "active" {
		t.Errorf("initial = %+v", f)
	}
	if r.Fields[1].Place() != "id" || r.Fields[0].Place() != "lifecycleStatus" {
		t.Errorf("places = %q %q", r.Fields[1].Place(), r.Fields[0].Place())
	}
	set := r.Actions[0].Set
	if set["closedAt"].Kind != ir.ValueNow || set["note[].text"].Kind != ir.ValueNull || set["by"].Kind != ir.ValueMe || set["count"].Is != json.Number("3") {
		t.Errorf("set = %+v", set)
	}
	effects := r.Actions[0].Effects
	if effects[0].Record != nil || string(effects[0].When) != `{"field":"ask.reason","filled":true}` {
		t.Errorf("append = %+v", effects[0])
	}
	if target := effects[1].Record; target.Find != "Stock" || target.Where["id"].Kind != ir.ValueSame || target.Where["state"].Is != "open" || target.None != "no-stock" || effects[1].Min.String() != "0" {
		t.Errorf("subtract = %+v", target)
	}
	if u := r.Actions[0].Undo; u.Action != ir.UndoAuto || u.Never != nil {
		t.Errorf("undo = %+v", u)
	}
	open := r.Actions[1]
	if !open.Creates() || open.Failed.To != "refused" || open.Undo.Never.In("id") != "Tidak bisa" || open.Send["item[].id"].Kind != ir.ValueNumber || open.Ask[0].Of[0].Min.String() != "1.5" {
		t.Errorf("open = %+v", open)
	}
}

func TestBehaviorRejects(t *testing.T) {
	cases := map[string]struct{ was, is, where string }{
		"unknown key":           {"to: closed\n", "to: closed\n        then: x\n", "then"},
		"unknown key of a file": {"kind: Behavior\n", "kind: Behavior\nextra: 1\n", "extra"},
		"another version":       {"behavior/v1", "behavior/v9", "apiVersion"},
		"unknown effect":        {"do: append", "do: multiply", "effects/0/do"},
		"subtract of nothing":   {"            field: level\n", "", "effects/1"},
		"a path":                {"called: [name]", "called: ['a..b']", "called/0"},
		"a new one from where":  {"kind: create\n", "kind: create\n        from: [active]\n", "actions/1"},
		"undo of a new one":     {"        undo: { never: Tidak bisa }\n", "", "actions/1"},
		"a number":              {"RSM-{yyyy}-{000}", "RSM-{yyyy}", "autoNumber"},
		"a language":            {"en: Close", "fr: Fermer", "label"},
	}
	for name, c := range cases {
		if !strings.Contains(small, c.was) {
			t.Errorf("%s: the test does not fit any more", name)
			continue
		}
		_, err := ParseBehavior([]byte(strings.Replace(small, c.was, c.is, 1)))
		if err == nil {
			t.Errorf("%s: accepted", name)
		} else if !strings.Contains(err.Error(), c.where) {
			t.Errorf("%s: the error does not say where: %v", name, err)
		}
	}
}

func TestBehaviorBelongs(t *testing.T) {
	doc := &ir.Document{IR: ir.IR{Meta: ir.Meta{TMFNumber: "736", SpecVersion: "5.0"}, Resources: []ir.Resource{{Name: "PartyRevSharingModel"}}}}
	cases := map[string]string{
		small: "",
		strings.Replace(small, "tmf736/5.0.0", "tmf736/4.0.0", 1):                "is about tmf736/4.0.0",
		strings.Replace(small, "tmf736/5.0.0", "tmf622/5.0.0", 1):                "is about tmf622/5.0.0",
		strings.Replace(small, "name: PartyRevSharingModel", "name: Nothing", 1): "no resource Nothing",
		strings.Replace(small, "name: open\n", "name: close\n", 1):               "close appears twice",
	}
	for src, want := range cases {
		path := t.TempDir() + "/b.yaml"
		if err := os.WriteFile(path, []byte(src), 0o600); err != nil {
			t.Fatal(err)
		}
		doc.Behavior = nil
		err := LoadBehavior(path, doc)
		if (want == "") != (err == nil) || (err != nil && !strings.Contains(err.Error(), want)) {
			t.Errorf("want %q, got %v", want, err)
		}
		if (doc.Behavior != nil) != (err == nil) {
			t.Error("a behavior that does not belong was taken over")
		}
	}
}

// The contract the other stages were built against (docs/solution-engine).
func TestBehaviorOfTheContract(t *testing.T) {
	data, err := os.ReadFile("../../../../docs/solution-engine/kontrak/behavior.example.yaml")
	if err != nil {
		t.Skip("the contract is not here")
	}
	n := 0
	dec := yaml.NewDecoder(bytes.NewReader(data))
	for {
		var one yaml.Node
		if dec.Decode(&one) != nil {
			break
		}
		src, err := yaml.Marshal(&one)
		if err != nil {
			t.Fatal(err)
		}
		b, err := ParseBehavior(src)
		if err != nil {
			t.Fatal(err)
		}
		n++
		if len(b.Resources) == 0 || b.Title.In("en") == "" {
			t.Errorf("%s = %+v", b.Spec, b)
		}
	}
	if n != 3 {
		t.Errorf("%d documents, want 3", n)
	}
}
