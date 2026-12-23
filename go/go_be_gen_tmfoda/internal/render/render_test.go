package render

import (
	"strings"
	"testing"
	"testing/fstest"
)

func TestRenderFormatsGo(t *testing.T) {
	fsys := fstest.MapFS{
		"x.go.tmpl": {Data: []byte(`package {{pkg .Name}}
{{comment .Doc}}
const   Name = {{quote .Name}}
`)},
	}
	out, err := New(fsys).Render("x.go.tmpl", map[string]string{"Name": `Party"Rev`, "Doc": "line one\nline */ two"})
	if err != nil {
		t.Fatal(err)
	}
	want := Header + "package partyrev\n\n// line one\n// line */ two\nconst Name = \"Party\\\"Rev\"\n"
	if string(out) != want {
		t.Fatalf("got:\n%s\nwant:\n%s", out, want)
	}
}

func TestRenderReportsBadGo(t *testing.T) {
	fsys := fstest.MapFS{"bad.go.tmpl": {Data: []byte("package x\nfunc {")}}
	_, err := New(fsys).Render("bad.go.tmpl", nil)
	if err == nil || !strings.Contains(err.Error(), "does not parse") || !strings.Contains(err.Error(), "   3  package x") {
		t.Fatalf("err = %v", err)
	}
}

func TestRenderMissingKeyIsError(t *testing.T) {
	fsys := fstest.MapFS{"a.txt.tmpl": {Data: []byte("{{.Missing}}")}}
	if _, err := New(fsys).Render("a.txt.tmpl", map[string]string{}); err == nil {
		t.Fatal("missing key must fail")
	}
}

func TestRenderNonGoUnformatted(t *testing.T) {
	fsys := fstest.MapFS{"a.sql.tmpl": {Data: []byte("CREATE TABLE {{.}} ();\n")}}
	out, err := New(fsys).Render("a.sql.tmpl", "t")
	if err != nil || string(out) != "CREATE TABLE t ();\n" {
		t.Fatalf("out=%q err=%v", out, err)
	}
	if !New(fsys).Has("a.sql.tmpl") || New(fsys).Has("nope") {
		t.Fatal("Has")
	}
}

func TestPruneImports(t *testing.T) {
	src := []byte(`package x

import (
	"fmt"
	"strings"
	_ "embed"
	jwt "github.com/golang-jwt/jwt/v5"
	"github.com/golang-jwt/jwt/v5/request"
	"gorm.io/gorm"
	mig "github.com/golang-migrate/migrate/v4"
)

var _ = fmt.Sprint(gorm.ErrRecordNotFound, mig.ErrNoChange)
`)
	out, err := PruneImports(src)
	if err != nil {
		t.Fatal(err)
	}
	for _, gone := range []string{`"strings"`, `jwt/v5"`, `request"`} {
		if strings.Contains(string(out), gone) {
			t.Errorf("unused import %s kept:\n%s", gone, out)
		}
	}
	for _, kept := range []string{`"fmt"`, `_ "embed"`, `"gorm.io/gorm"`, `mig "github.com/golang-migrate/migrate/v4"`} {
		if !strings.Contains(string(out), kept) {
			t.Errorf("used import %s removed:\n%s", kept, out)
		}
	}
}
