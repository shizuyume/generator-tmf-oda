package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"tmfoda/internal/capability"
	"tmfoda/internal/config"
	"tmfoda/internal/describe"
	"tmfoda/internal/domain"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/names"
	"tmfoda/internal/write"
)

// ExitBreaking is the exit code when what a component can do now breaks what it could do before.
const ExitBreaking = 8

// capabilitiesCmd is tmfoda capabilities: what the components of a solution can do (capabilities/v1).
func capabilitiesCmd(g *globals) *cobra.Command {
	root := &cobra.Command{Use: "capabilities", Short: "Compare, check and name what the components of a solution can do (capabilities/v1)"}
	root.AddCommand(diffCmd(), checkCmd(), namesCmd(g))
	return root
}

func diffCmd() *cobra.Command {
	var used, keyEnv string
	var asJSON bool
	cmd := &cobra.Command{
		Use:   "diff <old> <new>",
		Short: "Say what changed between two lists of a component, and what of it breaks what used them",
		Long: `Compares two lists of one component (capabilities/v1). Each is a file, or the address of a running service with
its basePath (http://127.0.0.1:4720/tmf-api/stock/v4), which is asked GET <address>/capabilities. A service tells
each caller only what they may see: the API key in the environment variable --key-env goes along as X-API-Key.

Each change is breaking (an action, event, search, field, value, refusal, input or output is gone; a type changed;
something new has to be given; a limit allows less), to look at (undo became never; a new refusal or value; from,
to, does, emits, how it is called, or a permission changed), or safe (whatever else was added; titles).

--used is what the flows in force use, as GET /catalog/used of the orchestrator answers it:
  { "actions": { "<action>": [<inputs it is given>] }, "events": { "<event>": [] },
    "queries": { "<search>": [<fields it looks by>] }, "resources": { "<component>.<resource>": [<fields read>] },
    "flows": { "<flow>": { the same, for that flow alone } } }
"flows" may be left out; when it is there, each change says the flows it hurts. With --used only the changes
that touch what is used are shown, and nothing safe.

Exit code 8 when a change that is shown breaks something.`,
		Args: cobra.ExactArgs(2),
		RunE: func(cmd *cobra.Command, args []string) error {
			was, err := readList(cmd.Context(), args[0], keyEnv)
			if err != nil {
				return err
			}
			is, err := readList(cmd.Context(), args[1], keyEnv)
			if err != nil {
				return err
			}
			changes, err := capability.Diff(was, is)
			if err != nil {
				return fail(ExitBadArgs, "%v", err)
			}
			var u *capability.Used
			if used != "" {
				data, err := os.ReadFile(used)
				if err != nil {
					return fail(ExitBadArgs, "%v", err)
				}
				if u, err = capability.ParseUsed(data); err != nil {
					return fail(ExitBadArgs, "%s: %v", used, err)
				}
			}
			shown := told(is.Component, changes, u)
			if err := printChanges(cmd.OutOrStdout(), is.Component, shown, u != nil, asJSON); err != nil {
				return err
			}
			if broken := count(shown, capability.Breaking); broken > 0 {
				return fail(ExitBreaking, "%d of the changes break what used %s", broken, is.Component)
			}
			return nil
		},
	}
	cmd.Flags().StringVar(&used, "used", "", "what the flows in force use (JSON, as GET /catalog/used answers)")
	cmd.Flags().StringVar(&keyEnv, "key-env", "API_KEY", "environment variable with the API key for a running service")
	cmd.Flags().BoolVar(&asJSON, "json", false, "print the changes as JSON")
	return cmd
}

// toldChange is a change with the flows it hurts, when they are known.
type toldChange struct {
	capability.Change
	Flows []string `json:"flows,omitempty"`
}

// told are the changes worth telling: all of them, or with what is used those that touch it, and nothing safe.
func told(component string, changes []capability.Change, u *capability.Used) []toldChange {
	out := []toldChange{}
	for _, c := range changes {
		if u == nil {
			out = append(out, toldChange{Change: c})
			continue
		}
		if touched, flows := u.Whom(component, c); touched && c.Class != capability.Safe {
			out = append(out, toldChange{Change: c, Flows: flows})
		}
	}
	return out
}

func count(changes []toldChange, class string) int {
	n := 0
	for _, c := range changes {
		if c.Class == class {
			n++
		}
	}
	return n
}

func printChanges(w io.Writer, component string, changes []toldChange, used, asJSON bool) error {
	if asJSON {
		e := json.NewEncoder(w)
		e.SetEscapeHTML(false)
		e.SetIndent("", "  ")
		return e.Encode(map[string]any{"component": component, "changes": changes})
	}
	switch {
	case len(changes) == 0 && used:
		fmt.Fprintf(w, "%s: nothing that is used changed\n", component)
		return nil
	case len(changes) == 0:
		fmt.Fprintf(w, "%s: nothing changed\n", component)
		return nil
	}
	fmt.Fprintf(w, "%s: %d breaking, %d to look at, %d safe\n", component, count(changes, capability.Breaking), count(changes, capability.Look),
		count(changes, capability.Safe))
	for _, class := range []string{capability.Breaking, capability.Look, capability.Safe} {
		for _, c := range changes {
			if c.Class != class {
				continue
			}
			line := fmt.Sprintf("  %-8s  %s", c.Class, c.Change)
			if len(c.Flows) > 0 {
				line += "  (flows: " + strings.Join(c.Flows, ", ") + ")"
			}
			fmt.Fprintln(w, line)
		}
	}
	return nil
}

// readList reads a list from a file, or asks a running service for it.
func readList(ctx context.Context, from, keyEnv string) (*capability.List, error) {
	var data []byte
	var err error
	if strings.HasPrefix(from, "http://") || strings.HasPrefix(from, "https://") {
		if data, err = asked(ctx, from, os.Getenv(keyEnv)); err != nil {
			return nil, err
		}
	} else if data, err = os.ReadFile(from); err != nil {
		return nil, fail(ExitBadArgs, "%v", err)
	}
	l, err := capability.Parse(data)
	if err != nil {
		return nil, fail(ExitBadArgs, "%s: %v", from, err)
	}
	return l, nil
}

// asked is what a running service says it can do at <address>/capabilities.
func asked(ctx context.Context, address, key string) ([]byte, error) {
	address = strings.TrimSuffix(address, "/")
	if !strings.HasSuffix(address, "/capabilities") {
		address += "/capabilities"
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, fail(ExitBadArgs, "%v", err)
	}
	req.Header.Set("Accept", "application/json")
	if key != "" {
		req.Header.Set("X-API-Key", key)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 64<<20))
	if err != nil {
		return nil, err
	}
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GET %s: %s", address, res.Status)
	}
	return body, nil
}

// compared stops a solution whose lists of what the components can do break those written the last time
// (api/<id>/capabilities.json), unless that is accepted; a component that is taken out takes everything it
// could do with it. What breaks, when accepted, and what has to be looked at go to warnings.
func compared(accept bool, warnings *[]string) func(string, *write.Manifest, *write.Manifest, map[string]json.RawMessage) error {
	return func(dir string, before, _ *write.Manifest, lists map[string]json.RawMessage) error {
		ids := slices.Sorted(maps.Keys(before.Components))
		for id := range lists {
			if !slices.Contains(ids, id) {
				ids = append(ids, id)
			}
		}
		slices.Sort(ids)
		var broken []string
		for _, id := range ids {
			changes, err := since(dir, id, lists[id])
			if err != nil && !accept {
				return fail(ExitPlanError, "%v", err)
			}
			for _, c := range changes {
				switch c.Class {
				case capability.Breaking:
					broken = append(broken, "  "+id+": "+c.String())
					*warnings = append(*warnings, id+": breaks: "+c.String())
				case capability.Look:
					*warnings = append(*warnings, id+": to look at: "+c.String())
				}
			}
		}
		if len(broken) > 0 && !accept {
			return fail(ExitBreaking, "what the components can do now breaks what they could do before, so flows that use it would fail; nothing was written:\n%s\n"+
				"What the flows in force use of it: tmfoda capabilities diff <old> <new> --used <GET /catalog/used of the orchestrator>. "+
				"Mark what is still used retired first (retired: { since, instead }), and generate with --accept-breaking once nothing uses it", strings.Join(broken, "\n"))
		}
		return nil
	}
}

// since are the changes of the list of a component from the one in dir; nil when there was none.
func since(dir, id string, list json.RawMessage) ([]capability.Change, error) {
	file := filepath.Join(dir, "api", id, "capabilities.json")
	data, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	var was, is *capability.List
	if err == nil {
		was, err = capability.Parse(data)
	}
	if err == nil && list != nil {
		is, err = capability.Parse(list)
	}
	if err != nil {
		return nil, fmt.Errorf("%s cannot be compared with what %s can do now: %w", filepath.ToSlash(file), id, err)
	}
	return capability.Diff(was, is)
}

func checkCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "check <capabilities.json or folder>...",
		Short: "Check lists of what components can do: capabilities/v1, and that what each names is in it",
		Long: `Checks each list against the schema of capabilities/v1 (docs/solution-engine/kontrak), and that what it names is
in it: the kind of record of each event, action and search, the events an action tells, the action that takes
it back and the one that replaces it, the fields a record is known by and a search looks by, and the actions that
move a status. A folder stands for the lists in it, <component>/capabilities.json, as api/ of a solution has
them, and each has to be the list of its folder. Exit code 9 when one is wrong.`,
		Args: cobra.MinimumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			w := cmd.OutOrStdout()
			files, err := listsIn(args)
			if err != nil {
				return err
			}
			wrong := 0
			for _, f := range files {
				problems := checked(f)
				if len(problems) == 0 {
					fmt.Fprintf(w, "ok    %s\n", f.path)
					continue
				}
				wrong++
				for _, p := range problems {
					fmt.Fprintf(w, "FAIL  %s: %s\n", f.path, strings.ReplaceAll(strings.TrimSpace(p), "\n", "\n      "))
				}
			}
			fmt.Fprintf(w, "%d lists, %d wrong\n", len(files), wrong)
			if wrong > 0 {
				return fail(ExitPlanError, "%d of %d lists are wrong", wrong, len(files))
			}
			return nil
		},
	}
}

// listFile is a list to check; folder: it was found in a folder of lists, named by its component.
type listFile struct {
	path   string
	folder bool
}

func listsIn(args []string) ([]listFile, error) {
	var out []listFile
	for _, a := range args {
		info, err := os.Stat(a)
		if err != nil {
			return nil, fail(ExitBadArgs, "%v", err)
		}
		if !info.IsDir() {
			out = append(out, listFile{path: a})
			continue
		}
		found, err := filepath.Glob(filepath.Join(a, "*", "capabilities.json"))
		if err != nil || len(found) == 0 {
			return nil, fail(ExitBadArgs, "%s has no <component>/capabilities.json", a)
		}
		for _, f := range found {
			out = append(out, listFile{path: filepath.ToSlash(f), folder: true})
		}
	}
	return out, nil
}

func checked(f listFile) []string {
	data, err := os.ReadFile(f.path)
	if err != nil {
		return []string{err.Error()}
	}
	problems := describe.Check(data)
	if l, err := capability.Parse(data); err == nil && f.folder && l.Component != filepath.Base(filepath.Dir(f.path)) {
		problems = append(problems, "this is the list of "+l.Component)
	}
	return problems
}

func namesCmd(g *globals) *cobra.Command {
	var behavior string
	var all bool
	cmd := &cobra.Command{
		Use:   "names <spec-or-component-dir>",
		Short: "Print what the file of names of a TMF API lacks, as names/v1 to fill in",
		Long: `Prints, as names/v1, what the file of names of a TMF API (names in tmfoda.yaml: specs/names/tmf<number>.yaml) does
not have yet and the list of capabilities calls as the spec does: kinds of record without a title, a status and its
values, the values of what is shown or has to be given. Those marked needed stop generate until they are written.
With --all also every attribute that is not shown because it has no name, with the rows of its lists: the skeleton
of a new file. --behavior is what the API does in a solution, which can say where its status is.`,
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, _, err := g.load()
			if err != nil {
				return err
			}
			if cfg.Names == "" {
				return fail(ExitBadArgs, "there is no folder of names: set names in %s", config.FileName)
			}
			_, doc, err := runBridge(cmd.Context(), cfg, args[0], specFlags{normal: ir.NormalFull}) // as in a solution
			if err != nil {
				return err
			}
			if doc.IR.Meta.Dialect == ir.DialectDomain {
				return fail(ExitBadArgs, "%s is a domain definition, which names its records itself", args[0])
			}
			if behavior != "" {
				if err := domain.LoadBehavior(behavior, doc); err != nil {
					return fail(ExitBadArgs, "%v", err)
				}
			}
			model, err := gen.Build(doc)
			if err != nil {
				return fail(ExitPlanError, "%v", err)
			}
			api := "tmf" + strings.ToLower(model.TMF)
			n, err := names.Load(cfg.Path(cfg.Names), api)
			if err != nil {
				return fail(ExitBadArgs, "%v", err)
			}
			lacking, err := describe.Lacking(describe.Component{Doc: doc, Model: model, Names: n}, all)
			if err != nil {
				return fail(ExitPlanError, "%v", err)
			}
			fmt.Fprint(cmd.OutOrStdout(), describe.Skeleton(api, lacking))
			return nil
		},
	}
	cmd.Flags().StringVar(&behavior, "behavior", "", "what the API does in a solution (behavior/v1)")
	cmd.Flags().BoolVar(&all, "all", false, "also every attribute without a name: the skeleton of a new file")
	return cmd
}
