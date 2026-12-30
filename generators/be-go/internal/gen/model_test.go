package gen

import (
	"encoding/json"
	"strings"
	"testing"

	"tmfoda/internal/ir"
)

func build(t *testing.T) *Component {
	t.Helper()
	doc, err := ir.Load("../ir/testdata/tmf736.bridge.json")
	if err != nil {
		t.Fatal(err)
	}
	c, err := Build(doc)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestBuildTMF736(t *testing.T) {
	c := build(t)
	if c.Package != "tmf736" || c.VersionMajor != 5 || len(c.Resources) != 1 {
		t.Fatalf("component = %+v", c)
	}
	// 8 entities, PolicyVariableRef merged → 7 models (= 7 tables).
	if len(c.Models) != 7 {
		t.Fatalf("%d models", len(c.Models))
	}
	r := c.Resources[0]
	root := r.Root
	if root.Table != "party_rev_sharing_algorithm" || !root.SynthHref() || root.WireID().Wire != "id" {
		t.Fatalf("root = %+v", root)
	}
	if f := root.FieldByRole(RoleRowVersion); f == nil || f.OnWire() {
		t.Fatal("root needs an off-wire row_version")
	}
	if f := root.WireField("name"); f == nil || !f.Required || f.DBType != "varchar(255)" || !f.NotNull {
		t.Fatalf("name = %+v", f)
	}
	if f := root.WireField("@type"); f == nil || f.Role != RoleType || f.Default != "'PartyRevSharingAlgorithm'" {
		t.Fatalf("@type = %+v", f)
	}
	policy := root.Children[0]
	if policy.Wire != "policy" || policy.MinItems != 1 || !policy.Model.RefLike || policy.Model.Owner.Column != "owner_id" {
		t.Fatalf("policy = %+v", policy)
	}
	if id := policy.Model.WireID(); id == nil || id.DBType != "varchar(100)" {
		t.Fatalf("child refId must be varchar(100) (tmfgen had 36): %+v", id)
	}
	if v := policy.Model.VersionField(); v == nil || !v.Immutable() {
		t.Fatal("ref version must be server-managed")
	}
	if r.EventType("Create") != "PartyRevSharingAlgorithmCreateEvent" || len(r.SortedEventKinds()) != 4 {
		t.Fatalf("events = %v", r.Events)
	}
	if len(r.Preloads) == 0 || r.Preloads[0].Path == "" {
		t.Fatal("no preloads")
	}
}

func TestSamplePayload(t *testing.T) {
	r := build(t).Resources[0]
	var v map[string]any
	if err := json.Unmarshal([]byte(r.SamplePayload()), &v); err != nil {
		t.Fatal(err)
	}
	if v["@type"] != "PartyRevSharingAlgorithm" || v["name"] == nil {
		t.Fatalf("sample = %v", v)
	}
	pol, _ := v["policy"].([]any)
	if len(pol) != 1 {
		t.Fatalf("policy has minItems 1: %v", v["policy"])
	}
}

func TestRejectsFlatten(t *testing.T) {
	doc, _ := ir.Load("../ir/testdata/tmf736.bridge.json")
	doc.Options.RefStrategy = "flatten"
	if _, err := Build(doc); err == nil || !strings.Contains(err.Error(), "flatten") {
		t.Fatalf("err = %v", err)
	}
}

// In a solution /capabilities says what a component can do: no resource of the spec may be there. A
// service on its own has no such address.
func TestCapabilitiesIsTakenInASolution(t *testing.T) {
	at := func(solution *ir.Solution) error {
		doc, err := ir.Load("../ir/testdata/tmf736.bridge.json")
		if err != nil {
			t.Fatal(err)
		}
		doc.IR.Resources[0].PathSegment = "capabilities"
		doc.Solution = solution
		_, err = Build(doc)
		return err
	}
	if err := at(nil); err != nil {
		t.Errorf("on its own: %v", err)
	}
	if err := at(&ir.Solution{Name: "test"}); err == nil || !strings.Contains(err.Error(), "PartyRevSharingAlgorithm: the address /capabilities") {
		t.Errorf("in a solution: %v", err)
	}
}

func TestIdentifier(t *testing.T) {
	long := strings.Repeat("a", 70)
	got := Identifier(long)
	if len(got) != 63 || Identifier(long) != got || Identifier("short") != "short" {
		t.Fatalf("Identifier = %q", got)
	}
}
