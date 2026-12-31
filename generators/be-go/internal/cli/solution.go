package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"

	"github.com/spf13/cobra"

	"tmfoda/internal/config"
	"tmfoda/internal/domain"
	"tmfoda/internal/emit"
	"tmfoda/internal/ir"
	"tmfoda/internal/profile"
	"tmfoda/internal/write"
	"tmfoda/templates"
)

// modelVersion is the only version of the model this generator reads.
const modelVersion = "oda-solution-model/v1"

// solutionModel is solution.yaml as tmfgen hands it over: checked, with everything that was left
// out filled in, and every file as an absolute path (generators/shared/solution/model.mjs).
// Which service serves which component is not in the code, so it is not read here.
type solutionModel struct {
	APIVersion string           `json:"apiVersion"`
	Name       string           `json:"name"`
	Language   string           `json:"language"`
	TimeZone   string           `json:"timeZone"`
	Currency   string           `json:"currency"`
	Port       int              `json:"port"`
	Broker     string           `json:"broker"`
	Components []modelComponent `json:"components"`
	References []ir.Reference   `json:"references"`
	Flows      []modelFile      `json:"flows"`
	Title      string           `json:"title"`
	Identity   modelIdentity    `json:"identity"`
	Bff        json.RawMessage  `json:"bff"` // checked and put in order by generators/shared/bff
}

type modelIdentity struct {
	Login  string                `json:"login"` // the component where people sign in; empty = none
	Grants map[string]emit.Grant `json:"grants"`
	SSO    *emit.SSO             `json:"sso"`
}

type modelComponent struct {
	ID        string              `json:"id"`
	Title     string              `json:"title"`
	Kind      string              `json:"kind"`    // spec, domain, builtin
	File      string              `json:"file"`    // the spec or its folder, or the domain definition
	Builtin   string              `json:"builtin"` // which one
	Profile   string              `json:"profile"`
	Behavior  string              `json:"behavior"`  // file with what a TMF API does beyond keeping data
	Resources []string            `json:"resources"` // of a spec: those that are used
	Unique    map[string][]string `json:"unique"`
	BasePath  string              `json:"basePath"`
	Exchange  string              `json:"exchange"`
	Tables    *string             `json:"tables"` // what its tables start with; missing: <id>_
	Adopt     string              `json:"adopt"`  // folder of the service on its own whose data it goes on with
}

// modelFile is a file with the name it has in solution.yaml.
type modelFile struct {
	Path string `json:"path"`
	File string `json:"file"`
}

func solutionCmd(g *globals) *cobra.Command {
	var model, out, module string
	var dryRun, force, asJSON, acceptBreaking bool
	cmd := &cobra.Command{
		Use:   "solution --model <file.json> --out <dir>",
		Short: "Generate all components of a solution into one Go module (called by tmfgen solution generate)",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if model == "" || out == "" {
				return fail(ExitBadArgs, "--model and --out are required")
			}
			cfg, _, err := g.load()
			if err != nil {
				return err
			}
			m, err := readModel(model)
			if err != nil {
				return fail(ExitBadArgs, "%v", err)
			}
			if module == "" {
				module = strings.TrimSuffix(cfg.ModulePrefix, "/") + "/" + m.Name
			}
			// The program is the same in every topology (D5): the broker of this one is given to each
			// process by run and the deploy files, so the program itself goes without one.
			o := emit.SolutionOptions{Dir: out, Module: module, Port: m.Port, Broker: "none", Templates: templates.FS(),
				DryRun: dryRun, Force: force, Version: version(),
				Solution: ir.Solution{Name: m.Name, Language: m.Language, TimeZone: m.TimeZone, Currency: m.Currency, References: m.References},
				Title:    m.Title, Identity: emit.Identity{Login: m.Identity.Login, Grants: m.Identity.Grants, SSO: m.Identity.SSO}, Bff: m.Bff}
			for _, f := range m.Flows {
				text, err := os.ReadFile(f.File)
				if err != nil {
					return fail(ExitBadArgs, "%v", err)
				}
				o.Flows = append(o.Flows, emit.Flow{Path: f.Path, Text: text})
			}
			in, err := m.inputs(cmd.Context(), cfg)
			if err != nil {
				return err
			}
			list, madeUp, unnamed := m.described(cfg)
			emit.Describe = list
			var changed []string
			defer func(was []func(string, *write.Manifest, *write.Manifest, map[string]json.RawMessage) error) {
				emit.BeforeWriting = was
			}(emit.BeforeWriting)
			emit.BeforeWriting = append(slices.Clip(emit.BeforeWriting), unnamed, compared(acceptBreaking, &changed))
			res, err := emit.RunSolution(o, in)
			var coded *exitError
			if errors.As(err, &coded) {
				return err
			}
			if err != nil {
				return fail(ExitPlanError, "%v", err)
			}
			res.Warnings = append(append(res.Warnings, madeUp()...), changed...)
			return reportSolution(cmd.OutOrStdout(), out, res, dryRun, asJSON)
		},
	}
	cmd.Flags().StringVar(&model, "model", "", "the solution as tmfgen checked it (JSON, "+modelVersion+")")
	cmd.Flags().StringVar(&out, "out", "", "directory of the Go module")
	cmd.Flags().StringVar(&module, "module", "", "Go module path (default: <modulePrefix>/<name>)")
	cmd.Flags().BoolVar(&dryRun, "dry-run", false, "render and report, write nothing")
	cmd.Flags().BoolVar(&force, "force", false, "overwrite generated files that were edited by hand")
	cmd.Flags().BoolVar(&asJSON, "json", false, "report as JSON, with what the components can do")
	cmd.Flags().BoolVar(&acceptBreaking, "accept-breaking", false, "write what the components can do even where it breaks what they could do before (exit code 8 without it)")
	return cmd
}

func readModel(file string) (*solutionModel, error) {
	data, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	var m solutionModel
	if err := json.Unmarshal(data, &m); err != nil {
		return nil, fmt.Errorf("%s: %w", file, err)
	}
	if m.APIVersion != modelVersion {
		return nil, fmt.Errorf("%s: apiVersion %q is not supported (want %s)", file, m.APIVersion, modelVersion)
	}
	if m.Name == "" || len(m.Components) == 0 {
		return nil, fmt.Errorf("%s: a solution has a name and components", file)
	}
	if b := bytes.TrimSpace(m.Bff); len(b) > 0 && b[0] != '{' && string(b) != "null" {
		return nil, fmt.Errorf("%s: bff is what the front door carries out, combined by generators/shared/bff, and not a list of files", file)
	}
	return &m, nil
}

// inputs loads what the components are generated from. Specs are read by Node, a few at a time.
func (m *solutionModel) inputs(ctx context.Context, cfg config.Config) ([]emit.Input, error) {
	reg, err := profile.Load(cfg.Path(cfg.ProfileDir))
	if err != nil {
		return nil, fail(ExitBadArgs, "%v", err)
	}
	in, errs := make([]emit.Input, len(m.Components)), make([]error, len(m.Components))
	var wg sync.WaitGroup
	turn := make(chan struct{}, 3)
	for i, c := range m.Components {
		wg.Add(1)
		go func() {
			defer wg.Done()
			turn <- struct{}{}
			defer func() { <-turn }()
			in[i], errs[i] = c.input(ctx, cfg, reg)
		}()
	}
	wg.Wait()
	for i, err := range errs { // the first one, in the order of the solution
		if err != nil {
			return nil, fmt.Errorf("%s: %w", m.Components[i].ID, err)
		}
	}
	return in, nil
}

func (c modelComponent) input(ctx context.Context, cfg config.Config, reg profile.Registry) (emit.Input, error) {
	in := emit.Input{Title: c.Title, Unique: c.Unique, Builtin: c.Builtin, Adopt: c.Adopt,
		Place: emit.Place{Component: c.ID, Tables: c.ID + "_", Exchange: c.Exchange, BasePath: c.BasePath}}
	if c.Tables != nil {
		in.Place.Tables = *c.Tables
	}
	name := c.Profile
	if name == "" {
		name = map[string]string{"spec": "tmf-openapi"}[c.Kind]
	}
	if name == "" {
		name = "enterprise"
	}
	var err error
	if in.Profile, err = reg.Get(name); err != nil {
		return in, fail(ExitBadArgs, "%v", err)
	}
	switch c.Kind {
	case "spec":
		how := specFlags{normal: ir.NormalFull, resources: c.Resources} // every table of a solution is in third normal form
		if c.Adopt != "" {
			how, cfg.Normal = specFlags{}, "" // but for those that were there before it
		}
		_, in.Doc, err = runBridge(ctx, cfg, c.File, how)
	case "domain":
		if in.Doc, err = domain.Load(c.File); err != nil {
			err = fail(ExitBadArgs, "%v", err)
		}
	case "builtin":
	default:
		err = fail(ExitBadArgs, "components of the kind %q are not supported yet", c.Kind)
	}
	if err != nil || in.Doc == nil || c.Behavior == "" {
		return in, err
	}
	if err := domain.LoadBehavior(c.Behavior, in.Doc); err != nil {
		return in, fail(ExitBadArgs, "%v", err)
	}
	return in, nil
}

// solutionReport is what tmfgen reads.
type solutionReport struct {
	Dir          string                     `json:"dir"`
	DryRun       bool                       `json:"dryRun"`
	Components   []emit.ComponentResult     `json:"components"`
	Gone         []string                   `json:"gone"`
	Written      []string                   `json:"written"`
	Unchanged    int                        `json:"unchanged"`
	Kept         int                        `json:"kept"`
	Removed      []string                   `json:"removed"`
	Conflicts    []string                   `json:"conflicts"`
	Parked       []string                   `json:"parked"`
	Restored     []string                   `json:"restored"`
	Warnings     []string                   `json:"warnings"`
	Capabilities map[string]json.RawMessage `json:"capabilities"`
}

func reportSolution(w io.Writer, dir string, res *emit.SolutionResult, dryRun, asJSON bool) error {
	var conflict error
	if len(res.Conflicts) > 0 {
		conflict = fail(ExitConflict, "generated files that were edited by hand; nothing was written (rerun with --force to overwrite them): %s", strings.Join(res.Conflicts, ", "))
	}
	if asJSON {
		if a, err := filepath.Abs(dir); err == nil {
			dir = a
		}
		enc := json.NewEncoder(w)
		enc.SetEscapeHTML(false)
		if err := enc.Encode(solutionReport{Dir: filepath.ToSlash(dir), DryRun: dryRun, Components: res.Components, Gone: list(res.Gone), Written: list(res.Written),
			Unchanged: len(res.Unchanged), Kept: len(res.Kept), Removed: list(res.Removed), Conflicts: list(res.Conflicts), Parked: list(res.Parked),
			Restored: list(res.Restored), Warnings: list(res.Warnings), Capabilities: res.Capabilities}); err != nil {
			return err
		}
		return conflict
	}
	verb := "written"
	if dryRun || conflict != nil {
		verb = "would write"
	}
	fmt.Fprintf(w, "solution %s\n", dir)
	for _, c := range res.Components {
		note := ""
		switch {
		case c.New:
			note = "  new"
		case c.Adopted:
			note = "  its data and migrations come from the service that was there before"
		case c.Migration != "":
			note = "  changed: " + c.Migration
		}
		fmt.Fprintf(w, "  %-20s %4d tables  /%s%s\n", c.ID, c.Tables, c.BasePath, note)
		for _, step := range c.Manual {
			fmt.Fprintf(w, "    MANUAL: %s\n", step)
		}
	}
	for _, id := range res.Gone {
		fmt.Fprintf(w, "  %-20s taken out; its tables stay\n", id)
	}
	fmt.Fprintf(w, "%s %d, unchanged %d, kept %d, removed %d, parked %d, restored %d, conflicts %d\n", verb, len(res.Written), len(res.Unchanged),
		len(res.Kept), len(res.Removed), len(res.Parked), len(res.Restored), len(res.Conflicts))
	for _, warn := range res.Warnings {
		fmt.Fprintf(w, "warning: %s\n", warn)
	}
	return conflict
}

// list keeps an empty list a list in JSON.
func list(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
