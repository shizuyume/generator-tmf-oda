package describe

import (
	"bytes"
	"testing"

	"github.com/santhosh-tekuri/jsonschema/v6"

	"tmfoda/internal/capability"
	"tmfoda/internal/domain"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
)

// A domain in a solution says what it can do as an API of TM Forum does: its steps are actions, called by the names it
// gives them, or else by those they have in it; nothing is made up.
func TestDomainList(t *testing.T) {
	doc, err := domain.Load("../domain/testdata/inspection.domain.yaml")
	if err != nil {
		t.Fatal(err)
	}
	doc.IR.Meta.Component = "check"
	doc.Solution = &ir.Solution{Name: "demo", Language: "id"}
	model, err := gen.Build(doc)
	if err != nil {
		t.Fatal(err)
	}
	data, missing, err := List(Component{Doc: doc, Model: model, Title: "Pemeriksaan"})
	if err != nil || len(missing) > 0 {
		t.Fatalf("%v, made up: %v", err, missing)
	}
	inst, err := jsonschema.UnmarshalJSON(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	s, err := schema()
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Validate(inst); err != nil {
		t.Errorf("the list does not fit its schema: %v", err)
	}
	l, err := capability.Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	for name, path := range map[string]string{"check.inspection.assign": "/inspection/{record}/assign", "check.inspection.cancel": "/inspection/{record}/cancel",
		"check.inspection.undoCancel": "/inspection/{record}/cancel/undo", "check.sheetVersion.newVersion": "/sheetVersion/{record}/newVersion"} {
		if a := l.Actions[name]; a == nil || a.Call.Path != path {
			t.Errorf("%s: %+v", name, a)
		}
	}
	if len(l.Actions) != 5 || l.Actions["check.person.deactivate"] != nil {
		t.Errorf("actions: %d", len(l.Actions))
	}
	if a := l.Actions["check.sheetVersion.newVersion"]; a.Kind != "create" || a.Undo.Never == "" || a.Input["record"] == nil {
		t.Errorf("a copy: %+v", a)
	}
	status := l.Resources["inspection"].Fields["status"]
	if status == nil || len(status.Options) != 7 || l.Resources["person"].Title != "Orang" || l.Resources["person"].Fields["status"].Options[0].Title != "Aktif" {
		t.Errorf("the names of the definition: %+v", status)
	}
	for name, a := range l.Actions {
		if a.Example == nil {
			continue
		}
		r, err := l.Request(name, a.Example)
		if err != nil {
			t.Errorf("%s: its example: %v", name, err)
		} else if name == "check.inspection.cancel" && (r.Path != "/tmf-api/siteInspection/v1/inspection/ins-1/cancel" || r.Body != `{"cancelReason":"Ditutup"}`) {
			t.Errorf("cancel: %+v", r)
		}
	}
}
