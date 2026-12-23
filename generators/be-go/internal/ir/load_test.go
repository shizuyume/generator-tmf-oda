package ir

import (
	"strings"
	"testing"
)

func TestLoadTMF736(t *testing.T) {
	doc, err := Load("testdata/tmf736.bridge.json")
	if err != nil {
		t.Fatal(err)
	}
	if doc.IR.Meta.TMFNumber != "736" || doc.IR.Meta.BasePath != "tmf-api/revenueSharingAlgorithmManagement/v5" {
		t.Fatalf("meta = %+v", doc.IR.Meta)
	}
	if len(doc.Plans) != 1 || len(doc.Plans[0].Entities) != 8 {
		t.Fatalf("want 1 plan with 8 entities, got %d plans", len(doc.Plans))
	}
	root := doc.Plans[0].Root()
	if doc.Names[root.Key].TableName != "party_rev_sharing_algorithm" {
		t.Fatalf("root table = %q", doc.Names[root.Key].TableName)
	}
	// conditionVariable and actionVariable both reference PolicyVariableRef; the
	// bridge merges them into one table.
	tables := doc.Tables()
	if len(tables) != 7 {
		t.Fatalf("want 7 distinct tables (one merged), got %d: %v", len(tables), tables)
	}
	r, ok := doc.Resource("PartyRevSharingAlgorithm")
	if !ok || r.Operations["create"] == nil || len(r.NotificationEvents) != 4 {
		t.Fatalf("resource = %+v", r)
	}
}

func TestWireName(t *testing.T) {
	cases := []struct {
		c    Column
		want string
	}{
		{Column{Name: "atType", Expose: "@type"}, "@type"},
		{Column{Name: "refId", SourceProp: "id"}, "id"},
		{Column{Name: "name"}, "name"},
	}
	for _, tc := range cases {
		if got := tc.c.WireName(); got != tc.want {
			t.Errorf("WireName(%+v) = %q, want %q", tc.c, got, tc.want)
		}
	}
}

func TestValidateReportsAllProblems(t *testing.T) {
	_, err := Parse([]byte(`{"bridgeVersion":2,"ir":{"meta":{"databaseType":"sqlite"},"resources":[]},"plans":[]}`))
	if err == nil {
		t.Fatal("want error")
	}
	for _, want := range []string{"bridgeVersion 2", "tmfNumber is empty", "basePath is empty", "postgres only", "no resources"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error lacks %q:\n%v", want, err)
		}
	}
}

func TestValidateUnresolvedEntity(t *testing.T) {
	src := `{"bridgeVersion":1,
	 "ir":{"meta":{"tmfNumber":"1","basePath":"x","databaseType":"postgres"},
	       "resources":[{"name":"A","pathSegment":"a","operations":{"bogus":{}}}]},
	 "plans":[{"resource":"A","entities":[{"key":"A","kind":"root","columns":[{"name":"x"}],
	   "relations":[{"kind":"one-to-many","property":"p","targetKey":"A.p"}]}]}],
	 "names":{}}`
	_, err := Parse([]byte(src))
	if err == nil {
		t.Fatal("want error")
	}
	for _, want := range []string{`unknown operation "bogus"`, "entity A has no resolved name", "no primary key", "targets unknown entity A.p"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error lacks %q:\n%v", want, err)
		}
	}
}
