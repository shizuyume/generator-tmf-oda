package bridge

import (
	"cmp"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"testing"

	"tmfoda/internal/ir"
)

const repoRoot = "../../../.."

// documents holds the specs of TM Forum. They are not in git; TMFGEN_DOCUMENTS says where they are.
var documents = cmp.Or(os.Getenv("TMFGEN_DOCUMENTS"), filepath.Join(repoRoot, "documents"))

func TestComponentInputs(t *testing.T) {
	dir := t.TempDir()
	must(t, os.MkdirAll(filepath.Join(dir, "openapi"), 0o755))
	must(t, os.MkdirAll(filepath.Join(dir, "userguide"), 0o755))
	must(t, os.WriteFile(filepath.Join(dir, "openapi", "a.postman_collection.json"), nil, 0o644))
	must(t, os.WriteFile(filepath.Join(dir, "openapi", "b.oas.yaml"), nil, 0o644))
	must(t, os.WriteFile(filepath.Join(dir, "userguide", "guide.md"), nil, 0o644))

	spec, md, err := ComponentInputs(dir)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(spec) != "b.oas.yaml" || filepath.Base(md) != "guide.md" {
		t.Fatalf("spec=%s md=%s", spec, md)
	}
}

func TestRunRejectsWrongTmfgenRoot(t *testing.T) {
	_, _, err := Run(context.Background(), Options{Spec: "x.yaml", TmfgenRoot: t.TempDir()})
	if err == nil {
		t.Fatal("want error")
	}
}

// TestRunTMF736 runs the real bridge. It needs node and the workspace's tmfgen and
// documents/ folders, so it skips when documents/ is
// absent (it is not in git). With documents/ present a missing spec is a failure: a
// wrong path must not turn into a silent skip.
func TestRunTMF736(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not on PATH")
	}
	spec := filepath.Join(documents, "tmf736", "5.0.0", "openapi",
		"TMF736-Revenue_Sharing_Algorithm_Management-v5.0.0.oas.yaml")
	if _, err := os.Stat(filepath.Join(repoRoot, "generators")); err != nil {
		t.Fatalf("repoRoot does not point at the workspace: %v", err)
	}
	if _, err := os.Stat(documents); err != nil {
		t.Skip("documents/ not in workspace")
	}
	if _, err := os.Stat(spec); err != nil {
		t.Fatalf("TMF736 spec: %v", err)
	}
	_, doc, err := Run(context.Background(), Options{Spec: spec, TmfgenRoot: filepath.Join(repoRoot, "generators")})
	if err != nil {
		t.Fatal(err)
	}
	if doc.IR.Meta.TMFNumber != "736" || len(doc.Plans) != 1 {
		t.Fatalf("meta=%+v plans=%d", doc.IR.Meta, len(doc.Plans))
	}

	_, _, err = Run(context.Background(), Options{Spec: filepath.Join(t.TempDir(), "missing.yaml"), TmfgenRoot: filepath.Join(repoRoot, "generators")})
	var be *Error
	if !errors.As(err, &be) || be.Code != ExitSpecLoad {
		t.Fatalf("missing spec: err=%v", err)
	}
}

// What the tests of internal/emit are made from is what the bridge says about that spec today.
// node internal/bridge/export-plan.mjs --spec ../shared/ir/testdata/parcel.oas.yaml --tmf 999 --normal full
func TestNormalFixtureIsCurrent(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not on PATH")
	}
	generators := filepath.Join(repoRoot, "generators")
	_, got, err := Run(context.Background(), Options{Spec: filepath.Join(generators, "shared", "ir", "testdata", "parcel.oas.yaml"), TMF: "999", TmfgenRoot: generators, Normal: ir.NormalFull})
	if err != nil {
		t.Fatal(err)
	}
	want, err := ir.Load("../ir/testdata/parcel.bridge.json")
	if err != nil {
		t.Fatal(err)
	}
	got.IR.Meta.SourceSpec = want.IR.Meta.SourceSpec
	if !reflect.DeepEqual(got, want) {
		t.Error("internal/ir/testdata/parcel.bridge.json is not what the bridge prints; write it again and look at the difference")
	}
	if !got.Full() || len(got.Exceptions) == 0 || len(got.References) != 2 {
		t.Errorf("full %v, %d exceptions, %d references", got.Full(), len(got.Exceptions), len(got.References))
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
