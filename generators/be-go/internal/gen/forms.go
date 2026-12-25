package gen

import (
	"fmt"
	"maps"
	"slices"

	"tmfoda/internal/ir"
)

// Form is a screen to fill in, made from records (docs/app-contract.md, 1.5).
type Form struct {
	Name               string
	Record             *Resource
	Who                *Ref
	Opens, Due, Closes *Field // may be nil
	Place              []*Ref
	Open, Filling      string // values of the status
	ToReview, ToRevise string // empty without Decision
	DoneStatus         string

	Definition struct {
		Res                                                 *Resource
		By                                                  *Ref   // from the record
		Drafts                                              *Field // nil: progress may always be kept
		Review                                              []Cond // none: never reviewed
		Instruction                                         *Field
		Sections, Fields, Options, Files, Rules, Conditions *Child

		From, To    string
		Needs       []Attr
		Ask         []Ask
		Set         []Set
		ReplaceBy   *Ref   // the definition in force with the same reference …
		ReplaceTo   string // … gets this status
		Activate    *Ref
		ActivateSet []Set
	}
	Round struct {
		Res                       *Resource
		Of, By                    *Ref
		Number                    *Field
		Code, Note, Hash          *Field // may be nil
		Started, Saved, Submitted *Field
		Copy                      []RoundCopy
	}
	Answer struct {
		Res          *Resource
		Of, By       *Ref
		Field, Value *Field
		Many         *Child
		ManyValue    *Field
		Hidden, At   *Field // may be nil
	}
	Photo     *FormPhoto     // nil: no photos
	Signature *FormSignature // nil: no signatures
	Decision  *FormDecision  // nil: nobody looks at what was sent
}

// FormPhoto is where the photos and files of an answer are kept.
type FormPhoto struct {
	Res         *Resource
	Of, By      *Ref
	Name, URL   *Field
	Type, Size  *Field // may be nil, as the others
	At, Removed *Field
}

// FormSignature is where a signature is kept.
type FormSignature struct {
	Res              *Resource
	Of, By           *Ref
	URL, At, Removed *Field
}

// FormDecision is what somebody else says about a round.
type FormDecision struct {
	Res             *Resource
	Of, By          *Ref
	What, Note      *Field
	At, Level       *Field // may be nil
	Approve, Revise string // values of What
	Fields          *Child // what has to be changed; may be nil
	FieldCode       *Field
	FieldNote       *Field
}

// RoundCopy keeps what a record said at the time it was sent.
type RoundCopy struct {
	To   *Field
	From *Path // from the record
}

// ActionNames are the actions a form gives its record.
func (f *Form) ActionNames() []string {
	if f.Decision == nil {
		return []string{"start", "fill", "submit"}
	}
	return []string{"start", "fill", "submit", "approve", "revise"}
}

// entries are the attributes the rules of a form read (docs/app-contract.md, 1.5).
var entries = map[string]map[string]string{
	"sections": {"code": TString, "name": TString},
	"fields": {"code": TString, "sectionCode": TString, "type": TString, "label": TString, "content": TString, "placeholder": TString,
		"required": TBool, "defaultValue": TString, "minValue": TString, "maxValue": TString, "unit": TString, "decimalPlaces": TInt,
		"format": TString, "minFiles": TInt, "maxFiles": TInt, "maxFileSizeKb": TInt},
	"options":    {"fieldCode": TString, "value": TString, "label": TString},
	"files":      {"fieldCode": TString, "mimeType": TString},
	"rules":      {"code": TString, "action": TString, "targetFieldCode": TString, "targetSectionCode": TString, "conjunction": TString},
	"conditions": {"ruleCode": TString, "triggerFieldCode": TString, "operator": TString, "value": TString, "valueTo": TString},
}

func (r *resolver) form(s *ir.FormSpec) error {
	f := &Form{Name: s.Name}
	var err error
	if f.Record, err = r.res("record", s.Record); err != nil {
		return err
	}
	st := s.Status
	if err := status("status", f.Record, st.Open, st.Filling, st.Review, st.Revise, st.Done); err != nil {
		return err
	}
	if !f.Record.StateField.Managed {
		return fmt.Errorf("status: %s has to be managed: true", f.Record.StateField.Wire)
	}
	f.Open, f.Filling, f.ToReview, f.ToRevise, f.DoneStatus = st.Open, st.Filling, st.Review, st.Revise, st.Done
	g := &getter{r: r, m: f.Record.Root}
	f.Who = g.ref("who", s.Who, nil)
	f.Opens, f.Due, f.Closes = g.field("opens", s.Opens, TTime), g.field("due", s.Due, TTime), g.field("closes", s.Closes, TTime)
	for _, p := range s.Place {
		f.Place = append(f.Place, g.ref("place", p, nil))
	}
	if g.fail != nil {
		return g.fail
	}
	if err := r.definition(f, s); err != nil {
		return fmt.Errorf("definition.%w", err)
	}

	// rounds, answers and what hangs on them
	if f.Round.Res, err = r.res("round.resource", s.Round.Resource); err != nil {
		return err
	}
	g = &getter{r: r, m: f.Round.Res.Root}
	f.Round.Of, f.Round.By = g.ref("round.of", s.Round.Of, f.Record), g.ref("round.by", s.Round.By, nil)
	f.Round.Number = g.field("round.number", s.Round.Number, TInt)
	f.Round.Code, f.Round.Note, f.Round.Hash = g.field("round.code", s.Round.Code, TString), g.field("round.note", s.Round.Note, TString), g.field("round.hash", s.Round.Hash, TString)
	f.Round.Started, f.Round.Saved = g.field("round.started", s.Round.Started, TTime), g.field("round.saved", s.Round.Saved, TTime)
	f.Round.Submitted = g.field("round.submitted", s.Round.Submitted, TTime)
	record := &getter{r: r, m: f.Record.Root, err: &g.fail}
	for _, to := range slices.Sorted(maps.Keys(s.Round.Copy)) {
		c := RoundCopy{To: g.field("round.copy", to, TString), From: record.path("round.copy."+to, s.Round.Copy[to])}
		if c.From != nil && c.From.Field == nil {
			return fmt.Errorf("round.copy.%s: %s does not end at a field", to, s.Round.Copy[to])
		}
		f.Round.Copy = append(f.Round.Copy, c)
	}
	if g.fail != nil {
		return g.fail
	}

	if f.Answer.Res, err = r.res("answer.resource", s.Answer.Resource); err != nil {
		return err
	}
	g = &getter{r: r, m: f.Answer.Res.Root}
	f.Answer.Of, f.Answer.By = g.ref("answer.of", s.Answer.Of, f.Round.Res), g.ref("answer.by", s.Answer.By, nil)
	f.Answer.Field, f.Answer.Value = g.field("answer.field", s.Answer.Field, TString), g.field("answer.value", s.Answer.Value, TString)
	f.Answer.Hidden, f.Answer.At = g.field("answer.hidden", s.Answer.Hidden, TBool), g.field("answer.at", s.Answer.At, TTime)
	if f.Answer.Many = g.list("answer.many.list", s.Answer.Many.List); f.Answer.Many != nil {
		f.Answer.ManyValue = (&getter{r: r, m: f.Answer.Many.Model, err: &g.fail}).field("answer.many.value", s.Answer.Many.Value, TString)
	}
	if g.fail != nil {
		return g.fail
	}

	if p := s.Photo; p != nil {
		res, err := r.res("photo.resource", p.Resource)
		if err != nil {
			return err
		}
		g := &getter{r: r, m: res.Root}
		f.Photo = &FormPhoto{Res: res, Of: g.ref("photo.of", p.Of, f.Answer.Res), By: g.ref("photo.by", p.By, nil),
			Name: g.field("photo.name", p.Name, TString), URL: g.field("photo.url", p.URL, TString), Type: g.field("photo.type", p.Type, TString),
			Size: g.field("photo.size", p.Size, TInt), At: g.field("photo.at", p.At, TTime), Removed: g.field("photo.removed", p.Removed, TTime)}
		if g.fail != nil {
			return g.fail
		}
		r.c.addPart(PartFiles)
	}
	if p := s.Signature; p != nil {
		res, err := r.res("signature.resource", p.Resource)
		if err != nil {
			return err
		}
		g := &getter{r: r, m: res.Root}
		f.Signature = &FormSignature{Res: res, Of: g.ref("signature.of", p.Of, f.Answer.Res), By: g.ref("signature.by", p.By, nil),
			URL: g.field("signature.url", p.URL, TString), At: g.field("signature.at", p.At, TTime), Removed: g.field("signature.removed", p.Removed, TTime)}
		if g.fail != nil {
			return g.fail
		}
		r.c.addPart(PartFiles)
	}
	if err := r.decision(f, s); err != nil {
		return err
	}
	r.c.Forms = append(r.c.Forms, f)
	r.c.addPart(PartForms)
	return nil
}

func (r *resolver) definition(f *Form, s *ir.FormSpec) error {
	d, o := s.Definition, &f.Definition
	var err error
	if o.Res, err = r.res("resource", d.Resource); err != nil {
		return err
	}
	m := o.Res.Root
	if o.By, err = r.ref("by", f.Record.Root, d.By, o.Res); err != nil {
		return err
	}
	g := &getter{r: r, m: m}
	o.Drafts, o.Instruction = g.field("drafts", d.Drafts, TBool), g.field("instruction", d.Instruction, TString)
	l := d.Lists
	for _, x := range []struct {
		to         **Child
		kind, name string
	}{{&o.Sections, "sections", l.Sections}, {&o.Fields, "fields", l.Fields}, {&o.Options, "options", l.Options},
		{&o.Files, "files", l.Files}, {&o.Rules, "rules", l.Rules}, {&o.Conditions, "conditions", l.Conditions}} {
		ch := g.list("lists."+x.kind, x.name)
		if ch == nil {
			return g.fail
		}
		*x.to = ch
		for _, name := range slices.Sorted(maps.Keys(entries[x.kind])) {
			if a := ch.Model.WireField(name); a == nil || a.Base != entries[x.kind][name] {
				return fmt.Errorf("lists.%s: the entries of %s need %s (%s)", x.kind, x.name, name, entries[x.kind][name])
			}
		}
	}
	if o.Review, err = r.conditions("review", m, d.Review); err != nil {
		return err
	}

	p := d.Publish
	if err := status("publish", o.Res, p.From, p.To); err != nil {
		return err
	}
	if !o.Res.StateField.Managed {
		return fmt.Errorf("publish: %s has to be managed: true", o.Res.StateField.Wire)
	}
	o.From, o.To = p.From, p.To
	for _, n := range p.Needs {
		o.Needs = append(o.Needs, g.attr("publish.needs", n))
	}
	if g.fail != nil {
		return g.fail
	}
	if o.Ask, err = r.asks("publish.ask", m, p.Ask); err != nil {
		return err
	}
	if o.Set, err = r.sets("publish.set", m, p.Set); err != nil {
		return err
	}
	if x := p.Replaces; x != nil {
		if err := status("publish.replaces.to", o.Res, x.To); err != nil {
			return err
		}
		o.ReplaceTo = x.To
		if o.ReplaceBy, err = r.ref("publish.replaces.by", m, x.By, nil); err != nil {
			return err
		}
	}
	if x := p.Activates; x != nil {
		if o.Activate, err = r.ref("publish.activates.ref", m, x.Ref, nil); err != nil {
			return err
		}
		if o.ActivateSet, err = r.sets("publish.activates.set", o.Activate.Model, x.Set); err != nil {
			return err
		}
	}
	return nil
}

func (r *resolver) decision(f *Form, s *ir.FormSpec) error {
	d := s.Decision
	if d == nil {
		if len(f.Definition.Review) > 0 {
			return fmt.Errorf("definition.review: it needs decision")
		}
		return nil
	}
	if f.ToReview == "" || f.ToRevise == "" {
		return fmt.Errorf("status: decision needs review and revise")
	}
	res, err := r.res("decision.resource", d.Resource)
	if err != nil {
		return err
	}
	g := &getter{r: r, m: res.Root}
	f.Decision = &FormDecision{Res: res, Of: g.ref("decision.of", d.Of, f.Round.Res), By: g.ref("decision.by", d.By, nil), What: g.field("decision.what", d.What, TString),
		Note: g.field("decision.note", d.Note, TString), At: g.field("decision.at", d.At, TTime), Level: g.field("decision.level", d.Level, TInt),
		Approve: d.Approve, Revise: d.Revise}
	if x := d.Fields; x != nil {
		if f.Decision.Fields = g.list("decision.fields.list", x.List); f.Decision.Fields != nil {
			e := &getter{r: r, m: f.Decision.Fields.Model, err: &g.fail}
			f.Decision.FieldCode, f.Decision.FieldNote = e.field("decision.fields.code", x.Code, TString), e.field("decision.fields.note", x.Note, TString)
		}
	}
	if g.fail != nil {
		return g.fail
	}
	for _, v := range []string{d.Approve, d.Revise} {
		if e := f.Decision.What.Enum; len(e) > 0 && !slices.Contains(e, v) {
			return fmt.Errorf("decision: %q is no %s", v, d.What)
		}
	}
	return nil
}
