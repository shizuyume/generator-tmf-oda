package write

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func run(t *testing.T, w Writer, m *Manifest, files []File, prune []string) Result {
	t.Helper()
	res, err := w.Apply(m, files, prune)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func read(t *testing.T, root, p string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(p)))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestGeneratedAndUserFiles(t *testing.T) {
	root := t.TempDir()
	w := Writer{Root: root}
	m, _ := ReadManifest(root)
	files := []File{
		{Path: "internal/a/model.go", Content: []byte("v1")},
		{Path: "internal/a/hooks.go", Content: []byte("stub"), Owner: User},
	}
	res := run(t, w, m, files, nil)
	if !slices.Equal(res.Written, []string{"internal/a/hooks.go", "internal/a/model.go"}) {
		t.Fatalf("first run: %+v", res)
	}

	// The developer edits the hook; the generator changes the model.
	must(t, os.WriteFile(filepath.Join(root, "internal/a/hooks.go"), []byte("mine"), 0o644))
	files[0].Content = []byte("v2")
	res = run(t, w, m, files, nil)
	if !slices.Equal(res.Written, []string{"internal/a/model.go"}) || !slices.Equal(res.Kept, []string{"internal/a/hooks.go"}) {
		t.Fatalf("second run: %+v", res)
	}
	if read(t, root, "internal/a/hooks.go") != "mine" || read(t, root, "internal/a/model.go") != "v2" {
		t.Fatal("contents wrong")
	}

	// Same input again: nothing written.
	res = run(t, w, m, files, nil)
	if len(res.Written) != 0 || !slices.Equal(res.Unchanged, []string{"internal/a/model.go"}) {
		t.Fatalf("third run: %+v", res)
	}
}

func TestHandEditedGeneratedFileIsConflict(t *testing.T) {
	root := t.TempDir()
	m, _ := ReadManifest(root)
	files := []File{{Path: "x.go", Content: []byte("v1")}}
	run(t, Writer{Root: root}, m, files, nil)
	must(t, os.WriteFile(filepath.Join(root, "x.go"), []byte("edited"), 0o644))

	files[0].Content = []byte("v2")
	res := run(t, Writer{Root: root}, m, files, nil)
	if !slices.Equal(res.Conflicts, []string{"x.go"}) || read(t, root, "x.go") != "edited" {
		t.Fatalf("conflict not detected: %+v", res)
	}
	res = run(t, Writer{Root: root, Force: true}, m, files, nil)
	if !slices.Equal(res.Written, []string{"x.go"}) || read(t, root, "x.go") != "v2" {
		t.Fatalf("force: %+v", res)
	}
}

func TestUnknownExistingFileIsConflict(t *testing.T) {
	root := t.TempDir()
	must(t, os.WriteFile(filepath.Join(root, "x.go"), []byte("someone else's"), 0o644))
	m, _ := ReadManifest(root)
	res := run(t, Writer{Root: root}, m, []File{{Path: "x.go", Content: []byte("v1")}}, nil)
	if !slices.Equal(res.Conflicts, []string{"x.go"}) {
		t.Fatalf("%+v", res)
	}
}

func TestPrune(t *testing.T) {
	root := t.TempDir()
	m, _ := ReadManifest(root)
	w := Writer{Root: root}
	run(t, w, m, []File{
		{Path: "internal/tmf1/a/model.go", Content: []byte("a")},
		{Path: "internal/tmf1/b/model.go", Content: []byte("b")},
		{Path: "internal/tmf2/c/model.go", Content: []byte("c")},
	}, nil)
	res := run(t, w, m, []File{{Path: "internal/tmf1/a/model.go", Content: []byte("a")}}, []string{"internal/tmf1"})
	if !slices.Equal(res.Removed, []string{"internal/tmf1/b/model.go"}) {
		t.Fatalf("%+v", res)
	}
	if _, err := os.Stat(filepath.Join(root, "internal/tmf2/c/model.go")); err != nil {
		t.Fatal("file outside the prune prefix was removed")
	}
}

func TestDryRunWritesNothing(t *testing.T) {
	root := t.TempDir()
	m, _ := ReadManifest(root)
	w := Writer{Root: root, DryRun: true}
	res := run(t, w, m, []File{{Path: "a/b.go", Content: []byte("x")}}, nil)
	must(t, w.SaveManifest(m))
	if !slices.Equal(res.Written, []string{"a/b.go"}) {
		t.Fatalf("%+v", res)
	}
	entries, _ := os.ReadDir(root)
	if len(entries) != 0 {
		t.Fatalf("dry run wrote %v", entries)
	}
}

func TestRejectsBadPaths(t *testing.T) {
	for _, p := range []string{"", "../x", "/abs", `a\b`, "a/../b", "a//b"} {
		m, _ := ReadManifest(t.TempDir())
		if _, err := (Writer{Root: t.TempDir()}).Apply(m, []File{{Path: p}}, nil); err == nil {
			t.Errorf("path %q accepted", p)
		}
	}
	m, _ := ReadManifest(t.TempDir())
	if _, err := (Writer{Root: t.TempDir()}).Apply(m, []File{{Path: "a"}, {Path: "a"}}, nil); err == nil {
		t.Error("duplicate path accepted")
	}
}

func TestManifestRoundTrip(t *testing.T) {
	root := t.TempDir()
	m, _ := ReadManifest(root)
	m.GeneratorVersion = "test"
	m.Components["736"] = Component{TMFNumber: "736", Package: "tmf736", Resources: []string{"PartyRevSharingAlgorithm"}}
	must(t, Writer{Root: root}.SaveManifest(m))
	got, err := ReadManifest(root)
	if err != nil || got.Components["736"].Package != "tmf736" {
		t.Fatalf("got=%+v err=%v", got, err)
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// A flow keeps its number until it says something else: not when git checks it out with CRLF.
func TestNumberOfTheSameLines(t *testing.T) {
	m := &Manifest{}
	for _, x := range []struct {
		text string
		want int
	}{{"a: 1\nb: 2\n", 1}, {"a: 1\r\nb: 2\r\n", 1}, {"a: 1\nb: 3\n", 2}, {"a: 1\nb: 3\n", 2}} {
		if got := m.Number("flows/x.yaml", []byte(x.text)); got != x.want {
			t.Errorf("%q: got %d, want %d", x.text, got, x.want)
		}
	}
}
