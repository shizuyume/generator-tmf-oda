package naming

import (
	"slices"
	"testing"
)

func TestWords(t *testing.T) {
	cases := map[string][]string{
		"refId":                    {"ref", "id"},
		"PartyRevSharingAlgorithm": {"party", "rev", "sharing", "algorithm"},
		"HTTPServer":               {"http", "server"},
		"@schemaLocation":          {"schema", "location"},
		"party_rev-sharing":        {"party", "rev", "sharing"},
		"tmf736":                   {"tmf736"},
		"validForEndDateTime":      {"valid", "for", "end", "date", "time"},
	}
	for in, want := range cases {
		if got := Words(in); !slices.Equal(got, want) {
			t.Errorf("Words(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestExported(t *testing.T) {
	cases := map[string]string{
		"refId":       "RefID",
		"@type":       "AtType",
		"href":        "Href",
		"name":        "Name",
		"id":          "ID",
		"atType":      "AtType",
		"policyRef":   "PolicyRef",
		"3gppProfile": "X3gppProfile",
		"":            "X",
	}
	for in, want := range cases {
		if got := Exported(in); got != want {
			t.Errorf("Exported(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestUnexported(t *testing.T) {
	cases := map[string]string{
		"RefID":  "refID",
		"id":     "id",
		"type":   "type_",
		"Policy": "policy",
		"string": "string_",
	}
	for in, want := range cases {
		if got := Unexported(in); got != want {
			t.Errorf("Unexported(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestPackage(t *testing.T) {
	cases := map[string]string{
		"PartyRevSharingAlgorithm": "partyrevsharingalgorithm",
		"Event":                    "eventres",
		"Hub":                      "hubres",
		"Type":                     "typeres",
		"Error":                    "errorres",
		"5GSlice":                  "r5gslice",
	}
	for in, want := range cases {
		if got := Package(in); got != want {
			t.Errorf("Package(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestSnakeKebab(t *testing.T) {
	if got := Snake("PartyRevSharingAlgorithm"); got != "party_rev_sharing_algorithm" {
		t.Errorf("Snake = %q", got)
	}
	if got := Kebab("PartyRevSharingAlgorithm"); got != "party-rev-sharing-algorithm" {
		t.Errorf("Kebab = %q", got)
	}
}
