package names

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func write(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for name, text := range files {
		if err := os.WriteFile(filepath.Join(dir, name+".yaml"), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

const (
	common = "apiVersion: names/v1\nfields:\n  name: { id: Nama, en: Name }\n  note: { id: Catatan, en: Note }\n"
	parts  = "apiVersion: names/v1\nspec: tmf900\nresources:\n  Shelf:\n    title: { id: Rak, en: Shelf }\n    called: [code]\n    fields:\n" +
		"      state: { id: Status, en: State, values: { open: { id: Buka, en: Open }, closed: { id: Tutup, en: Closed }, a: { id: A, en: A } } }\n" +
		"      code: { id: Kode, en: Code }\n      note: { id: Pesan, en: Message }\n      row.size: { id: Ukuran, en: Size }\n"
)

func TestLoad(t *testing.T) {
	n, err := Load(write(t, map[string]string{"common": common, "tmf900": parts}), "TMF900")
	if err != nil {
		t.Fatal(err)
	}
	if got := n.Places("Shelf"); !slices.Equal(got, []string{"state", "code", "note", "row.size", "name"}) {
		t.Errorf("the order is not that of the file: %v", got)
	}
	if f := n.Field("Shelf", "note"); f.Text.In("id") != "Pesan" {
		t.Errorf("the name of the API comes before the common one: %v", f)
	}
	if f := n.Field("Other", "name"); f == nil || f.Text.In("en") != "Name" {
		t.Errorf("a common name: %v", f)
	}
	if n.Field("Shelf", "size") != nil || n.Resource("Other") != nil {
		t.Error("there is a name for something nobody has named")
	}
	f := n.Field("Shelf", "state")
	if len(f.Values) != 3 || f.Values[0].Is != "open" || f.Values[2].Is != "a" || f.Values[1].Text.In("id") != "Tutup" {
		t.Errorf("values = %v", f.Values)
	}
	if n, err := Load(t.TempDir(), "tmf901"); err != nil || n.Places("Shelf") != nil {
		t.Errorf("no files are no names: %v %v", n, err)
	}
	var none *Names
	if none.Field("a", "b") != nil || none.Resource("a") != nil || none.Places("a") != nil {
		t.Error("no names at all")
	}
}

func TestRejects(t *testing.T) {
	for want, text := range map[string]string{
		"names of tmf901":  strings.Replace(parts, "tmf900", "tmf901", 1),
		"missing property": strings.Replace(parts, "{ id: Kode, en: Code }", "{ id: Kode }", 1),
		"does not match":   strings.Replace(parts, "{ id: Kode, en: Code }", "{ id: ' ', en: Code }", 1),
		"additional":       strings.Replace(parts, "called:", "known:", 1),
		"already defined":  strings.Replace(parts, "      code:", "      state:", 1),
	} {
		_, err := Load(write(t, map[string]string{"tmf900": text}), "tmf900")
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("want %q, got %v", want, err)
		}
	}
}

// The names that are there fit together: every file can be read, and a record is known by
// something that has a name.
func TestSpecs(t *testing.T) {
	const dir = "../../../../specs/names"
	files, _ := filepath.Glob(filepath.Join(dir, "tmf*.yaml"))
	if len(files) == 0 {
		t.Skip("no names here")
	}
	for _, f := range files {
		api := strings.TrimSuffix(filepath.Base(f), ".yaml")
		n, err := Load(dir, api)
		if err != nil {
			t.Error(err)
			continue
		}
		for name, r := range n.resources {
			for _, place := range r.Called {
				if n.Field(name, place) == nil {
					t.Errorf("%s: %s is called by %s, which has no name", api, name, place)
				}
			}
			for _, f := range r.Fields {
				if list, _, inside := strings.Cut(f.Place, "."); inside && n.Field(name, list) == nil {
					t.Errorf("%s: %s.%s: the list itself has no name, so nobody sees it", api, name, f.Place)
				}
			}
		}
	}
}
