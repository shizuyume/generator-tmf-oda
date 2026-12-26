package cli

import (
	"bytes"
	"cmp"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

const repoRoot = "../../../.."

// documents holds the specs of TM Forum. They are not in git; TMFGEN_DOCUMENTS says where they are.
var documents = cmp.Or(os.Getenv("TMFGEN_DOCUMENTS"), filepath.Join(repoRoot, "documents"))

var spec736 = filepath.Join(documents, "tmf736", "5.0.0")

func run(t *testing.T, args ...string) (int, string, string) {
	t.Helper()
	var out, errb bytes.Buffer
	code := Main(args, &out, &errb)
	return code, out.String(), errb.String()
}

func needBridge(t *testing.T) {
	t.Helper()
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not on PATH")
	}
	if _, err := os.Stat(filepath.Join(repoRoot, "generators")); err != nil {
		t.Fatalf("repoRoot does not point at the workspace: %v", err)
	}
	if _, err := os.Stat(documents); err != nil {
		t.Skip("documents/ not in workspace")
	}
	if _, err := os.Stat(spec736); err != nil {
		t.Fatalf("TMF736 spec: %v", err)
	}
}

func TestVersionAndProfiles(t *testing.T) {
	code, out, _ := run(t, "version")
	if code != 0 || strings.TrimSpace(out) == "" {
		t.Fatalf("version: code=%d out=%q", code, out)
	}
	code, out, _ = run(t, "profiles")
	if code != 0 || !strings.Contains(out, "tmf-openapi") || !strings.Contains(out, "enterprise") {
		t.Fatalf("profiles: code=%d out=%q", code, out)
	}
}

func TestBadArgs(t *testing.T) {
	if code, _, _ := run(t, "--profile", "nope", "profiles"); code != ExitBadArgs {
		t.Fatalf("unknown profile: code=%d", code)
	}
	if code, _, _ := run(t, "--config", filepath.Join(t.TempDir(), "missing.yaml"), "profiles"); code != ExitBadArgs {
		t.Fatalf("missing explicit config: code=%d", code)
	}
	if code, _, _ := run(t, "--tmfgen-root", filepath.Join(repoRoot, "generators"), "plan", filepath.Join(t.TempDir(), "nope.yaml")); code != ExitBadArgs {
		t.Fatalf("missing spec path: code=%d", code)
	}
}

func TestPlanTMF736(t *testing.T) {
	needBridge(t)
	out := filepath.Join(t.TempDir(), "b.json")
	code, stdout, stderr := run(t, "--tmfgen-root", filepath.Join(repoRoot, "generators"), "plan", spec736, "-o", out)
	if code != 0 {
		t.Fatalf("code=%d stderr=%s", code, stderr)
	}
	for _, want := range []string{"TMF736", "party_rev_sharing_algorithm", "[list create retrieve update delete]", "1 resources, 8 entities, 7 tables"} {
		if !strings.Contains(stdout, want) {
			t.Errorf("plan output lacks %q:\n%s", want, stdout)
		}
	}
	if st, err := os.Stat(out); err != nil || st.Size() == 0 {
		t.Fatal("-o file not written")
	}
}

func TestEmitTMF736(t *testing.T) {
	needBridge(t)
	root := t.TempDir()
	base := []string{"--tmfgen-root", filepath.Join(repoRoot, "generators"), "emit", spec736, "-r", root}
	code, stdout, stderr := run(t, append(base, "--dry-run")...)
	if code != 0 || !strings.Contains(stdout, "internal/tmf736/partyrevsharingalgorithm/hooks.go") {
		t.Fatalf("dry-run code=%d stderr=%s", code, stderr)
	}
	if entries, _ := os.ReadDir(root); len(entries) != 0 {
		t.Fatal("dry run wrote files")
	}
	code, stdout, stderr = run(t, base...)
	if code != 0 || !strings.Contains(stdout, "conflicts 0") {
		t.Fatalf("emit code=%d out=%s err=%s", code, stdout, stderr)
	}
	svc := filepath.Join(root, "revenue-sharing-algorithm-service")
	for _, f := range []string{"go.mod", "go.sum", "cmd/revenue-sharing-algorithm-service/main.go",
		"ctk/tmf736/config.json", "ctk/tmf736/ctk/index.js", ".tmfoda-manifest.json"} {
		if _, err := os.Stat(filepath.Join(svc, f)); err != nil {
			t.Errorf("missing %s", f)
		}
	}
	// A second emit changes nothing.
	code, stdout, _ = run(t, base...)
	if code != 0 || !strings.Contains(stdout, "written 0") {
		t.Fatalf("second emit: %s", stdout)
	}
	// A hand edit of a generated file is a conflict (exit 7), not an overwrite.
	p := filepath.Join(svc, "internal/tmf736/partyrevsharingalgorithm/service.go")
	if err := os.WriteFile(p, []byte("package x\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if code, _, _ = run(t, base...); code != ExitConflict {
		t.Fatalf("hand edit: code=%d", code)
	}
}
