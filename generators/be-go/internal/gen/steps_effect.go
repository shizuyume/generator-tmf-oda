package gen

import (
	"cmp"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"unicode"

	"tmfoda/internal/effect"
	"tmfoda/internal/ir"
)

// Actions of a domain definition that the engine carries out (package effect), as it does those of a behavior file:
// the steps with effects, and making a record where the resource offers that (02-daftar-kemampuan.md, 3.3 and T5). What
// they say is checked by the same code (behavior.go, behavior_effect.go); how a record is written stays with the code of
// its resource, which knows its managed attributes, its history and the audit log (records.go).

// carrying looks up the names in the actions the engine carries out.
func (c *Component) carrying(lang string) *behaving {
	w := &behaving{c: c, b: &ir.Behavior{}, lang: lang, byName: map[string]*Resource{}, needed: map[string]bool{}, sent: map[string][]string{}}
	for _, r := range c.Resources {
		w.byName[r.Name] = r
	}
	return w
}

// step is a step with effects.
func (w *behaving) step(r *Resource, a *Action) *Doing {
	c, where := w.c, r.Name+".actions."+a.Name
	before := len(w.errs)
	switch {
	case a.Copy:
		w.wrong(where, "a step that copies its record has no effects on others; do that with an action that follows")
	case !c.changesItself(r, a):
		w.wrong(where, "it changes other records by itself already, so it cannot have effects as well")
	case c.RightsOf(r):
		w.wrong(where, "the records of %s say who may do what, and that has no effects", r.Name)
	}
	undo, err := c.undoOf(r, a, nil)
	if err != nil {
		w.wrong(where+".undo", "%v", err)
	}
	if len(w.errs) > before {
		return nil
	}
	a.Engine = true
	said := a.Spec
	spec := &ir.BehaviorAction{Name: a.Name, Label: ir.Text{"": a.Label}, Icon: said.Icon, Tone: said.Tone, From: a.From, To: a.To, Effects: said.Effects,
		Refusals: map[string]ir.Text{}, Undo: undo, Example: said.Example, Retired: said.Retired, Set: map[string]ir.Value{}}
	if said.Hint != "" {
		spec.Hint = ir.Text{"": said.Hint}
	}
	if said.Confirm != "" {
		spec.Confirm = ir.Text{"": said.Confirm}
	}
	for _, q := range said.Ask {
		spec.Ask = append(spec.Ask, w.question(r, a, q))
	}
	if a.Reason {
		spec.Reason = &ir.BehaviorReason{Optional: a.ReasonOptional}
		if said.Reason != nil && said.Reason.Label != "" {
			spec.Reason.Label = ir.Text{"": said.Reason.Label}
		}
	}
	for name, v := range said.Set {
		spec.Set[name] = written(v)
	}
	for code, words := range said.Refusals {
		spec.Refusals[code] = ir.Text{"": words}
	}
	d := w.carried(r, spec)
	if d != nil && undo.Action == ir.UndoAuto {
		w.automatic(where, d)
	}
	return d
}

// carried is an action for the engine; its places are named as in the definition.
func (w *behaving) carried(r *Resource, spec *ir.BehaviorAction) *Doing {
	d := w.action(&ir.BehaviorResource{Name: r.Name}, spec)
	if d == nil {
		return nil
	}
	for i, e := range d.Effects {
		if x := w.byName[e.Resource]; x != nil && x != r {
			if why := w.c.untouched(x); why != "" {
				w.wrong(fmt.Sprintf("%s.actions.%s.effects.%d", r.Name, spec.Name, i+1), "%s %s", x.Name, why)
			}
		}
	}
	return d
}

// untouched says why the records of a resource are none an effect may write; "" = it may.
func (c *Component) untouched(r *Resource) string {
	s := c.Security
	switch {
	case c.RightsOf(r):
		return "says who may do what; people change that, not an effect"
	case c.Audit != nil && c.Audit.Res == r, slices.ContainsFunc(c.Resources, func(x *Resource) bool { return x.History != nil && x.History.Res == r }):
		return "is written by the service itself"
	case s != nil && s.Review != nil && (r == s.Review.Period.Res || r == s.Review.Item.Res):
		return "belongs to the review of rights"
	case c.Frees(r, false):
		return "says who can do which work, so changing it changes others, which could not be taken back"
	}
	return ""
}

// question is something a step asks for: an attribute, or what only its effects use.
func (w *behaving) question(r *Resource, a *Action, q ir.AskSpec) ir.BehaviorAsk {
	out := ir.BehaviorAsk{Name: q.Name, Optional: q.Optional}
	if q.Type != "" {
		out.Type, out.Min, out.Max, out.MaxLength = q.Type, q.Min, q.Max, q.MaxLength
		out.Label = ir.Text{"": cmp.Or(q.Label, sentence(q.Name))}
		if q.Help != "" {
			out.Help = ir.Text{"": q.Help}
		}
		if _, err := r.Root.Spot(q.Name); err == nil {
			w.wrong(r.Name+".actions."+a.Name+".ask."+q.Name, "%s has an attribute of this name; leave type out to ask for that", r.Name)
		}
		return out
	}
	for _, x := range a.Ask {
		if x.Wire() == q.Name {
			out.Label = ir.Text{"": x.called()}
			out.Personal = w.c.personal(x.Attr)
		}
	}
	return out
}

// written is a value of a set block, as the engine has it.
func written(v any) ir.Value {
	switch x := v.(type) {
	case nil:
		return ir.Value{Kind: ir.ValueNull}
	case string:
		if x == ir.ValueNow || x == ir.ValueMe {
			return ir.Value{Kind: x}
		}
	case float64:
		return ir.Value{Is: json.Number(strconv.FormatFloat(x, 'f', -1, 64))}
	}
	return ir.Value{Is: v}
}

// offer is making a record, as an action (offers: [create]): it asks for every attribute that can be sent, and is
// taken back by deleting the record.
func (w *behaving) offer(r *Resource, label string, words map[string]string) *Doing {
	c, where := w.c, r.Name+".offers"
	switch {
	case !r.Ops.Create:
		w.wrong(where, "nobody can make a record of it (operations)")
		return nil
	case c.RightsOf(r) || c.Security != nil && c.Security.Review != nil && r == c.Security.Review.Period.Res:
		w.wrong(where, "its records say who may do what; people make those, not a flow")
		return nil
	case r.Action("create") != nil:
		w.wrong(where, "there is an action create already")
		return nil
	}
	undo := &ir.BehaviorUndo{Action: ir.UndoAuto}
	if !r.Ops.Delete {
		undo = &ir.BehaviorUndo{Never: ir.Text{"": words["kept"]}}
	}
	spec := &ir.BehaviorAction{Name: "create", Kind: "create", Label: ir.Text{"": fmt.Sprintf(words["make"], amid(cmp.Or(label, sentence(r.Name))))},
		Ask: c.sendable(r), Undo: undo}
	spec.Example = c.exampleOf(r, spec.Ask)
	d := w.carried(r, spec)
	if d != nil {
		d.Undo, d.Checked = undo.Action == ir.UndoAuto, true
	}
	return d
}

// amid is a title in the middle of a sentence: "Order" → "order", but "PO" stays.
func amid(title string) string {
	rs := []rune(title)
	if len(rs) == 0 || len(rs) > 1 && unicode.IsUpper(rs[1]) {
		return title
	}
	rs[0] = unicode.ToLower(rs[0])
	return string(rs)
}

// sendable are the attributes of a new record that can be sent and asked for: no files, which have an address of their
// own, and no free JSON.
func (c *Component) sendable(r *Resource) []ir.BehaviorAsk {
	may := func(name string) bool {
		return name != "id" && name != "href" && (r.CreateProps == nil || slices.Contains(r.CreateProps, name))
	}
	var out []ir.BehaviorAsk
	for _, q := range c.questionsOf(r.Root) {
		if may(q.Name) {
			out = append(out, q)
		}
	}
	return out
}

func (c *Component) questionsOf(m *Model) []ir.BehaviorAsk {
	var out []ir.BehaviorAsk
	add := func(x Attr, required bool) {
		out = append(out, ir.BehaviorAsk{Name: x.Wire(), Label: ir.Text{"": x.called()}, Optional: !required, Personal: c.personal(x)})
	}
	for _, f := range m.WireFields() {
		if f.File == nil && f.Kind() != KindAny && !f.Managed {
			add(Attr{Field: f}, f.Required && f.Initial == "")
		}
	}
	for _, rf := range m.Refs {
		if !rf.Managed { // also a record of another component
			add(Attr{Ref: rf}, rf.Required && !rf.Mine)
		}
	}
	for _, ch := range m.Children {
		of := slices.DeleteFunc(c.questionsOf(ch.Model), func(q ir.BehaviorAsk) bool { return q.Name == "id" })
		if len(of) > 0 {
			out = append(out, ir.BehaviorAsk{Name: ch.Wire, Label: ir.Text{"": cmp.Or(ch.Label, sentence(ch.Wire))}, Optional: ch.MinItems == 0, Of: of})
		}
	}
	return out
}

// personal reports whether the definition says that an attribute is somebody's own data.
func (c *Component) personal(x Attr) bool { return x.Field != nil && x.Field.Personal }

// exampleOf is the first example of a resource as what somebody would answer. A text no two records may share gets an
// ending of its own: the example itself is there already.
func (c *Component) exampleOf(r *Resource, asks []ir.BehaviorAsk) *ir.BehaviorExample {
	if len(r.Seeds) == 0 {
		return nil
	}
	var said map[string]json.RawMessage
	if json.Unmarshal([]byte(r.Seeds[0]), &said) != nil {
		return nil
	}
	out := &ir.BehaviorExample{Input: map[string]json.RawMessage{}}
	for _, q := range asks {
		v, ok := said[q.Name]
		if !ok || string(v) == "null" {
			continue
		}
		if f := r.Root.WireField(q.Name); f != nil && c.shared(r, f) {
			var text string
			if json.Unmarshal(v, &text) == nil {
				if n := f.MaxLength(); n > 0 && len([]rune(text))+2 > n {
					text = string([]rune(text)[:n-2])
				}
				v, _ = json.Marshal(text + "-2")
			}
		}
		out.Input[q.Name] = v
	}
	return out
}

// shared reports whether two records cannot have the same value of a field, alone or together with others.
func (c *Component) shared(r *Resource, f *Field) bool {
	if f.Base != TString || len(f.Enum) > 0 || f.Format != "" {
		return false
	}
	return r.Root.IsUnique(f) || slices.ContainsFunc(r.Root.UniqueSets, func(u UniqueSet) bool {
		return slices.ContainsFunc(u.Attrs, func(x Attr) bool { return x.Field == f })
	})
}

// done are the resources the engine needs for them.
func (w *behaving) done() []*effect.Resource {
	var out []*effect.Resource
	for _, name := range slices.Sorted(maps.Keys(w.needed)) {
		r := w.byName[name]
		x := w.resource(r)
		for _, rf := range r.Root.Refs {
			if rf.Resource {
				x.Links = append(x.Links, rf.Wire)
			}
		}
		slices.Sort(x.Links)
		out = append(out, x)
	}
	if len(out) > 0 {
		w.c.addPart(PartActions)
		w.c.addPart(PartJournal)
		w.c.addPart(PartNumbers)
	}
	return out
}

// OwnSteps are the actions of a resource that its own code carries out (resource/actions.go): all but those of the
// engine.
func (r *Resource) OwnSteps() []*Action {
	return slices.DeleteFunc(slices.Clone(r.Actions), func(a *Action) bool { return a.Engine })
}

// Reasons are the attributes that say why something is done, by the name of the action that asks for them: the history
// and the audit log keep what is said there.
func (r *Resource) Reasons() map[string]string {
	out := map[string]string{}
	for _, a := range r.Actions {
		if f := a.Because(); f != nil && a.Engine {
			out[a.Name] = f.Wire
		}
	}
	return out
}

// DomainEngine reports whether the engine carries out actions of a domain definition here.
func (c *Component) DomainEngine() bool {
	return c.Language != "" && c.Behavior != nil && len(c.Behavior.Resources) > 0
}

// alone refuses effects of a domain that is no part of a solution: the journal and the engine are only there.
func alone(app *ir.App) error {
	if app == nil {
		return nil
	}
	for _, name := range slices.Sorted(maps.Keys(app.Resources)) {
		for _, a := range app.Resources[name].Actions {
			if len(a.Effects) > 0 {
				return fmt.Errorf("%s.actions.%s.effects: only a component of a solution has them; make it one in a solution.yaml", name, a.Name)
			}
		}
	}
	return nil
}

// Gone are the events that can come of taking back an action that made its record: the record is deleted, and what
// followed from it is put back.
func (c *Component) Gone(d *Doing) []string {
	var out []string
	tell := func(r *Resource, kinds ...string) {
		for _, kind := range kinds {
			name := c.Package + "." + r.Camel() + "." + eventNames[kind]
			if r.Events[kind] != "" && !slices.Contains(out, name) && (kind != "StateChange" || r.StateField != nil) {
				out = append(out, name)
			}
		}
	}
	tell(d.Res, "Delete")
	for _, e := range d.Effects {
		r := cmp.Or(c.resourceNamed(e.Resource), d.Res)
		switch {
		case e.Do == effect.Create:
			tell(r, "Delete")
		case r != d.Res && e.To != "":
			tell(r, "AttributeValueChange", "StateChange")
		case r != d.Res:
			tell(r, "AttributeValueChange")
		}
	}
	return out
}
