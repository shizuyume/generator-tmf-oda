package gen

import (
	"os"
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/domain"
	"tmfoda/internal/ir"
)

// inSolution builds the test domain as a component of a solution; change edits its text first.
func inSolution(t *testing.T, change func(string) string) (*Component, error) {
	t.Helper()
	text, err := os.ReadFile(inspection)
	if err != nil {
		t.Fatal(err)
	}
	src := string(text)
	if change != nil {
		src = change(src)
	}
	def, err := domain.Parse([]byte(src))
	if err != nil {
		return nil, err
	}
	doc, err := def.Document()
	if err != nil {
		return nil, err
	}
	doc.IR.Meta.Component = "check"
	doc.Solution = &ir.Solution{Name: "demo", Language: "id"}
	return Build(doc)
}

func TestSteps(t *testing.T) {
	alone, err := buildDomain(t, mustRead(t, inspection))
	if err != nil {
		t.Fatal(err)
	}
	if alone.Behavior != nil || alone.Has(PartJournal) || slices.ContainsFunc(alone.Resources, func(r *Resource) bool {
		return slices.ContainsFunc(r.Actions, func(a *Action) bool { return a.Full != "" || a.Undo })
	}) {
		t.Fatal("without a solution the steps are what they were")
	}

	c, err := inSolution(t, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !c.Has(PartJournal) || c.Has(PartActions) || c.Behavior == nil {
		t.Fatalf("parts %v", c.Parts)
	}
	var offered []string
	for _, d := range c.Behavior.Actions {
		offered = append(offered, d.Full)
	}
	// those about who may do what, and those that give work back or decide about access, stay with people
	if want := []string{"check.sheetVersion.newVersion", "check.inspection.assign", "check.inspection.cancel"}; !slices.Equal(offered, want) {
		t.Errorf("offered: %v, want %v", offered, want)
	}
	for _, r := range c.Resources {
		for _, a := range r.Actions {
			undo := r.Name == "Inspection" // what changes nothing else is put back by itself
			if a.Full != "check."+r.Camel()+"."+a.Name || a.Undo != undo {
				t.Errorf("%s.%s: %q, undo %v", r.Name, a.Name, a.Full, a.Undo)
			}
		}
	}
	assign, cancel, copy := c.Behavior.Actions[1], c.Behavior.Actions[2], c.Behavior.Actions[0]
	// a permission once: it is a step already
	if names := c.ActionsOf(assign.Res); len(slices.DeleteFunc(slices.Clone(names), func(s string) bool { return s != "assign" })) != 1 {
		t.Errorf("permissions: %v", names)
	}
	if !assign.OnRecord() || !copy.OnRecord() || !copy.Creates || c.MakesBy(copy.Res) != nil {
		t.Error("a copy is made from a record, at an address of its own")
	}
	if got := strings.Join(assign.Emits, " "); got != "check.inspection.changed" {
		t.Errorf("assign emits %s", got)
	}
	if got := strings.Join(cancel.Emits, " "); got != "check.inspection.changed check.inspection.stateChanged" {
		t.Errorf("cancel emits %s", got)
	}
	if !slices.Equal(copy.Codes(), []string{"status", RefuseExists}) || copy.Spec.Undo.Never.In("id") == "" || cancel.Spec.Hint.In("id") == "" {
		t.Errorf("newVersion: %v %+v", copy.Codes(), copy.Spec.Undo)
	}
	if q := assign.Spec.Ask; len(q) != 1 || q[0].Name != "inspector" || q[0].Label.In("id") != "Inspector" || assign.Spec.Reason == nil || assign.Spec.Reason.Label.In("id") != "Alasan" {
		t.Errorf("assign asks %+v, %+v", q, assign.Spec.Reason)
	}
	// what the test of every action holds them to
	changes, makes := c.Writes(cancel)
	if !slices.Equal(changes["inspection"], []string{"cancelReason", "status"}) || !slices.Equal(makes, []string{"auditEntry", "inspectionHistory"}) {
		t.Errorf("cancel writes %v, makes %v", changes, makes)
	}
	if changes, makes := c.Writes(copy); len(changes) != 0 || !slices.Equal(makes, []string{"auditEntry", "sheetVersion"}) {
		t.Errorf("newVersion writes %v, makes %v", changes, makes)
	}
	if table, column, wire := c.StatusOf(copy); table != "sheet_version" || column != "status" || wire != "status" {
		t.Errorf("the status newVersion begins from: %s.%s (%s)", table, column, wire)
	}
}

func TestStepsRefuse(t *testing.T) {
	for name, c := range map[string]struct{ old, new, says string }{
		"a copy put back by itself": {"next: { number: sheet }", "next: { number: sheet }\n        undo: auto", "a copy is a record of its own"},
		"what gives work back":      {"- { name: move, label: Pindahkan, ask:", "- { name: move, label: Pindahkan, undo: auto, ask:", "it changes other records as well"},
		"an undo nobody offers":     {"ask: [cancelReason], confirm:", "undo: nothing, ask: [cancelReason], confirm:", "Inspection has no other step nothing"},
		"an undo that asks":         {"ask: [cancelReason], confirm:", "undo: assign, ask: [cancelReason], confirm:", "assign asks for inspector"},
		"words for nothing":         {"hint: Pemeriksaan", "refusals: { late: Terlambat }, hint: Pemeriksaan", "nothing refuses with late"},
	} {
		t.Run(name, func(t *testing.T) {
			_, err := inSolution(t, func(s string) string {
				if !strings.Contains(s, c.old) {
					t.Fatalf("%q is not in the file", c.old)
				}
				return strings.Replace(s, c.old, c.new, 1)
			})
			if err == nil || !strings.Contains(err.Error(), c.says) {
				t.Errorf("got %v, want %q", err, c.says)
			}
		})
	}
	// a step without an example is offered, and the test of every action leaves it out
	c, err := inSolution(t, func(s string) string {
		return strings.Replace(s, ", example: { record: ins-1, input: { cancelReason: Ditutup } } }", " }", 1)
	})
	if err != nil || !c.Behavior.Actions[2].Untried || !slices.ContainsFunc(c.Warnings, func(w string) bool { return strings.Contains(w, "Inspection.actions.cancel") }) {
		t.Errorf("no example: %v, %v", err, c)
	}
	// alone, what only a solution makes something of is no mistake
	text := strings.Replace(mustRead(t, inspection), "next: { number: sheet }", "next: { number: sheet }\n        undo: auto", 1)
	if _, err := buildDomain(t, text); err != nil {
		t.Errorf("alone: %v", err)
	}
}

func mustRead(t *testing.T, file string) string {
	t.Helper()
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}
