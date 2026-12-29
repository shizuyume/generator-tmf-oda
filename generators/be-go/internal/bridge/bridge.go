// Package bridge runs tmfgen's ingest + IR + entity planning through Node and
// returns the parsed document. Node is needed at generate time only (decision D-A);
// generated services never depend on it.
package bridge

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"tmfoda/internal/ir"
)

//go:embed export-plan.mjs
var script []byte

// Options are the bridge inputs.
type Options struct {
	Node         string // node executable
	TmfgenRoot   string // tmfgen's generators/ directory
	Spec         string // OAS file
	Markdown     string // optional enrichment markdown
	Overrides    any    // marshalled to JSON for the bridge; nil = none
	RefStrategy  string
	SoftDelete   string
	NestedRoutes bool
	Normal       string   // "full": tables in third normal form; "" = as before
	Resources    []string // only these, as in their paths; empty = all. Needs Normal
	TMF          string   // optional --tmf override
	BasePath     string   // optional --base-path override
}

// Exit codes the bridge script uses (same meaning as tmfgen's CLI).
const (
	ExitBadArgs   = 2
	ExitSpecLoad  = 3
	ExitPlanError = 9
)

// Error is a bridge failure with its exit code and stderr.
type Error struct {
	Code   int
	Stderr string
}

func (e *Error) Error() string {
	return fmt.Sprintf("bridge exited %d: %s", e.Code, strings.TrimSpace(e.Stderr))
}

// Run executes the embedded bridge script and returns the raw JSON and the parsed,
// validated document.
func Run(ctx context.Context, o Options) ([]byte, *ir.Document, error) {
	if o.Spec == "" {
		return nil, nil, errors.New("bridge: spec is required")
	}
	root, err := filepath.Abs(o.TmfgenRoot)
	if err != nil {
		return nil, nil, err
	}
	if _, err := os.Stat(filepath.Join(root, "shared", "ir", "buildIR.mjs")); err != nil {
		return nil, nil, fmt.Errorf("bridge: %s does not look like tmfgen's generators/ directory (shared/ir/buildIR.mjs missing); set tmfgenRoot", root)
	}

	tmp, err := os.MkdirTemp("", "tmfoda-bridge-")
	if err != nil {
		return nil, nil, err
	}
	defer os.RemoveAll(tmp)
	scriptPath := filepath.Join(tmp, "export-plan.mjs")
	if err := os.WriteFile(scriptPath, script, 0o600); err != nil {
		return nil, nil, err
	}

	args := []string{scriptPath, "--spec", o.Spec,
		"--ref-strategy", or(o.RefStrategy, "table"), "--soft-delete", or(o.SoftDelete, "roots")}
	if o.Markdown != "" {
		args = append(args, "--md", o.Markdown)
	}
	if o.NestedRoutes {
		args = append(args, "--nested-routes")
	}
	if o.Normal != "" {
		args = append(args, "--normal", o.Normal)
	}
	if len(o.Resources) > 0 {
		args = append(args, "--resources", strings.Join(o.Resources, ","))
	}
	if o.TMF != "" {
		args = append(args, "--tmf", o.TMF)
	}
	if o.BasePath != "" {
		args = append(args, "--base-path", o.BasePath)
	}
	if o.Overrides != nil {
		data, err := json.Marshal(o.Overrides)
		if err != nil {
			return nil, nil, err
		}
		ov := filepath.Join(tmp, "overrides.json")
		if err := os.WriteFile(ov, data, 0o600); err != nil {
			return nil, nil, err
		}
		args = append(args, "--overrides", ov)
	}

	cmd := exec.CommandContext(ctx, or(o.Node, "node"), args...)
	cmd.Env = append(os.Environ(), "TMFGEN_ROOT="+root)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			return nil, nil, &Error{Code: exit.ExitCode(), Stderr: stderr.String()}
		}
		return nil, nil, fmt.Errorf("bridge: cannot run %s: %w", or(o.Node, "node"), err)
	}
	raw := stdout.Bytes()
	doc, err := ir.Parse(raw)
	if err != nil {
		return raw, nil, err
	}
	return raw, doc, nil
}

func or(v, def string) string {
	if v == "" {
		return def
	}
	return v
}

// ComponentInputs resolves a spec file and optional markdown from either a spec
// path or a component folder, the same way tmfgen does (src/cli.mjs:38-54): the
// folder's openapi/ subfolder if present, the first *.yaml|yml|json whose name does
// not contain "postman", and the first userguide/*.md.
func ComponentInputs(target string) (spec, md string, err error) {
	info, err := os.Stat(target)
	if err != nil {
		return "", "", err
	}
	if !info.IsDir() {
		return target, "", nil
	}
	dir := target
	if st, err := os.Stat(filepath.Join(target, "openapi")); err == nil && st.IsDir() {
		dir = filepath.Join(target, "openapi")
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", "", err
	}
	for _, e := range entries {
		n := strings.ToLower(e.Name())
		if e.IsDir() || strings.Contains(n, "postman") {
			continue
		}
		if strings.HasSuffix(n, ".yaml") || strings.HasSuffix(n, ".yml") || strings.HasSuffix(n, ".json") {
			spec = filepath.Join(dir, e.Name())
			break
		}
	}
	if spec == "" {
		return "", "", fmt.Errorf("no spec (*.yaml|*.yml|*.json) in %s", dir)
	}
	if mds, _ := filepath.Glob(filepath.Join(target, "userguide", "*.md")); len(mds) > 0 {
		md = mds[0]
	}
	return spec, md, nil
}
