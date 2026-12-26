package capability

import (
	"flag"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var update = flag.Bool("update", false, "write the copy the generated services get")

// The services have this package too: templates/files/platform/capability. Only where package when
// is differs. After a change here: go test ./internal/capability -update
func TestServicesHaveTheSameRules(t *testing.T) {
	const copied = "../../templates/files/platform/capability"
	ours, theirs := map[string]string{}, map[string]string{}
	collect(t, ".", "", ours)
	delete(ours, "copy_test.go")
	for name, text := range ours {
		ours[name] = strings.ReplaceAll(text, `"tmfoda/internal/when"`, `"example.com/svc/internal/platform/when"`)
	}
	if *update {
		if err := os.RemoveAll(copied); err != nil {
			t.Fatal(err)
		}
		for name, text := range ours {
			file := filepath.Join(copied, name+".static")
			if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}
	collect(t, copied, ".static", theirs)
	for name, text := range ours {
		if theirs[name] != text {
			t.Errorf("%s differs from its copy: go test ./internal/capability -update", name)
		}
	}
	for name := range theirs {
		if _, ok := ours[name]; !ok {
			t.Errorf("%s has no original here", name)
		}
	}
}

// collect reads the files under dir by name, without the suffix.
func collect(t *testing.T, dir, suffix string, into map[string]string) {
	t.Helper()
	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		name, _ := filepath.Rel(dir, p)
		into[strings.TrimSuffix(filepath.ToSlash(name), suffix)] = strings.ReplaceAll(string(data), "\r\n", "\n")
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
