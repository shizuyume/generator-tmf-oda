package gen

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
	"time"

	"tmfoda/internal/effect"
	"tmfoda/internal/ir"
)

// PartActions are actions with what follows from them (package effect).
const PartActions = "actions"

// Behavior is what a behavior file says about a TMF API, with every name in it looked up.
type Behavior struct {
	Title     ir.Text
	Actions   []*Doing
	Resources []*effect.Resource // those the actions need, by name
	// Words are what the refusals of the engine itself mean, in the language of the application.
	Words map[string]string
	// Nobody is what whoever acts is called when that is no person.
	Nobody string
}

// Doing is an action of a behavior.
type Doing struct {
	*effect.Action
	Spec    *ir.BehaviorAction // nil: nobody has written it, the POST of the spec just needs first values
	Res     *Resource          // whose records it is about
	About   *Resource          // where people find it
	Inverse *Doing             // the action that takes it back
	Emits   []string           // the events that can come of it
	Moves   []Move             // of other records
	// Step is the step of a domain it is (steps.go): the code of its resource carries it out, not the engine. nil = an
	// action of a behavior.
	Step *Action
	// Untried: a step that asks for something and has no example, so the test of every action leaves it out.
	Untried bool
}

// OnRecord reports whether an action is done to a record that is there: one that changes it, and a step that copies it.
func (d *Doing) OnRecord() bool { return !d.Creates || d.Step != nil }

// Move is a change of a status that an action makes.
type Move struct {
	Res      *Resource
	From, To string
}

// behaving looks the names of a behavior up.
type behaving struct {
	c      *Component
	b      *ir.Behavior
	lang   string
	byName map[string]*Resource
	needed map[string]bool     // resources the engine has to know
	sent   map[string][]string // what the spec wants whoever makes a record to send, by resource
	errs   []error
}

// applyBehavior takes over what a behavior file says. What it cannot mean is refused, all of it
// at once, each with its place in the file.
func (c *Component) applyBehavior(doc *ir.Document) error {
	b := doc.Behavior
	if b == nil {
		return nil
	}
	w := &behaving{c: c, b: b, lang: "en", byName: map[string]*Resource{}, needed: map[string]bool{}, sent: map[string][]string{}}
	for _, r := range doc.IR.Resources {
		if r.CreateShape != nil {
			w.sent[r.Name] = r.CreateShape.Required
		}
	}
	if doc.Solution != nil {
		w.lang = cmp.Or(doc.Solution.Language, w.lang)
		c.TimeZone = cmp.Or(c.TimeZone, doc.Solution.TimeZone)
	}
	for _, r := range c.Resources {
		w.byName[r.Name] = r
	}
	out := &Behavior{Title: b.Title, Words: refusals[w.lang], Nobody: nobody[w.lang]}
	if out.Words == nil {
		out.Words, out.Nobody = refusals["en"], nobody["en"]
	}
	c.Behavior = out
	for i := range b.Resources { // the statuses first: actions of one resource move records of others
		r := &b.Resources[i]
		w.status(r)
	}
	for i := range b.Resources {
		r := &b.Resources[i]
		w.fields(r)
		for j := range r.Actions {
			if d := w.action(r, &r.Actions[j]); d != nil {
				out.Actions = append(out.Actions, d)
			}
		}
	}
	for i := range b.Resources {
		w.plainPost(out, &b.Resources[i])
	}
	w.inverses(out)
	w.tried(out)
	for _, r := range c.Resources {
		if w.needed[r.Name] {
			out.Resources = append(out.Resources, w.resource(r))
		}
	}
	slices.SortFunc(out.Resources, func(a, b *effect.Resource) int { return strings.Compare(a.Name, b.Name) })
	if len(out.Actions) > 0 {
		c.addPart(PartActions)
		c.addPart(PartJournal)
		c.addPart(PartNumbers)
	}
	if err := errors.Join(w.errs...); err != nil {
		return err
	}
	return c.examples(b)
}

// examples takes over the records a behavior has as examples: they are of use to people, those of
// the spec refer to records nobody has.
func (c *Component) examples(b *ir.Behavior) error {
	for _, r := range c.Resources {
		said := b.Resource(r.Name)
		if said == nil || len(said.Examples) == 0 {
			continue
		}
		r.Seeds = nil
		for i, example := range said.Examples {
			var text bytes.Buffer
			if err := json.Compact(&text, example); err != nil {
				return fmt.Errorf("%s.examples.%d: %w", r.Name, i+1, err)
			}
			r.Seeds = append(r.Seeds, text.String())
		}
	}
	return nil
}

func (w *behaving) wrong(where, format string, a ...any) {
	w.errs = append(w.errs, fmt.Errorf("%s: %s", where, fmt.Sprintf(format, a...)))
}

// say is a text in the language of the application, or else in any it was written in.
func (w *behaving) say(t ir.Text) string {
	if s := t.In(w.lang); s != "" {
		return s
	}
	for _, l := range t.Languages() {
		return t[l]
	}
	return ""
}

func (w *behaving) spot(where string, r *Resource, place string) *Spot {
	if place == "id" {
		return &Spot{Place: place, In: r.Root, Field: r.Root.FieldByRole(RolePK)}
	}
	s, err := r.Root.Spot(place)
	if err != nil {
		w.wrong(where, "%v", err)
		return nil
	}
	return s
}

// status takes over where a record says how far it is, when the spec has another name for it.
func (w *behaving) status(r *ir.BehaviorResource) {
	res := w.byName[r.Name]
	if res == nil {
		w.wrong(r.Name, "there is no such resource")
		return
	}
	if r.Status == "" {
		return
	}
	s := w.spot(r.Name+".status", res, r.Status)
	if s == nil {
		return
	}
	if s.Field == nil || s.In != res.Root || s.Field.Base != TString {
		w.wrong(r.Name+".status", "%s is no text of the record itself", r.Status)
		return
	}
	res.StateField = s.Field
}

var numbered = regexp.MustCompile(`^[A-Za-z0-9._~{}-]+$`)

// fields checks what is said about attributes.
func (w *behaving) fields(r *ir.BehaviorResource) {
	res := w.byName[r.Name]
	if res == nil {
		return
	}
	short := map[string]bool{}
	for _, f := range r.Fields {
		where := r.Name + "." + f.Name
		s := w.spot(where, res, f.Place())
		if s == nil {
			continue
		}
		if f.At != "" {
			if _, err := res.Root.Spot(f.Name); err == nil {
				w.wrong(where, "the spec has an attribute of this name; a short name has to be another one")
			}
		}
		if short[f.Name] {
			w.wrong(where, "appears twice")
		}
		short[f.Name] = true
		w.field(where, res, s, f)
	}
	for _, name := range r.Called {
		i := slices.IndexFunc(r.Fields, func(f ir.BehaviorField) bool { return f.Name == name })
		switch {
		case i < 0:
			w.spot(r.Name+".called", res, name)
		case r.Fields[i].Personal:
			w.wrong(r.Name+".called", "%s is personal, and what a record is called is seen by everybody who sees a process", name)
		}
	}
}

func (w *behaving) field(where string, res *Resource, s *Spot, f ir.BehaviorField) {
	for v := range f.Labels {
		if s.Field != nil && len(s.Field.Enum) > 0 && !slices.Contains(s.Field.Enum, v) {
			w.wrong(where+".labels", "%q is none of %s", v, strings.Join(s.Field.Enum, ", "))
		}
	}
	if f.Initial != nil {
		w.value(where+".initial", s, *f.Initial, scoped{res: res})
	}
	if f.Managed && slices.Contains(w.sent[res.Name], f.Place()) {
		w.wrong(where, "the spec wants whoever makes a record to send it, so it cannot be managed")
	}
	if f.AutoNumber == "" {
		return
	}
	switch {
	case s.Field == nil || s.Field.Kind() != KindText:
		w.wrong(where, "autoNumber needs a text")
	case s.Field.Role == RolePK && !numbered.MatchString(f.AutoNumber):
		w.wrong(where, "%q cannot be an id: it becomes part of an address", f.AutoNumber)
	}
}

// ── actions ──

// refusals are those of the engine itself (package effect), and what they mean.
var refusals = map[string]map[string]string{
	"en": {
		effect.RefuseStatus: "Not possible in the state it is in now", effect.RefuseMissing: "A record this needs is not there any more",
		effect.RefuseLimit: "The amount would go beyond what is allowed", effect.RefuseUnit: "The units do not go together",
		effect.RefuseAmount: "There is no amount, or it is less than nothing", effect.RefuseChanged: "It has been changed since, so it cannot be taken back",
		effect.RefuseUnclear: "It cannot be told whether the rule for this holds",
	},
	"id": {
		effect.RefuseStatus: "Tidak bisa pada statusnya sekarang", effect.RefuseMissing: "Data yang dibutuhkan sudah tidak ada",
		effect.RefuseLimit: "Jumlahnya melewati batas", effect.RefuseUnit: "Satuannya berbeda",
		effect.RefuseAmount: "Jumlahnya kosong atau kurang dari nol", effect.RefuseChanged: "Sudah diubah sejak itu, jadi tidak bisa dibatalkan",
		effect.RefuseUnclear: "Syaratnya tidak bisa dinilai",
	},
}

var nobody = map[string]string{"en": "Automatic", "id": "Otomatis"}

// scoped is where the paths of a value lead: to the record, a row of it, or another record.
type scoped struct {
	res    *Resource
	ask    []ir.BehaviorAsk
	reason bool
	item   *Model
	record *Resource            // the one an effect is about
	made   map[string]*Resource // by the names effects have given
}

func (w *behaving) action(r *ir.BehaviorResource, a *ir.BehaviorAction) *Doing {
	res := w.byName[r.Name]
	if res == nil {
		return nil
	}
	where := r.Name + "." + a.Name
	d := &Doing{Spec: a, Res: res, About: res, Action: &effect.Action{Name: a.Name, Resource: res.Name, Creates: a.Creates(), From: a.From, To: a.To, Refusals: map[string]string{}}}
	if a.About != "" {
		if d.About = w.byName[a.About]; d.About == nil {
			w.wrong(where+".about", "there is no resource %s", a.About)
			return nil
		}
	}
	d.Full = w.c.Package + "." + d.About.Camel() + "." + a.Name
	d.Address = d.Creates && !res.Ops.Create
	w.needed[res.Name] = true
	for _, status := range append(slices.Clone(a.From), a.To) {
		w.isStatus(where, res, status)
	}
	s := scoped{res: res, ask: a.Ask, reason: a.Reason != nil, made: map[string]*Resource{}}
	w.asks(where, d, a)
	d.Set = w.puts(where+".set", res.Root, a.Set, s)
	for _, place := range slices.Sorted(maps.Keys(a.Send)) {
		if sp := w.spot(where+".send", res, place); sp != nil {
			w.value(where+".send."+place, sp, a.Send[place], s)
		}
	}
	if f := a.Failed; f != nil {
		w.isStatus(where+".failed", res, f.To)
		d.Failed = &effect.Failed{To: f.To, Set: w.puts(where+".failed.set", res.Root, f.Set, s)}
	}
	for i := range a.Effects {
		if e := w.effect(fmt.Sprintf("%s.effects.%d", where, i+1), d, &a.Effects[i], &s); e != nil {
			d.Effects = append(d.Effects, *e)
		}
	}
	for code, words := range a.Refusals {
		d.Refusals[code] = w.say(words)
	}
	w.codes(where, d)
	d.On = w.on(d)
	d.Emits = w.emits(d)
	return d
}

// isStatus checks that a record can be in a state.
func (w *behaving) isStatus(where string, res *Resource, status string) {
	if status == "" {
		return
	}
	f := res.StateField
	if f == nil {
		w.wrong(where, "%s has no status; say which attribute it is (status)", res.Name)
		return
	}
	if len(f.Enum) > 0 && !slices.Contains(f.Enum, status) {
		w.wrong(where, "%q is none of %s", status, strings.Join(f.Enum, ", "))
	}
}

// asks takes over what whoever acts has to say.
func (w *behaving) asks(where string, d *Doing, a *ir.BehaviorAction) {
	seen := map[string]bool{}
	for _, q := range a.Ask {
		if seen[q.Name] || q.Name == "record" || q.Name == "reason" && a.Reason != nil {
			w.wrong(where+".ask."+q.Name, "appears twice, or is a name the service needs")
		}
		seen[q.Name] = true
		d.Ask = append(d.Ask, w.ask(where+".ask."+q.Name, d, d.Res.Root, q, d.Creates && !d.Address))
	}
	if a.Reason != nil {
		q := effect.Ask{Name: "reason", Type: KindText, Required: !a.Reason.Optional, Length: 1000}
		if seen["reason"] {
			return
		}
		d.Ask = append(d.Ask, q)
	}
}

func (w *behaving) ask(where string, d *Doing, m *Model, q ir.BehaviorAsk, ofSpec bool) effect.Ask {
	out := effect.Ask{Name: q.Name, Type: q.Type, Required: !q.Optional, Length: q.MaxLength}
	if q.Min != nil {
		out.Min = q.Min.String()
	}
	if q.Max != nil {
		out.Max = q.Max.String()
	}
	if q.Type != "" { // it goes into no record
		if ofSpec {
			w.wrong(where, "a client of the spec knows nothing of it, and this is the POST of the spec")
		}
		if q.At != "" || len(q.Of) > 0 {
			w.wrong(where, "type is for what goes into no record; at and of are for what does")
		}
		return out
	}
	s, err := m.Spot(q.Place())
	if err != nil {
		w.wrong(where, "%v", err)
		return out
	}
	out.At, out.Type = q.Place(), s.Kind()
	if (s.Kind() == KindList) != (len(q.Of) > 0) {
		w.wrong(where, "of says what is asked for each row, so it goes with a list and with nothing else")
		return out
	}
	if s.Kind() == KindObject {
		w.wrong(where, "%s has parts; ask for those", q.Place())
	}
	if len(q.With) > 0 && s.Kind() != KindReference {
		w.wrong(where, "with is for references")
	}
	for _, of := range q.Of {
		out.Of = append(out.Of, w.ask(where+"."+of.Name, d, s.List.Model, of, ofSpec))
	}
	return out
}

// puts takes over what is written into a record of the model m.
func (w *behaving) puts(where string, m *Model, set map[string]ir.Value, s scoped) []effect.Put {
	var out []effect.Put
	for _, place := range slices.Sorted(maps.Keys(set)) {
		spot, err := m.Spot(place)
		if err != nil {
			w.wrong(where, "%v", err)
			continue
		}
		out = append(out, effect.Put{At: place, Value: w.value(where+"."+place, spot, set[place], s)})
	}
	return out
}

// value takes over a value, and checks that it can be written where it goes. to = nil: anything.
func (w *behaving) value(where string, to *Spot, v ir.Value, s scoped) effect.Value {
	kinds := map[string]string{ir.ValueIs: effect.Is, ir.ValueNow: effect.Now, ir.ValueMe: effect.Me, ir.ValueNull: effect.Null,
		ir.ValueFrom: effect.From, ir.ValueSame: effect.Same, ir.ValueNumber: effect.Count}
	out := effect.Value{Kind: kinds[v.Kind], Is: v.Is, Path: v.From}
	if v.Or != nil {
		or := w.value(where, to, *v.Or, s)
		out.Or = &or
	}
	if to == nil {
		return out
	}
	kind := to.Kind()
	switch v.Kind {
	case ir.ValueNow:
		if kind != KindDatetime {
			w.wrong(where, "now is a time, and this is a %s", kind)
		}
	case ir.ValueMe:
		if out.Reference = kind == KindReference; !out.Reference && kind != KindText {
			w.wrong(where, "me is a person, and this is a %s", kind)
		}
	case ir.ValueIs:
		w.literal(where, to, v.Is)
	case ir.ValueNumber:
		if kind != KindText && kind != KindInteger {
			w.wrong(where, "{n} is the number of a row, and this is a %s", kind)
		}
	case ir.ValueFrom, ir.ValueSame:
		from := w.path(where, v.From, s)
		if from != "" && !goes(from, kind) {
			w.wrong(where, "%s is a %s, and this is a %s", v.From, from, kind)
		}
	}
	if kind == KindReference && (v.Kind == ir.ValueFrom || v.Kind == ir.ValueMe) {
		out.With = w.typeOf(to)
	}
	return out
}

// typeOf is the @type a reference has to say where the spec has one.
func (w *behaving) typeOf(to *Spot) map[string]any {
	m := to.Model()
	if to.Ref != nil && to.Ref.Resource || m == nil || m.FieldByRole(RoleType) == nil || w.c.VersionMajor < 5 || !strings.HasSuffix(m.Class, "Ref") {
		return nil
	}
	return map[string]any{"@type": m.Class}
}

// goes reports whether a value of one kind can be written where another one belongs.
func goes(from, to string) bool {
	if from == to || from == KindAny || to == KindAny {
		return true
	}
	texts := []string{KindText, KindChoice, KindDate, KindDatetime, KindTime}
	return to == KindText && slices.Contains(texts, from) || to == KindNumber && from == KindInteger
}

// literal checks a value as it is written in the file.
func (w *behaving) literal(where string, to *Spot, v any) {
	kind := to.Kind()
	fits := false
	switch x := v.(type) {
	case string:
		switch kind {
		case KindChoice:
			if !slices.Contains(to.Field.Enum, x) {
				w.wrong(where, "%q is none of %s", x, strings.Join(to.Field.Enum, ", "))
			}
			return
		case KindDatetime:
			_, err := time.Parse(time.RFC3339, x)
			fits = err == nil
		default:
			fits = kind == KindText || kind == KindAny
			if n := 0; to.Field != nil {
				if n = to.Field.MaxLength(); n > 0 && len([]rune(x)) > n {
					w.wrong(where, "%q is longer than the %d characters there is room for", x, n)
				}
			}
		}
	case bool:
		fits = kind == KindBoolean || kind == KindAny
	case json.Number:
		_, err := x.Int64()
		fits = kind == KindNumber || kind == KindAny || kind == KindInteger && err == nil
	}
	if !fits {
		w.wrong(where, "%v does not fit a %s", v, kind)
	}
}

// path looks up where a path leads, and says what kind of value is there; "" = nowhere, which has
// been reported.
func (w *behaving) path(where, path string, s scoped) string {
	root, rest, deep := strings.Cut(path, ".")
	in := func(m *Model, what string) string {
		if m == nil {
			w.wrong(where, "there is no %s here", what)
			return ""
		}
		if !deep {
			return KindReference
		}
		if rest == "id" {
			return KindText
		}
		spot, err := m.Spot(rest)
		if err != nil {
			w.wrong(where, "%v", err)
			return ""
		}
		return spot.Kind()
	}
	switch root {
	case "ask":
		return w.answer(where, rest, s)
	case "item":
		if s.item != nil || !s.res.Root.hasItem() {
			return in(s.item, "item; that is a row of each")
		}
	case "record":
		if s.record != nil {
			return in(s.record.Root, "record")
		}
	case "this":
		return in(s.res.Root, "this")
	}
	if r := s.made[root]; r != nil {
		return in(r.Root, root)
	}
	if spot := w.spot(where, s.res, path); spot != nil {
		return spot.Kind()
	}
	return ""
}

// hasItem reports whether a record has an attribute item itself: outside of each, that is what item means.
func (m *Model) hasItem() bool {
	_, err := m.Spot("item")
	return err == nil
}

// answer is the kind of something that is asked for.
func (w *behaving) answer(where, path string, s scoped) string {
	name, rest, deep := strings.Cut(path, ".")
	if name == "reason" && s.reason && !deep {
		return KindText
	}
	i := slices.IndexFunc(s.ask, func(q ir.BehaviorAsk) bool { return q.Name == name })
	if i < 0 {
		w.wrong(where, "nobody is asked for %s", name)
		return ""
	}
	q := s.ask[i]
	if q.Type != "" {
		return q.Type
	}
	place := q.Place()
	if deep {
		place += "." + rest
	}
	if spot := w.spot(where, s.res, place); spot != nil {
		return spot.Kind()
	}
	return ""
}

// codes checks the refusals: those an effect names have words, and no words are left over.
func (w *behaving) codes(where string, d *Doing) {
	used := map[string]bool{}
	for i, e := range d.Effects {
		for _, code := range []string{e.None, e.Refuse} {
			if code == "" {
				continue
			}
			used[code] = true
			if d.Refusals[code] == "" && refusals["en"][code] == "" {
				w.wrong(fmt.Sprintf("%s.effects.%d", where, i+1), "%s has no words in refusals", code)
			}
		}
	}
	for code := range d.Refusals {
		if !used[code] && refusals["en"][code] == "" {
			w.wrong(where+".refusals", "nothing refuses with %s", code)
		}
	}
}

// Codes are the refusals an action can have, its own first.
func (d *Doing) Codes() []string {
	var out []string
	add := func(code string) {
		if code != "" && !slices.Contains(out, code) {
			out = append(out, code)
		}
	}
	if len(d.From) > 0 {
		add(effect.RefuseStatus)
	}
	if d.Step != nil && d.Step.Spec.Once != nil {
		add(RefuseExists)
	}
	for _, e := range d.Effects {
		add(e.None)
		if e.None == "" && (e.Record != "" || len(e.Where) > 0) {
			add(effect.RefuseMissing)
		}
		add(e.Refuse)
		if e.Refuse == "" && len(e.From) > 0 {
			add(effect.RefuseStatus)
		}
		if e.Refuse == "" && e.Min+e.Max != "" {
			add(effect.RefuseLimit)
		}
	}
	return out
}

// on is the record an action that makes one is done to: what the only reference it needs is about.
func (w *behaving) on(d *Doing) *effect.On {
	if !d.Creates {
		return nil
	}
	for _, e := range d.Effects {
		if e.Do != effect.Change || e.Record == "" || e.Each != "" {
			continue
		}
		for _, q := range d.Ask {
			if q.At == e.Record && q.Required {
				return &effect.On{Resource: e.Resource, From: e.From}
			}
		}
	}
	return nil
}

// emits are the events that can come of an action, as they are called in capabilities.
func (w *behaving) emits(d *Doing) []string {
	var out []string
	tell := func(r *Resource, kinds ...string) {
		for _, kind := range kinds {
			name := w.c.Package + "." + r.Camel() + "." + eventNames[kind]
			if r.Events[kind] != "" && !slices.Contains(out, name) && (kind != "StateChange" || r.StateField != nil) {
				out = append(out, name)
			}
		}
	}
	for _, e := range d.Effects {
		r := cmp.Or(w.byName[e.Resource], d.Res)
		switch {
		case e.Do == effect.Create:
			tell(r, "Create")
		case e.To != "":
			tell(r, "AttributeValueChange", "StateChange")
		default:
			tell(r, "AttributeValueChange")
		}
	}
	switch {
	case d.Creates:
		tell(d.Res, "Create")
	case d.To != "":
		tell(d.Res, "AttributeValueChange", "StateChange")
	default:
		tell(d.Res, "AttributeValueChange")
	}
	return out
}

// eventNames are the kinds of events as capabilities call them.
var eventNames = map[string]string{"Create": "created", "AttributeValueChange": "changed", "StateChange": "stateChanged", "Delete": "deleted"}

// plainPost gives a resource whose records have first values, numbers or managed attributes, but
// no action that makes one, a POST through the engine too.
func (w *behaving) plainPost(out *Behavior, r *ir.BehaviorResource) {
	res := w.byName[r.Name]
	if res == nil || !res.Ops.Create {
		return
	}
	first := slices.ContainsFunc(r.Fields, func(f ir.BehaviorField) bool { return f.Initial != nil || f.Managed || f.AutoNumber != "" })
	makes := slices.ContainsFunc(out.Actions, func(d *Doing) bool { return d.Res == res && d.Creates && !d.Address })
	if !first || makes {
		return
	}
	w.needed[res.Name] = true
	out.Actions = append(out.Actions, &Doing{Res: res, About: res, Action: &effect.Action{Name: "post", Full: w.c.Package + "." + res.Camel() + ".post", Resource: res.Name, Creates: true}})
}

// inverses finds the action that takes another one back.
func (w *behaving) inverses(out *Behavior) {
	makes := map[string]bool{}
	for _, d := range out.Actions {
		if d.Spec == nil {
			continue
		}
		where := d.Resource + "." + d.Name
		if d.Creates && !d.Address {
			if makes[d.Resource] {
				w.wrong(where, "there is another action that happens when a %s is made", d.Resource)
			}
			makes[d.Resource] = true
		}
		undo := d.Spec.Undo
		switch {
		case undo == nil || undo.Action == ir.UndoAuto:
			w.automatic(where, d)
		case undo.Action != "":
			i := slices.IndexFunc(out.Actions, func(x *Doing) bool { return x.Res == d.Res && x.Name == undo.Action && !x.Creates && x.Spec != nil })
			if i < 0 {
				w.wrong(where+".undo", "%s has no action %s", d.Resource, undo.Action)
				continue
			}
			d.Inverse = out.Actions[i]
			for _, q := range d.Inverse.Ask {
				if q.Required {
					w.wrong(where+".undo", "%s asks for %s, and nobody is there to say it", undo.Action, q.Name)
				}
			}
		}
	}
}

func (w *behaving) automatic(where string, d *Doing) {
	if d.Creates {
		w.wrong(where+".undo", "say how a new record is taken back: an action, or never")
		return
	}
	for i, e := range d.Effects {
		if r := w.byName[e.Resource]; e.Do == effect.Create && r != nil && !r.Ops.Delete {
			w.wrong(fmt.Sprintf("%s.effects.%d", where, i+1), "a %s cannot be deleted, so the service cannot take this back: write undo", r.Name)
		}
	}
	d.Undo = true
}

// resource is what the engine has to know about one.
func (w *behaving) resource(r *Resource) *effect.Resource {
	out := &effect.Resource{Name: r.Name, Href: "/" + w.c.BasePath + "/" + r.Segment, Deletes: r.Ops.Delete, Known: w.known(r)}
	if r.StateField != nil {
		out.Status = r.StateField.Wire
	}
	if f := r.Root.LastUpdate(); f != nil {
		out.Touched = f.Wire
	}
	b := w.b.Resource(r.Name)
	if b == nil {
		return out
	}
	for _, f := range b.Fields {
		place := f.Place()
		if f.Initial != nil {
			if s, err := r.Root.Spot(place); err == nil {
				quiet := &behaving{c: w.c, b: w.b, lang: w.lang, byName: w.byName}
				out.Initial = append(out.Initial, effect.Put{At: place, Value: quiet.value("", s, *f.Initial, scoped{res: r})})
			}
		}
		if f.AutoNumber != "" {
			out.Numbers = append(out.Numbers, effect.Number{At: place, Pattern: f.AutoNumber})
		}
		if f.Managed || f.AutoNumber != "" && place != "id" { // whoever sends an id has chosen it
			out.Managed = append(out.Managed, place)
		}
	}
	return out
}

// known is the one text a record is known by, for whoever refers to it; "" = none.
func (w *behaving) known(r *Resource) string {
	place := "name"
	if b := w.b.Resource(r.Name); b != nil && len(b.Called) > 0 {
		place = b.Called[0]
		for _, f := range b.Fields {
			if f.Name == place {
				place = f.Place()
			}
		}
	}
	if place == "id" {
		return place
	}
	if s, err := r.Root.Spot(place); err != nil || s.Kind() != KindText {
		return ""
	}
	return place
}

// MakesBy is the action that happens at the POST of a resource; nil = the POST is a plain one.
func (c *Component) MakesBy(r *Resource) *Doing {
	if c.Behavior == nil {
		return nil
	}
	for _, d := range c.Behavior.Actions {
		if d.Res == r && d.Creates && !d.Address && d.Step == nil {
			return d
		}
	}
	return nil
}

// Given are the attributes of a new record that the service fills in by itself: whoever makes one
// need not send them.
func (c *Component) Given(r *Resource) []string {
	var out []string
	add := func(place string) {
		top, _, _ := strings.Cut(place, ".")
		if top, _, _ = strings.Cut(top, "["); top != "" && !slices.Contains(out, top) {
			out = append(out, top)
		}
	}
	for _, x := range c.Behavior.Resources {
		if x.Name != r.Name {
			continue
		}
		for _, p := range x.Initial {
			add(p.At)
		}
		for _, n := range x.Numbers {
			add(n.At)
		}
	}
	for _, d := range c.Behavior.Actions {
		if d.Res != r || !d.Creates {
			continue
		}
		if d.To != "" {
			add(r.StateField.Wire)
		}
		for _, p := range d.Set {
			add(p.At)
		}
	}
	slices.Sort(out)
	return out
}

// Effects are the actions as the engine knows them, Kinds the records it works with, both as Go.
func (b *Behavior) Effects() string {
	actions := make([]*effect.Action, 0, len(b.Actions))
	for _, d := range b.Actions {
		if d.Step == nil { // the code of its resource carries a step out
			actions = append(actions, d.Action)
		}
	}
	return Literal(actions, "effect")
}

func (b *Behavior) Kinds() string {
	kinds := map[string]*effect.Resource{}
	for _, r := range b.Resources {
		kinds[r.Name] = r
	}
	return Literal(kinds, "effect")
}

// UsesJSON reports whether those need package encoding/json: a number is a json.Number there, so
// that it keeps its digits.
func (b *Behavior) UsesJSON() bool {
	return strings.Contains(b.Effects()+b.Kinds(), "json.Number(")
}

// InEngine reports whether the engine reads or writes records of a resource.
func (c *Component) InEngine(r *Resource) bool {
	return c.Behavior != nil && slices.ContainsFunc(c.Behavior.Resources, func(x *effect.Resource) bool { return x.Name == r.Name })
}

// EngineResources are the resources the engine needs, in the order of the spec.
func (c *Component) EngineResources() []*Resource {
	return slices.DeleteFunc(slices.Clone(c.Resources), func(r *Resource) bool { return !c.InEngine(r) })
}

// InActions are their names.
func (c *Component) InActions() []string {
	var out []string
	for _, r := range c.EngineResources() {
		out = append(out, r.Name)
	}
	return out
}
