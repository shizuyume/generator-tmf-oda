// Package cli wires the tmfoda commands.
package cli

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime/debug"
	"strconv"
	"strings"

	"github.com/spf13/cobra"

	"tmfoda/internal/bridge"
	"tmfoda/internal/config"
	"tmfoda/internal/domain"
	"tmfoda/internal/emit"
	"tmfoda/internal/flow" // and with it the built-in component orchestrator
	"tmfoda/internal/ir"
	"tmfoda/internal/plan"
	"tmfoda/internal/profile"
	"tmfoda/templates"
)

// Exit codes. 2, 3 and 9 match tmfgen's CLI so scripts can treat both alike; ExitBreaking (8) is in
// capabilities.go.
const (
	ExitOK        = 0
	ExitFailure   = 1
	ExitBadArgs   = 2
	ExitSpecLoad  = 3
	ExitConflict  = 7
	ExitPlanError = 9
)

// exitError carries an exit code through cobra.
type exitError struct {
	code int
	err  error
}

func (e *exitError) Error() string { return e.err.Error() }
func (e *exitError) Unwrap() error { return e.err }

// ExitCode is what the process exits with. An error of another package that has this method decides
// it in the same way, so a command can live next to what it does.
func (e *exitError) ExitCode() int { return e.code }

func fail(code int, format string, a ...any) error {
	return &exitError{code: code, err: fmt.Errorf(format, a...)}
}

// Version is the generator version; release builds set it with -ldflags.
var Version = "0.1.0-dev"

func version() string {
	if Version != "0.1.0-dev" {
		return Version
	}
	if bi, ok := debug.ReadBuildInfo(); ok && bi.Main.Version != "" && bi.Main.Version != "(devel)" {
		return bi.Main.Version
	}
	return Version
}

type globals struct {
	configPath string
	tmfgenRoot string
	node       string
	profile    string
}

// Main runs the CLI and returns the process exit code.
func Main(args []string, stdout, stderr io.Writer) int {
	root := newRoot(stdout, stderr)
	root.SetArgs(args)
	err := root.Execute()
	if err == nil {
		return ExitOK
	}
	fmt.Fprintln(stderr, "error:", err)
	var coded interface{ ExitCode() int }
	if errors.As(err, &coded) {
		return coded.ExitCode()
	}
	return ExitFailure
}

func newRoot(stdout, stderr io.Writer) *cobra.Command {
	g := &globals{}
	root := &cobra.Command{
		Use:           "tmfoda",
		Short:         "Generate Go (Gin + GORM + PostgreSQL) backends from TM Forum Open API specs",
		SilenceUsage:  true,
		SilenceErrors: true,
	}
	root.SetOut(stdout)
	root.SetErr(stderr)
	root.PersistentFlags().StringVar(&g.configPath, "config", "", "config file (default ./"+config.FileName+" if present)")
	root.PersistentFlags().StringVar(&g.tmfgenRoot, "tmfgen-root", "", "tmfgen generators/ directory (overrides config)")
	root.PersistentFlags().StringVar(&g.node, "node", "", "node executable for the bridge (overrides config)")
	root.PersistentFlags().StringVar(&g.profile, "profile", "", "architecture profile (overrides config)")

	root.AddCommand(
		&cobra.Command{
			Use:   "version",
			Short: "Print the generator version",
			Args:  cobra.NoArgs,
			Run:   func(cmd *cobra.Command, _ []string) { fmt.Fprintln(cmd.OutOrStdout(), version()) },
		},
		profilesCmd(g),
		planCmd(g),
		emitCmd(g),
		solutionCmd(g),
		capabilitiesCmd(g),
		flow.Command(),
	)
	return root
}

func (g *globals) load() (config.Config, profile.Profile, error) {
	path, explicit := g.configPath, g.configPath != ""
	if !explicit {
		path = config.FileName
	}
	cfg, err := config.Load(path, explicit)
	if err != nil {
		return cfg, profile.Profile{}, fail(ExitBadArgs, "%v", err)
	}
	if g.tmfgenRoot != "" {
		cfg.TmfgenRoot = absOr(g.tmfgenRoot)
	} else {
		cfg.TmfgenRoot = cfg.Path(cfg.TmfgenRoot)
	}
	if g.node != "" {
		cfg.Node = g.node
	}
	if g.profile != "" {
		cfg.Profile = g.profile
	}
	reg, err := profile.Load(cfg.Path(cfg.ProfileDir))
	if err != nil {
		return cfg, profile.Profile{}, fail(ExitBadArgs, "%v", err)
	}
	p, err := reg.Get(cfg.Profile)
	if err != nil {
		return cfg, profile.Profile{}, fail(ExitBadArgs, "%v", err)
	}
	return cfg, p, nil
}

func absOr(p string) string {
	if a, err := filepath.Abs(p); err == nil {
		return a
	}
	return p
}

func profilesCmd(g *globals) *cobra.Command {
	return &cobra.Command{
		Use:   "profiles",
		Short: "List the available architecture profiles",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			cfg, _, err := g.load()
			if err != nil {
				return err
			}
			reg, err := profile.Load(cfg.Path(cfg.ProfileDir))
			if err != nil {
				return err
			}
			w := cmd.OutOrStdout()
			for _, n := range reg.Names() {
				p := reg[n]
				var on []string
				for _, c := range profile.Capabilities {
					if p.Has(c) {
						on = append(on, c)
					}
				}
				fmt.Fprintf(w, "%-12s %-8s %s\n%-12s          capabilities: %s\n", p.Name, p.Layout, p.Description, "", strings.Join(on, ", "))
			}
			return nil
		},
	}
}

type specFlags struct {
	md       string
	tmf      string
	basePath string
	normal   string
	// resources are the ones a solution has chosen; empty = all
	resources []string
}

func (s *specFlags) register(cmd *cobra.Command) {
	cmd.Flags().StringVarP(&s.md, "md", "m", "", "enrichment markdown (default: <component>/userguide/*.md)")
	cmd.Flags().StringVar(&s.tmf, "tmf", "", "override the TMF number")
	cmd.Flags().StringVarP(&s.basePath, "base-path", "b", "", "override the API base path")
	cmd.Flags().StringVar(&s.normal, "normal", "", "full: tables in third normal form (overrides config)")
}

// runBridge resolves the target (spec file or component folder) and runs the bridge.
func runBridge(ctx context.Context, cfg config.Config, target string, sf specFlags) ([]byte, *ir.Document, error) {
	spec, md, err := bridge.ComponentInputs(target)
	if err != nil {
		return nil, nil, fail(ExitBadArgs, "%v", err)
	}
	if sf.md != "" {
		md = sf.md
	}
	var overrides any
	if len(cfg.Overrides) > 0 {
		overrides = cfg.Overrides
	}
	raw, doc, err := bridge.Run(ctx, bridge.Options{
		Node: cfg.Node, TmfgenRoot: cfg.TmfgenRoot, Spec: spec, Markdown: md, Overrides: overrides,
		RefStrategy: cfg.RefStrategy, SoftDelete: cfg.SoftDelete, NestedRoutes: cfg.NestedRoutes,
		Normal: cmp.Or(sf.normal, cfg.Normal), TMF: sf.tmf, BasePath: sf.basePath, Resources: sf.resources,
	})
	var be *bridge.Error
	switch {
	case errors.As(err, &be) && be.Code == bridge.ExitSpecLoad:
		return nil, nil, fail(ExitSpecLoad, "%v", err)
	case errors.As(err, &be) && be.Code == bridge.ExitPlanError:
		return nil, nil, fail(ExitPlanError, "%v", err)
	case err != nil:
		return nil, nil, fail(ExitFailure, "%v", err)
	}
	return raw, doc, nil
}

func planCmd(g *globals) *cobra.Command {
	var sf specFlags
	var out string
	cmd := &cobra.Command{
		Use:   "plan <spec-or-component-dir>",
		Short: "Run the tmfgen bridge and summarise the resources, tables, operations and events",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, _, err := g.load()
			if err != nil {
				return err
			}
			raw, doc, err := runBridge(cmd.Context(), cfg, args[0], sf)
			if err != nil {
				return err
			}
			if out != "" {
				if err := os.WriteFile(out, raw, 0o644); err != nil {
					return err
				}
			}
			summarize(cmd.OutOrStdout(), doc)
			return nil
		},
	}
	sf.register(cmd)
	cmd.Flags().StringVarP(&out, "out", "o", "", "also write the bridge JSON to this file")
	return cmd
}

func summarize(w io.Writer, doc *ir.Document) {
	m := doc.IR.Meta
	fmt.Fprintf(w, "TMF%s %s v%s (%s)\n", m.TMFNumber, m.SpecTitle, m.SpecVersion, m.Dialect)
	fmt.Fprintf(w, "  base path  /%s   (%s)\n", m.BasePath, m.BasePathSource)
	fmt.Fprintf(w, "  package    %s\n", plan.ComponentPackage(m))
	for _, p := range doc.Plans {
		r, _ := doc.Resource(p.Resource)
		var ops []string
		for _, k := range ir.OperationKeys {
			if r.Operations[k] != nil {
				ops = append(ops, k)
			}
		}
		fmt.Fprintf(w, "\n  %s  /%s  [%s]\n", r.Name, r.PathSegment, strings.Join(ops, " "))
		for _, e := range p.Entities {
			n := doc.Names[e.Key]
			fmt.Fprintf(w, "    %-6s %-45s %s\n", e.Kind, n.TableName, e.Key)
		}
		var evs []string
		for _, ev := range r.NotificationEvents {
			evs = append(evs, ev.EventKind)
		}
		if len(evs) > 0 {
			fmt.Fprintf(w, "    events %s\n", strings.Join(evs, ", "))
		}
	}
	fmt.Fprintf(w, "\n  %d resources, %d entities, %d tables\n", len(doc.Plans), len(doc.Names), len(doc.Tables()))
	notNormal(w, "  ", doc)
	for _, warn := range doc.Warnings {
		fmt.Fprintf(w, "  warning: %s\n", warn)
	}
}

// notNormal lists what is not in tables of its own although the others are in third normal form, and why.
func notNormal(w io.Writer, indent string, doc *ir.Document) {
	for _, x := range doc.Exceptions {
		fmt.Fprintf(w, "%sJSON: %s.%s (%s): %s\n", indent, x.Table, x.Column, x.Path, x.Reason)
	}
	for _, x := range doc.References {
		fmt.Fprintf(w, "%sreference only: %s, a %s inside of itself; refused there: %s\n", indent, x.Path, x.To, strings.Join(x.Refused, ", "))
	}
}

func emitCmd(g *globals) *cobra.Command {
	var sf specFlags
	var name, targetRoot, module, domainFile string
	var port int
	var dryRun, force bool
	cmd := &cobra.Command{
		Use:   "emit <spec-or-component-dir> | emit --domain <file.yaml>",
		Short: "Generate (or update) a service from a TMF spec or an enterprise domain definition",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, prof, err := g.load()
			if err != nil {
				return err
			}
			var doc *ir.Document
			switch {
			case domainFile != "" && len(args) == 0:
				if doc, err = domain.Load(domainFile); err != nil {
					return fail(ExitBadArgs, "%v", err)
				}
			case domainFile == "" && len(args) == 1:
				if _, doc, err = runBridge(cmd.Context(), cfg, args[0], sf); err != nil {
					return err
				}
			default:
				return fail(ExitBadArgs, "give either a TMF spec (or component folder) or --domain <file>")
			}
			if isDomain := doc.IR.Meta.Dialect == ir.DialectDomain; isDomain == prof.Has("tmfBasePath") {
				return fail(ExitBadArgs, "profile %s does not fit this input: TMF specs need a profile with tmfBasePath (tmf-openapi, oda), domain files one without it (enterprise)", prof.Name)
			}
			if name == "" {
				name = doc.IR.Meta.ServiceNameSuggestion
			}
			if targetRoot == "" {
				targetRoot = cfg.Path(cfg.TargetRoot)
			}
			if module == "" {
				module = strings.TrimSuffix(cfg.ModulePrefix, "/") + "/" + name
			}
			if port == 0 {
				port = defaultPort(doc.IR.Meta.TMFNumber, cfg.PortRange)
			}
			unique, err := cfg.Unique(plan.ComponentPackage(doc.IR.Meta))
			if err != nil {
				return fail(ExitBadArgs, "layouts: %v", err)
			}
			res, err := emit.Run(emit.Options{
				Unique:     unique,
				ServiceDir: filepath.Join(targetRoot, name), Service: name, Module: module, Port: port,
				AuthMode: cfg.Auth.Mode, Broker: cfg.Messaging.Provider, Profile: prof, Templates: templates.FS(),
				DryRun: dryRun, Force: force, Version: version(),
			}, doc)
			if err != nil {
				return fail(ExitPlanError, "%v", err)
			}
			if doc.Full() {
				fmt.Fprintf(cmd.OutOrStdout(), "%d tables in third normal form\n", len(doc.Tables()))
				notNormal(cmd.OutOrStdout(), "", doc)
			}
			return report(cmd.OutOrStdout(), filepath.Join(targetRoot, name), res, dryRun)
		},
	}
	sf.register(cmd)
	cmd.Flags().StringVarP(&name, "name", "n", "", "service name (default: the IR's suggestion)")
	cmd.Flags().StringVarP(&targetRoot, "target-root", "r", "", "directory for services (overrides config targetRoot)")
	cmd.Flags().StringVar(&module, "module", "", "Go module path (default: <modulePrefix>/<name>)")
	cmd.Flags().StringVar(&domainFile, "domain", "", "enterprise domain definition (YAML) instead of a TMF spec")
	cmd.Flags().IntVarP(&port, "port", "p", 0, "HTTP port (default: 3<tmf number> when it fits, else the first of portRange)")
	cmd.Flags().BoolVar(&dryRun, "dry-run", false, "render and report, write nothing")
	cmd.Flags().BoolVar(&force, "force", false, "overwrite generated files that were edited by hand")
	return cmd
}

// defaultPort follows tmfgen's identity port 3<tmf> (TMF736 → 3736).
func defaultPort(tmf string, portRange []int) int {
	if n, err := strconv.Atoi("3" + tmf); err == nil && n <= 65535 && len(tmf) == 3 {
		return n
	}
	if len(portRange) > 0 {
		return portRange[0]
	}
	return 8080
}

func report(w io.Writer, dir string, res *emit.Result, dryRun bool) error {
	verb := "written"
	if dryRun {
		fmt.Fprintf(w, "dry run: %s\n", dir)
		for _, it := range res.Items {
			fmt.Fprintf(w, "  %-9s %-9s %s\n", it.Scope, it.Owner, it.Path)
		}
		verb = "would write"
	} else {
		fmt.Fprintf(w, "service %s\n", dir)
	}
	fmt.Fprintf(w, "%s %d, unchanged %d, kept %d, removed %d, conflicts %d\n",
		verb, len(res.Written), len(res.Unchanged), len(res.Kept), len(res.Removed), len(res.Conflicts))
	if res.Migration != "" {
		fmt.Fprintf(w, "schema changed: new migration %s (review it)\n", res.Migration)
	}
	for _, warn := range res.Warnings {
		fmt.Fprintf(w, "warning: %s\n", warn)
	}
	if len(res.Conflicts) > 0 {
		return fail(ExitConflict, "hand-edited generated files left untouched (rerun with --force to overwrite): %s",
			strings.Join(res.Conflicts, ", "))
	}
	if !dryRun {
		fmt.Fprintf(w, "next: cd %s && go mod download && make verify\n", dir)
	}
	return nil
}
