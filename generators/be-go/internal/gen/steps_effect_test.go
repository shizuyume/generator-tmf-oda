package gen

import (
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/domain"
	"tmfoda/internal/ir"
)

const depot = "../domain/testdata/depot.domain.yaml"

// goods builds the domain of goods that come in and go out, by itself or as a component of a solution.
func goods(t *testing.T, alone bool, old, new string) (*Component, error) {
	t.Helper()
	text := mustRead(t, depot)
	if !strings.Contains(text, old) {
		t.Fatalf("%q is not in the file", old)
	}
	def, err := domain.Parse([]byte(strings.Replace(text, old, new, 1)))
	if err != nil {
		return nil, err
	}
	doc, err := def.Document()
	if err != nil {
		return nil, err
	}
	doc.IR.Meta.Component = "depot"
	if !alone {
		doc.Solution = &ir.Solution{Name: "demo", Language: "id"}
	}
	return Build(doc)
}

func TestStepsWithEffects(t *testing.T) {
	c, err := goods(t, false, "", "")
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]*Doing{}
	for _, d := range c.Behavior.Actions {
		by[d.Full] = d
	}
	receive, pick, create, retire := by["depot.delivery.receive"], by["depot.pick.pick"], by["depot.delivery.create"], by["depot.item.retire"]
	if receive == nil || pick == nil || create == nil || by["depot.item.create"] == nil || retire == nil || len(by) != 6 {
		t.Fatalf("actions: %v", c.Behavior.Actions)
	}
	if retire.Step == nil || receive.Step != nil || create.Step != nil || !c.Has(PartActions) || c.MakesBy(create.Res) != create {
		t.Error("the engine carries out what has effects, and makes what is offered; a plain step stays with its resource")
	}
	if strings.Contains(c.Behavior.Effects(), `"retire"`) || !strings.Contains(c.Behavior.Effects(), `"receive"`) {
		t.Error("the engine knows its own actions and no plain step")
	}
	if got := strings.Join(receive.Emits, " "); got != "depot.item.changed depot.movement.created depot.delivery.changed depot.delivery.stateChanged" {
		t.Errorf("receive emits %s", got)
	}
	if got := strings.Join(c.Gone(create), " "); got != "depot.delivery.deleted" {
		t.Errorf("taking back a new delivery emits %s", got)
	}
	changes, makes := c.Writes(receive)
	if !slices.Equal(changes["item"], []string{"stock"}) || !slices.Equal(changes["delivery"], []string{"counted", "receivedAt", "status"}) || !slices.Equal(makes, []string{"movement"}) {
		t.Errorf("receive writes %v, makes %v", changes, makes)
	}
	if !receive.Undo || !create.Undo || create.Spec.Label.In("id") != "Buat kiriman" {
		t.Errorf("undo %v and %v, %q", receive.Undo, create.Undo, create.Spec.Label)
	}
	// what somebody may send is asked for, and nothing the service writes itself
	var asked []string
	for _, q := range create.Spec.Ask {
		asked = append(asked, q.Name)
		if q.Name == "sender" && (!q.Personal || !q.Optional) || q.Name == "item" && q.Optional {
			t.Errorf("%s: %+v", q.Name, q)
		}
	}
	if !slices.Equal(asked, []string{"quantity", "sender", "item", "supplier"}) {
		t.Errorf("making a delivery asks for %v", asked)
	}
	// a text no two records share gets an ending of its own, or the example could not be made twice
	if got := string(by["depot.item.create"].Spec.Example.Input["code"]); got != `"BOLT-2"` {
		t.Errorf("the example of a new thing: %s", got)
	}
	for _, r := range c.Resources { // records an effect writes are written as a step writes them
		if !c.StepsOf(r) {
			t.Errorf("%s has no steps.go", r.Name)
		}
	}
}

func TestStepsWithEffectsRefuse(t *testing.T) {
	const received = "do: add, record: item, field: stock"
	for name, c := range map[string]struct{ old, new, says string }{
		"a field that is not there":    {received, "do: add, record: item, field: left", "Item has no attribute left"},
		"what cannot be counted":       {received, "do: add, record: item, field: name", "cannot be counted"},
		"no reference":                 {received, "do: add, record: number, field: stock", "not a reference"},
		"a record of nobody":           {"find: Item, where", "find: Thing, where", "there is no resource Thing in this component"},
		"what nobody is asked":         {"amount: { from: ask.found }, from: [active]", "amount: { from: ask.much }, from: [active]", "nobody is asked for much"},
		"a refusal without words":      {"refuse: retired }", "refuse: gone }", "gone has no words in refusals"},
		"asked for, and an attribute":  {"{ name: found, type: number", "{ name: quantity, type: number", "Delivery has an attribute of this name"},
		"made, and never deleted":      {"operations: [list, retrieve, delete]", "operations: [list, retrieve]", "a Movement cannot be deleted"},
		"a question of a plain step":   {"to: rejected, tone: danger,", "to: rejected, tone: danger, ask: [{ name: many, type: number }],", "only effects use it"},
		"a record nobody can make":     {"operations: [list, retrieve, delete]", "operations: [list, retrieve, delete]\n    offers: [create]", "nobody can make a record of it"},
		"now, of what is sent":         {"managed: true, initial: now", "initial: now", "initial: now is for what the service writes itself"},
		"without an example":           {"        example: { record: dlv-1, input: { found: 25 } }\n", "", "give it an example"},
		"a status that is not managed": {"enum: [planned, received, rejected], managed: true, initial: planned", "enum: [planned, received, rejected]", "has to be managed: true"},
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := goods(t, false, c.old, c.new); err == nil || !strings.Contains(err.Error(), c.says) {
				t.Errorf("got %v, want %q", err, c.says)
			}
		})
	}
	if _, err := goods(t, true, "", ""); err == nil || !strings.Contains(err.Error(), "only a component of a solution") {
		t.Errorf("alone: %v", err)
	}
	// what belongs to the rights of people, or is written by the service, is nothing an effect writes
	for resource, says := range map[string]string{"Role": "says who may do what", "AuditEntry": "written by the service itself", "AccessReview": "belongs to the review", "Placement": "says who can do which work"} {
		_, err := inSolution(t, func(s string) string {
			return strings.Replace(s, "ask: [cancelReason], confirm:", "ask: [cancelReason], effects: [{ do: change, record: { find: "+resource+", where: { id: x } }, set: { id: y } }], undo: { never: Tidak }, confirm:", 1)
		})
		if err == nil || !strings.Contains(err.Error(), says) {
			t.Errorf("%s: got %v, want %q", resource, err, says)
		}
	}
}
