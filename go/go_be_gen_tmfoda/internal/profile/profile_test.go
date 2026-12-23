package profile

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestBuiltins(t *testing.T) {
	reg, err := Load("")
	if err != nil {
		t.Fatal(err)
	}
	if got := reg.Names(); !slices.Equal(got, []string{"enterprise", "oda", "tmf-openapi"}) {
		t.Fatalf("names = %v", got)
	}
	tmf, _ := reg.Get("tmf-openapi")
	if !tmf.Has("hub") || tmf.Has("domainLayer") || tmf.Layout != LayoutFeature {
		t.Fatalf("tmf-openapi = %+v", tmf)
	}
	ent, _ := reg.Get("enterprise")
	if ent.Has("atType") || ent.Has("hub") || ent.Layout != LayoutFeature {
		t.Fatalf("enterprise = %+v", ent)
	}
}

func allCaps(except string, extra string) string {
	var b strings.Builder
	b.WriteString("capabilities:\n")
	for _, c := range Capabilities {
		if c != except {
			b.WriteString("  " + c + ": false\n")
		}
	}
	b.WriteString(extra)
	return b.String()
}

func TestCustomProfileDir(t *testing.T) {
	dir := t.TempDir()
	src := "name: procurement\ndescription: x\nlayout: layered\n" + allCaps("", "")
	if err := os.WriteFile(filepath.Join(dir, "procurement.yaml"), []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	reg, err := Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := reg.Get("procurement"); err != nil {
		t.Fatal(err)
	}
}

func TestRejectsBadProfiles(t *testing.T) {
	cases := map[string]string{
		"missing capability": "name: a\nlayout: feature\n" + allCaps("hub", ""),
		"unknown capability": "name: a\nlayout: feature\n" + allCaps("", "  graphql: true\n"),
		"bad layout":         "name: a\nlayout: onion\n" + allCaps("", ""),
		"unknown key":        "name: a\nlayout: feature\ncolour: red\n" + allCaps("", ""),
	}
	for name, src := range cases {
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, "a.yaml"), []byte(src), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, err := Load(dir); err == nil {
			t.Errorf("%s: want error", name)
		}
	}
}

func TestGetUnknown(t *testing.T) {
	reg, _ := Load("")
	if _, err := reg.Get("nope"); err == nil || !strings.Contains(err.Error(), "tmf-openapi") {
		t.Fatalf("err = %v", err)
	}
}
