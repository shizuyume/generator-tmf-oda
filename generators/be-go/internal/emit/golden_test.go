package emit

import (
	"crypto/sha256"
	"encoding/hex"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/domain"
	"tmfoda/internal/ir"
	"tmfoda/internal/profile"
	"tmfoda/templates"
)

var update = flag.Bool("update", false, "rewrite the golden hash files")

// TestGolden pins the generated output: one sha256 per file, so any change to a
// template or to the model builder shows up as a reviewed golden update
// (go test ./internal/emit -run Golden -update).
func TestGolden(t *testing.T) {
	reg, _ := profile.Load("")
	cases := []struct {
		name, profile string
		load          func(t *testing.T) *ir.Document
	}{
		{"tmf736", "tmf-openapi", doc},
		{"parcel", "tmf-openapi", parcel}, // tables in third normal form
		{"procurement", "enterprise", definition("procurement")},
		{"inspection", "enterprise", definition("inspection")}, // sign-in, access, actions, forms, files
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			p, _ := reg.Get(c.profile)
			dir := t.TempDir()
			o := Options{ServiceDir: dir, Service: "svc", Module: "example.com/golden/svc", Port: 3000, AuthMode: "apikey",
				Broker: "rabbitmq", Profile: p, Templates: templates.FS(), Version: "golden"}
			if _, err := Run(o, c.load(t)); err != nil {
				t.Fatal(err)
			}
			sameAsGolden(t, c.name, dir)
		})
	}
	// all kinds of components together; TMFODA_KEEP=<dir> keeps it, to compile it
	t.Run("solution", func(t *testing.T) {
		dir := t.TempDir()
		if keep := os.Getenv("TMFODA_KEEP"); keep != "" {
			dir = filepath.Join(keep, "demo")
		}
		runDemo(t, dir, nil)
		sameAsGolden(t, "solution", dir)
	})
}

func sameAsGolden(t *testing.T, name, dir string) {
	t.Helper()
	got := hashTree(t, dir, name == "solution")
	path := filepath.Join("..", "..", "golden", name+".sha256")
	if *update {
		if err := os.WriteFile(path, []byte(got), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("%v (run with -update to create it)", err)
	}
	if got != strings.ReplaceAll(string(want), "\r\n", "\n") {
		t.Fatalf("generated output differs from %s; review the change and rerun with -update.\n%s", path, diffLines(string(want), got))
	}
}

func definition(name string) func(t *testing.T) *ir.Document {
	return func(t *testing.T) *ir.Document {
		file := "../domain/testdata/" + name + ".domain.yaml"
		d, err := domain.Load(file)
		if err != nil {
			t.Fatal(err)
		}
		d.IR.Meta.SourceSpec = file
		return d
	}
}

func hashTree(t *testing.T, root string, solution bool) string {
	var lines []string
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(root, p)
		rel = filepath.ToSlash(rel)
		if rel == ".tmfoda-manifest.json" || strings.HasPrefix(rel, "api/") {
			return nil // the manifest records the generator version; api/ holds the test spec stub
		}
		if copied, ok := strings.CutPrefix(rel, "internal/platform/"); ok && solution {
			if _, err := fs.Stat(templates.FS(), "platform/"+copied+".static"); err == nil {
				return nil // a solution has nearly all of these packages, and they are only copied
			}
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		sum := sha256.Sum256(data)
		lines = append(lines, fmt.Sprintf("%s  %s", hex.EncodeToString(sum[:]), rel))
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	slices.SortFunc(lines, func(a, b string) int { return strings.Compare(a[66:], b[66:]) })
	return strings.Join(lines, "\n") + "\n"
}

func diffLines(want, got string) string {
	w := map[string]bool{}
	for _, l := range strings.Split(want, "\n") {
		w[l] = true
	}
	var out []string
	for _, l := range strings.Split(got, "\n") {
		if l != "" && !w[l] {
			out = append(out, "changed: "+l[min(66, len(l)):])
		}
	}
	return strings.Join(out, "\n")
}
