package flow

import (
	"bytes"
	"encoding/json"
	"flag"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"tmfoda/internal/flow/rules"
)

var update = flag.Bool("update", false, "write the copies the generated services get, and the flows the tests use")

const (
	shared = "../../../shared/flow"
	copied = "../../templates/files/platform/flow/rules"
)

func readFile(t *testing.T, name string) string {
	t.Helper()
	data, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	return strings.ReplaceAll(string(data), "\r\n", "\n")
}

// same compares a file with what it is made of, and writes it with -update.
func same(t *testing.T, name, want string) {
	t.Helper()
	if *update {
		if err := os.MkdirAll(filepath.Dir(name), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, []byte(want), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, _ := os.ReadFile(name)
	if strings.ReplaceAll(string(got), "\r\n", "\n") != want {
		t.Errorf("%s is not up to date: go test ./internal/flow -update", name)
	}
}

// The rules use the schema of the contract, and are tested with its examples.
func TestRulesUseTheContract(t *testing.T) {
	if _, err := os.Stat(shared); err != nil {
		t.Skip(err) // the generator without the rest of the repo
	}
	same(t, "rules/flow.schema.json", readFile(t, shared+"/flow.schema.json"))
	flows, err := FromYAML([]byte(readFile(t, shared+"/testdata/examples.flow.yaml")))
	if err != nil {
		t.Fatal(err)
	}
	var text bytes.Buffer
	for _, f := range flows {
		if err := json.Indent(&text, f, "", " "); err != nil {
			t.Fatal(err)
		}
		text.WriteByte('\n')
	}
	same(t, "rules/testdata/flows.json", text.String())
}

// What GET /catalog says about the types of step, for the mock APIs of the portals.
func TestTypesOfStepAreShared(t *testing.T) {
	if _, err := os.Stat(shared); err != nil {
		t.Skip(err)
	}
	data, err := json.MarshalIndent(map[string]any{"id": rules.Describe("id"), "en": rules.Describe("en")}, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	same(t, shared+"/steps.json", string(data)+"\n")
}

// The services have the rules too, word for word but for where the package `when` is. Not the tests:
// they are about the rules, and those are the same.
func TestServicesHaveTheSameRules(t *testing.T) {
	files, err := filepath.Glob("rules/*")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{}
	for _, file := range files {
		name := filepath.Base(file)
		if name == "testdata" || strings.HasSuffix(name, "_test.go") {
			continue
		}
		want[name+".static"] = true
		text := strings.ReplaceAll(readFile(t, file), `"tmfoda/internal/when"`, `"example.com/svc/internal/platform/when"`)
		same(t, filepath.Join(copied, name+".static"), text)
	}
	there, _ := filepath.Glob(copied + "/*")
	for _, file := range there {
		if name := filepath.Base(file); !want[name] {
			if *update {
				_ = os.Remove(file)
				continue
			}
			t.Errorf("%s has no original in internal/flow/rules", file)
		}
	}
}
