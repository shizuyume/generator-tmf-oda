package gen

import (
	"fmt"
	"maps"
	"slices"
	"strconv"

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
	Release            *Release  // nil: work stays with whoever has it
	Expires            *Expires  // nil: work that is late for ever stays as it is
	Checkers           *Checkers // nil: work is planned whether or not somebody can check it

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

// Release is when work goes back to nobody, for somebody else to be asked.
type Release struct {
	Reason string // for the history and the audit log
	Moved  *Work  // where people work, if it also counts that they no longer do; may be nil
}

// Expires is what becomes of work whose time is over before it was ever sent.
type Expires struct {
	To     string // the status
	Reason string // for the history and the audit log
}

// Checkers says that work somebody has to check is only planned where somebody else can.
type Checkers struct {
	Plan *Plan // may be nil
}

// Plan is a record that plans work: with the definition in force of Of, at Place.
type Plan struct {
	Res       *Resource
	Of, Place *Ref
	Until     *Field // may be nil
}

// Undone are the statuses of work that has still to be done, or done again.
func (f *Form) Undone() []string {
	out := []string{f.Open, f.Filling}
	if f.ToRevise != "" {
		out = append(out, f.ToRevise)
	}
	return out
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

// Sent is what has to be true, in SQL, before others than the person who fills in a form see
// a record of r: an answer and its files are for them once the round has been sent. "" = r
// keeps nothing of the kind.
func (c *Component) Sent(r *Resource) string {
	for _, f := range c.Forms {
		path := &Path{Hops: []Hop{{Table: f.Answer.Res.Root.Table, Column: f.Answer.Of.FK.Column}}}
		switch {
		case r == f.Answer.Res:
		case f.Photo != nil && r == f.Photo.Res:
			path.Hops = slices.Insert(path.Hops, 0, Hop{Table: r.Root.Table, Column: f.Photo.Of.FK.Column})
		case f.Signature != nil && r == f.Signature.Res:
			path.Hops = slices.Insert(path.Hops, 0, Hop{Table: r.Root.Table, Column: f.Signature.Of.FK.Column})
		default:
			continue
		}
		return path.in(`(SELECT "id" FROM ` + ident(f.Round.Res.Root.Table) + " WHERE " + ident(f.Round.Submitted.Column) + " IS NOT NULL)")
	}
	return ""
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
	if f.Who == nil {
		return g.fail
	}
	people := r.c.ResourceOf(f.Who.Model)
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
	if err := needs("round.started", s.Round.Started, "round.saved", s.Round.Saved, "answer.by", s.Answer.By); err != nil {
		return err
	}
	if f.Round.Res, err = r.res("round.resource", s.Round.Resource); err != nil {
		return err
	}
	g = &getter{r: r, m: f.Round.Res.Root}
	f.Round.Of, f.Round.By = g.ref("round.of", s.Round.Of, f.Record), g.ref("round.by", s.Round.By, people)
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
	f.Answer.Of, f.Answer.By = g.ref("answer.of", s.Answer.Of, f.Round.Res), g.ref("answer.by", s.Answer.By, people)
	f.Answer.Field, f.Answer.Value = g.field("answer.field", s.Answer.Field, TString), g.field("answer.value", s.Answer.Value, TString)
	f.Answer.Hidden, f.Answer.At = g.field("answer.hidden", s.Answer.Hidden, TBool), g.field("answer.at", s.Answer.At, TTime)
	if f.Answer.Many = g.list("answer.many.list", s.Answer.Many.List); f.Answer.Many != nil {
		f.Answer.ManyValue = (&getter{r: r, m: f.Answer.Many.Model, err: &g.fail}).field("answer.many.value", s.Answer.Many.Value, TString)
	}
	if g.fail != nil {
		return g.fail
	}

	if p := s.Photo; p != nil {
		if err := needs("photo.at", p.At, "photo.removed", p.Removed, "photo.by", p.By); err != nil {
			return err
		}
		res, err := r.res("photo.resource", p.Resource)
		if err != nil {
			return err
		}
		g := &getter{r: r, m: res.Root}
		f.Photo = &FormPhoto{Res: res, Of: g.ref("photo.of", p.Of, f.Answer.Res), By: g.ref("photo.by", p.By, people),
			Name: g.field("photo.name", p.Name, TString), URL: g.field("photo.url", p.URL, TString), Type: g.field("photo.type", p.Type, TString),
			Size: g.field("photo.size", p.Size, TInt), At: g.field("photo.at", p.At, TTime), Removed: g.field("photo.removed", p.Removed, TTime)}
		if g.fail != nil {
			return g.fail
		}
		r.c.addPart(PartFiles)
	}
	if p := s.Signature; p != nil {
		if err := needs("signature.at", p.At, "signature.removed", p.Removed, "signature.by", p.By); err != nil {
			return err
		}
		res, err := r.res("signature.resource", p.Resource)
		if err != nil {
			return err
		}
		g := &getter{r: r, m: res.Root}
		f.Signature = &FormSignature{Res: res, Of: g.ref("signature.of", p.Of, f.Answer.Res), By: g.ref("signature.by", p.By, people),
			URL: g.field("signature.url", p.URL, TString), At: g.field("signature.at", p.At, TTime), Removed: g.field("signature.removed", p.Removed, TTime)}
		if g.fail != nil {
			return g.fail
		}
		r.c.addPart(PartFiles)
	}
	if err := r.decision(f, s, people); err != nil {
		return err
	}
	if err := r.sound(f); err != nil {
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

func (r *resolver) decision(f *Form, s *ir.FormSpec, people *Resource) error {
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
	f.Decision = &FormDecision{Res: res, Of: g.ref("decision.of", d.Of, f.Round.Res), By: g.ref("decision.by", d.By, people), What: g.field("decision.what", d.What, TString),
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

// needs refuses to go on without some attributes, given as where and name in turn.
func needs(pairs ...string) error {
	for i := 0; i < len(pairs); i += 2 {
		if pairs[i+1] == "" {
			return fmt.Errorf("%s: it is needed", pairs[i])
		}
	}
	return nil
}

// sound looks at how the parts of a form go together. What it refuses would only come out
// when somebody fills in the form, and cannot send it.
func (r *resolver) sound(f *Form) error {
	d := &f.Definition
	if !d.By.Required {
		return fmt.Errorf("definition.by: %s has to be required: true", d.By.Wire)
	}
	if !slices.ContainsFunc(d.By.Where, func(c Cond) bool { return c.Field == d.Res.StateField && c.Value == d.To }) {
		r.c.Warnings = append(r.c.Warnings, fmt.Sprintf("forms.%s: %s.%s can be a form that still changes; where: { %s: %s } keeps that from happening",
			f.Name, f.Record.Name, d.By.Wire, d.Res.StateField.Wire, d.To))
	}

	// nobody else writes what is filled in, and there has to be room for all of it
	type writes struct {
		where string
		res   *Resource
	}
	type room struct {
		where string
		in    *Field
		most  int // characters; 0 = any number
	}
	code, address, called := d.Fields.Model.WireField("code").MaxLength(), len("/"+r.c.BasePath+"/file/")+36, 100 // an id
	if name := f.Record.Root.WireField("name"); name != nil {
		called = name.MaxLength()
	}
	if called > 0 {
		called += len("-999999")
	}
	written := []writes{{"round", f.Round.Res}, {"answer", f.Answer.Res}}
	rooms := []room{{"round.code", f.Round.Code, called}, {"round.hash", f.Round.Hash, 64}, {"answer.field", f.Answer.Field, code},
		{"answer.many.value", f.Answer.ManyValue, d.Options.Model.WireField("value").MaxLength()}}
	for _, c := range f.Round.Copy {
		rooms = append(rooms, room{"round.copy." + c.To.Wire, c.To, c.From.Field.MaxLength()})
	}
	if p := f.Photo; p != nil {
		written = append(written, writes{"photo", p.Res})
		rooms = append(rooms, room{"photo.name", p.Name, 220}, room{"photo.url", p.URL, address}, room{"photo.type", p.Type, d.Files.Model.WireField("mimeType").MaxLength()})
	}
	if p := f.Signature; p != nil {
		written = append(written, writes{"signature", p.Res})
		rooms = append(rooms, room{"signature.url", p.URL, address})
	}
	if x := f.Decision; x != nil {
		written = append(written, writes{"decision", x.Res})
		rooms = append(rooms, room{"decision.fields.code", x.FieldCode, code})
	}
	for _, x := range written {
		if x.res.Ops.Create || x.res.Ops.Update || x.res.Ops.Delete {
			return fmt.Errorf("%s.resource: only the form writes %s, so its operations can be list and retrieve", x.where, x.res.Name)
		}
	}
	for _, x := range rooms {
		if x.in == nil || x.in.MaxLength() == 0 || x.most > 0 && x.most <= x.in.MaxLength() {
			continue
		}
		most := "any number"
		if x.most > 0 {
			most = strconv.Itoa(x.most)
		}
		return fmt.Errorf("%s: %s has room for %d characters, but there can be %s", x.where, x.in.Wire, x.in.MaxLength(), most)
	}
	return nil
}
