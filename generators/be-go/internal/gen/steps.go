package gen

import (
	"cmp"
	"errors"
	"fmt"
	"maps"
	"slices"

	"tmfoda/internal/effect"
	"tmfoda/internal/ir"
)

// PartJournal keeps what actions have done, to answer the same request the same way whenever it comes again, and to
// take it back (table action_done of package effect).
const PartJournal = "journal"

// RefuseExists is what a step that copies a record is refused with when such a copy is there already (once).
const RefuseExists = "exists"

// stepWords are what only a step of a domain is refused with, and why some steps are not taken back by themselves.
var stepWords = map[string]map[string]string{
	"en": {RefuseExists: "There is such a record already", "make": "Make %s", "kept": "A record cannot be deleted.", "made": "What it has made stays; change or delete that instead.",
		"others": "It changes other records as well, and those are not put back by themselves."},
	"id": {RefuseExists: "Data seperti itu sudah ada", "make": "Buat %s", "kept": "Datanya tidak bisa dihapus.", "made": "Data yang dibuatnya tetap ada; ubah atau hapus data itu.",
		"others": "Ini juga mengubah data lain, dan data itu tidak dikembalikan dengan sendirinya."},
}

// applySteps makes the steps of a domain definition actions of the solution it is part of (02-daftar-kemampuan.md,
// T5). Every step keeps what it has done in the journal of actions, answers with X-Action-Id, and is taken back as its
// undo says: by default what it has changed is put back, unless it makes a record or changes others as well. The steps
// that change nothing but their own record, and are not about who may do what, are offered to flows too: they are the
// actions of c.Behavior, so that the list of what the component can do and the test of every action have them. The
// others stay with people (02-daftar-kemampuan.md, 9). Nothing of this is there without a solution.
func (c *Component) applySteps(doc *ir.Document) error {
	if doc.Solution == nil || doc.App == nil {
		return nil
	}
	lang := cmp.Or(doc.Solution.Language, c.Language)
	if stepWords[lang] == nil {
		lang = "en"
	}
	words := stepWords[lang]
	out := &Behavior{Words: maps.Clone(refusals[lang]), Nobody: nobody[lang]}
	out.Words[RefuseExists] = words[RefuseExists]
	var errs []error
	carried := c.carrying(lang)
	for _, r := range c.Resources {
		for _, a := range r.Actions {
			where := r.Name + ".actions." + a.Name
			a.Full = c.Package + "." + r.Camel() + "." + a.Name
			c.addPart(PartJournal)
			if len(a.Spec.Effects) > 0 {
				if d := carried.step(r, a); d != nil {
					out.Actions = append(out.Actions, d)
				}
				continue
			}
			if i := slices.IndexFunc(a.Spec.Ask, func(q ir.AskSpec) bool { return q.Type != "" }); i >= 0 {
				errs = append(errs, fmt.Errorf("%s.ask.%s: it is no attribute (type), so only effects use it, and there are none", where, a.Spec.Ask[i].Name))
				continue
			}
			undo, err := c.undoOf(r, a, words)
			if err != nil {
				errs = append(errs, fmt.Errorf("%s.undo: %w", where, err))
				continue
			}
			if c.changesItself(r, a) && !c.RightsOf(r) {
				out.Actions = append(out.Actions, c.stepDoing(r, a, undo))
			}
		}
	}
	for _, r := range c.Resources {
		if slices.Contains(doc.App.Resources[r.Name].Offers, "create") {
			if d := carried.offer(r, doc.App.Resources[r.Name].Label, words); d != nil {
				out.Actions = append(out.Actions, d)
			}
		}
	}
	out.Resources = carried.done()
	errs = append(errs, carried.errs...)
	for _, d := range out.Actions {
		errs = append(errs, c.stepChecks(out, d)...)
	}
	if len(out.Actions) > 0 {
		c.Behavior = out
	}
	return errors.Join(errs...)
}

// changesItself reports whether a step changes nothing but its own record: it gives no work back that somebody can no
// longer do, and it is no decision of an access review, which the code of the review carries further.
func (c *Component) changesItself(r *Resource, a *Action) bool {
	if s := c.Security; s != nil && s.Review != nil && (r == s.Review.Period.Res || r == s.Review.Item.Res) {
		return false
	}
	return !c.Frees(r, a.Copy)
}

// undoOf is how a step is taken back, and whether the code of its resource does that by itself (a.Undo).
func (c *Component) undoOf(r *Resource, a *Action, words map[string]string) (*ir.BehaviorUndo, error) {
	u, own := a.Spec.Undo, c.changesItself(r, a)
	switch {
	case u == nil && a.Copy:
		return &ir.BehaviorUndo{Never: ir.Text{"": words["made"]}}, nil
	case u == nil && !own:
		return &ir.BehaviorUndo{Never: ir.Text{"": words["others"]}}, nil
	case u == nil || u.Action == ir.UndoAuto:
		if a.Copy {
			return nil, fmt.Errorf("a copy is a record of its own, which nothing puts back by itself: say never, and why, or the step that takes it back")
		}
		if !own {
			return nil, fmt.Errorf("it changes other records as well, which are not put back by themselves: say never, and why")
		}
		a.Undo = true
		return &ir.BehaviorUndo{Action: ir.UndoAuto}, nil
	case u.Action != "":
		back := r.Action(u.Action)
		if back == nil || back.Copy || back == a {
			return nil, fmt.Errorf("%s has no other step %s that changes a record", r.Name, u.Action)
		}
		for _, q := range back.Ask {
			if !q.Optional {
				return nil, fmt.Errorf("%s asks for %s, and nobody is there to say it", u.Action, q.Wire())
			}
		}
		if back.Reason && !back.ReasonOptional {
			return nil, fmt.Errorf("%s asks for a reason, and nobody is there to give it", u.Action)
		}
	}
	return u, nil
}

// stepDoing is a step as the list of capabilities and the test of every action know an action.
func (c *Component) stepDoing(r *Resource, a *Action, undo *ir.BehaviorUndo) *Doing {
	said := a.Spec
	spec := &ir.BehaviorAction{Name: a.Name, Label: ir.Text{"": a.Label}, Icon: said.Icon, Tone: said.Tone, From: a.From, To: a.To,
		Refusals: map[string]ir.Text{}, Undo: undo, Example: said.Example, Retired: said.Retired}
	act := &effect.Action{Name: a.Name, Full: a.Full, Resource: r.Name, Creates: a.Copy, Address: a.Copy, From: a.From, To: a.To,
		Refusals: map[string]string{}, Undo: a.Undo}
	if a.Copy {
		spec.Kind = "create"
	}
	if said.Hint != "" {
		spec.Hint = ir.Text{"": said.Hint}
	}
	if said.Confirm != "" {
		spec.Confirm = ir.Text{"": said.Confirm}
	}
	for _, q := range a.Ask {
		spec.Ask = append(spec.Ask, ir.BehaviorAsk{Name: q.Wire(), Label: ir.Text{"": q.called()}, Optional: q.Optional})
		act.Ask = append(act.Ask, effect.Ask{Name: q.Wire(), At: q.Wire(), Required: !q.Optional})
	}
	if a.Reason {
		spec.Reason = &ir.BehaviorReason{Optional: a.ReasonOptional}
		if said.Reason != nil && said.Reason.Label != "" {
			spec.Reason.Label = ir.Text{"": said.Reason.Label}
		}
		act.Ask = append(act.Ask, effect.Ask{Name: "reason", Type: KindText, Required: !a.ReasonOptional, Length: 1000})
	}
	for _, s := range a.Set {
		act.Set = append(act.Set, effect.Put{At: s.Wire()})
	}
	for _, code := range slices.Sorted(maps.Keys(said.Refusals)) {
		spec.Refusals[code], act.Refusals[code] = ir.Text{"": said.Refusals[code]}, said.Refusals[code]
	}
	d := &Doing{Action: act, Spec: spec, Res: r, About: r, Step: a}
	kinds := []string{"AttributeValueChange"}
	switch {
	case a.Copy:
		kinds = []string{"Create"}
	case a.To != "":
		kinds = append(kinds, "StateChange")
	}
	for _, kind := range kinds {
		if r.Events[kind] != "" && (kind != "StateChange" || r.StateField != nil) {
			d.Emits = append(d.Emits, c.Package+"."+r.Camel()+"."+eventNames[kind])
		}
	}
	return d
}

// called is what an attribute is called: its label, or else its name (docs/app-contract.md, 1.1).
func (a Attr) called() string {
	label := ""
	if a.Field != nil {
		label = a.Field.Label
	} else if a.Ref != nil {
		label = a.Ref.Label
	}
	return cmp.Or(label, sentence(a.Wire()))
}

// stepChecks are what is wrong with a step that is offered: what takes it back, the words of its refusals, and whether
// the test of every action can carry it out.
func (c *Component) stepChecks(out *Behavior, d *Doing) []error {
	var errs []error
	where := d.Res.Name + ".actions." + d.Name
	if u := d.Spec.Undo; u != nil && u.Action != "" && u.Action != ir.UndoAuto {
		i := slices.IndexFunc(out.Actions, func(x *Doing) bool { return x.Res == d.Res && x.Name == u.Action })
		if i < 0 {
			errs = append(errs, fmt.Errorf("%s.undo: %s is not offered to flows, so it cannot take this back", where, u.Action))
		} else {
			d.Inverse = out.Actions[i]
		}
	}
	for code := range d.Refusals {
		if d.Step != nil && !slices.Contains(d.Codes(), code) && code != effect.RefuseChanged { // of the others: codes
			errs = append(errs, fmt.Errorf("%s.refusals: nothing refuses with %s", where, code))
		}
	}
	inverse := slices.ContainsFunc(out.Actions, func(x *Doing) bool { return x.Spec.Undo != nil && x.Spec.Undo.Action == d.Name && x.Res == d.Res })
	asks := slices.ContainsFunc(d.Spec.Ask, func(q ir.BehaviorAsk) bool { return !q.Optional }) || d.Spec.Reason != nil && !d.Spec.Reason.Optional
	switch {
	case !asks || d.Spec.Example != nil || inverse:
	case d.Step != nil: // a definition from before there were solutions stays as it is
		d.Untried = true
		c.Warnings = append(c.Warnings, where+": it asks for what the test of every action cannot make up, so that leaves it out; with example: { record: …, input: … } it is tried")
	default:
		errs = append(errs, fmt.Errorf("%s: give it an example (example: { record: …, input: … }): it asks for what the test of every action cannot make up", where))
	}
	if x := d.Spec.Example; x != nil && d.OnRecord() && x.Record == "" {
		errs = append(errs, fmt.Errorf("%s.example: say which of the examples it is done to (record: <id>)", where))
	}
	return errs
}

// stepWrites are Writes of a step: what it changes of its own record, the copy it makes, and the records of its
// history and of the audit log that come of it.
func (c *Component) stepWrites(d *Doing) (changes map[string][]string, makes []string) {
	r, a := d.Res, d.Step
	changes = map[string][]string{}
	if a.Copy {
		makes = append(makes, r.Segment)
	} else {
		var attrs []string
		if a.To != "" && r.StateField != nil {
			attrs = append(attrs, r.StateField.Wire)
		}
		for _, q := range a.Ask {
			attrs = append(attrs, q.Wire())
		}
		for _, s := range a.Set {
			attrs = append(attrs, s.Wire())
		}
		if slices.Sort(attrs); len(attrs) > 0 {
			changes[r.Segment] = slices.Compact(attrs)
		}
	}
	if r.History != nil {
		makes = append(makes, r.History.Res.Segment)
	}
	if r.Audited && c.Audit != nil {
		makes = append(makes, c.Audit.Res.Segment)
	}
	slices.Sort(makes)
	return changes, slices.Compact(makes)
}

// stepStatus is StatusOf a step: also of one that copies its record, which has to be in one of the statuses it begins
// from as well.
func (c *Component) stepStatus(d *Doing) (table, column, wire string) {
	f := d.Res.StateField
	if f == nil || f.Column == "" {
		return "", "", ""
	}
	return d.Res.Root.Table, f.Column, f.Wire
}
