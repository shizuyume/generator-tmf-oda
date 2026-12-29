package flow

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/spf13/cobra"

	"tmfoda/internal/capability"
	"tmfoda/internal/flow/rules"
)

// Broken is the exit code for flows that cannot run.
const Broken = 9

type notRunnable struct{ error }

func (notRunnable) ExitCode() int { return Broken }

// Command is tmfoda flow.
func Command() *cobra.Command {
	var lists []string
	var asJSON bool
	var language string
	check := &cobra.Command{
		Use:   "check <flow.yaml>...",
		Short: "Say what is wrong with flows before they are generated",
		Long: "Checks flows (flow/v1) as the canvas and the generator do. With --capabilities also what they do: the\n" +
			"actions, events and fields they name. Exit code 9 when a flow cannot run.",
		Args: cobra.MinimumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			known, err := capabilities(lists)
			if err != nil {
				return err
			}
			sources := make([]Source, len(args))
			for i, file := range args {
				text, err := os.ReadFile(file)
				if err != nil {
					return err
				}
				sources[i] = Source{Path: file, Text: text}
			}
			_, findings, err := Read(sources, known, language)
			if err != nil {
				return notRunnable{err}
			}
			wrong := 0
			for _, f := range findings {
				if f.Level == rules.LevelError {
					wrong++
				}
				if !asJSON {
					fmt.Fprintln(cmd.OutOrStdout(), f)
				}
			}
			if asJSON {
				if err := printJSON(cmd, findings); err != nil {
					return err
				}
			} else {
				fmt.Fprintf(cmd.OutOrStdout(), "%d flows: %d errors, %d warnings\n", len(args), wrong, len(findings)-wrong)
			}
			if wrong > 0 {
				return notRunnable{errors.New("the flows cannot run")}
			}
			return nil
		},
	}
	check.Flags().StringArrayVar(&lists, "capabilities", nil, "capabilities.json of a component, or a folder with <component>/capabilities.json; can be given more than once")
	check.Flags().BoolVar(&asJSON, "json", false, "print the findings as JSON")
	check.Flags().StringVar(&language, "language", "id", "language of the names in the findings")
	root := &cobra.Command{Use: "flow", Short: "Check flows of an orchestrator"}
	root.AddCommand(check)
	return root
}

func printJSON(cmd *cobra.Command, findings []Finding) error {
	type line struct {
		Path    string        `json:"path"`
		Problem rules.Problem `json:"problem"`
	}
	out := make([]line, len(findings))
	for i, f := range findings {
		out[i] = line{f.Path, f.Problem}
	}
	e := json.NewEncoder(cmd.OutOrStdout())
	e.SetIndent("", "  ")
	return e.Encode(out)
}

// capabilities reads files, and folders with <component>/capabilities.json in them.
func capabilities(from []string) (map[string][]byte, error) {
	out := map[string][]byte{}
	for _, name := range from {
		info, err := os.Stat(name)
		if err != nil {
			return nil, err
		}
		files := []string{name}
		if info.IsDir() {
			if files, err = filepath.Glob(filepath.Join(name, "*", "capabilities.json")); err != nil {
				return nil, err
			}
		}
		for _, file := range files {
			data, err := os.ReadFile(file)
			if err != nil {
				return nil, err
			}
			list, err := capability.Parse(data)
			if err != nil {
				return nil, fmt.Errorf("%s: %w", file, err)
			}
			out[list.Component] = data
		}
	}
	return out, nil
}
