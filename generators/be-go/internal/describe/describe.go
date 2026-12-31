// Package describe writes down what a component can do (capabilities/v1): its records and their
// fields, what it tells, what can be done and looked for, in the words of the people who use the
// application. It is made from the same model as the code, so the two cannot differ.
package describe

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"tmfoda/internal/capability"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/names"
)

// Component is what is described.
type Component struct {
	Doc   *ir.Document
	Model *gen.Component
	Names *names.Names // what people call things; may be nil
	Title string       // what the application calls the component; "" = as the behavior does
}

// list is one run.
type list struct {
	Component
	lang    string
	say     words
	seen    map[string]int // in missing, by what they say
	missing []Unnamed
}

// List writes the list. unnamed are the names that had to be made up from those of the spec, because
// nobody has written them and they cannot be left out; generate stops for those that are Needed.
func List(c Component) (data []byte, unnamed []Unnamed, err error) {
	l := &list{Component: c, lang: "en", seen: map[string]int{}}
	if c.Names == nil && c.Doc.App != nil {
		l.Names = domainNames(c.Model, c.Doc.App)
	}
	if c.Doc.Solution != nil {
		l.lang = cmp.Or(c.Doc.Solution.Language, l.lang)
	}
	l.say = sentences[l.lang]
	if l.say.done == "" {
		l.say = sentences["en"]
	}
	out := newObject()
	out.set("apiVersion", "capabilities/v1").set("component", c.Model.Package).set("title", l.title()).set("language", l.lang)
	out.set("source", l.source()).force("revision", "").set("basePath", "/"+c.Model.BasePath)
	resources, events, actions, queries := newObject(), newObject(), newObject(), newObject()
	fields := map[*gen.Resource]*object{}
	for _, r := range c.Model.Resources {
		fields[r] = l.fields(r)
		resources.set(r.Camel(), l.resource(r, fields[r]))
		l.events(events, r)
		if r.Ops.List {
			queries.set(l.name(r)+".find", l.query(r, fields[r]))
		}
	}
	if b := c.Model.Behavior; b != nil {
		for _, d := range b.Actions {
			if d.Spec != nil {
				if err := l.action(actions, d); err != nil {
					return nil, nil, err
				}
			}
		}
	}
	out.force("resources", resources).force("events", events).force("actions", actions).force("queries", queries)
	out.set("revision", revision(out))
	return []byte(text(out)), l.missing, nil
}

// revision is a short text for the whole list: another one when anything in it is.
func revision(out *object) string {
	h := sha256.Sum256([]byte(oneLine(out)))
	return hex.EncodeToString(h[:8])
}

func (l *list) title() string {
	t := l.Title
	if b := l.Model.Behavior; b != nil && t == "" {
		t = l.in(b.Title)
	}
	return cmp.Or(t, l.Model.Title)
}

func (l *list) source() *object {
	if l.Doc.IR.Meta.Dialect == ir.DialectDomain {
		return newObject().set("domain", l.Model.TMF)
	}
	version := l.Model.SpecVersion
	for strings.Count(version, ".") < 2 {
		version += ".0"
	}
	return newObject().set("spec", "tmf"+strings.ToLower(l.Model.TMF)+"/"+version)
}

// in is a text in the language of the application, or in any it was written in.
func (l *list) in(t ir.Text) string {
	if s := t.In(l.lang); s != "" {
		return s
	}
	for _, other := range t.Languages() {
		return t[other]
	}
	return ""
}

func (l *list) name(r *gen.Resource) string { return l.Model.Package + "." + r.Camel() }

func (l *list) permission(r *gen.Resource, action string) string {
	return l.Model.Package + ":" + r.Segment + ":" + action
}

// madeUp is a name nobody has written. What is needed once stays needed.
func (l *list) madeUp(u Unnamed, name string) string {
	if i, seen := l.seen[u.String()]; seen {
		l.missing[i].Needed = l.missing[i].Needed || u.Needed
	} else {
		l.seen[u.String()] = len(l.missing)
		l.missing = append(l.missing, u)
	}
	return spoken(name)
}

func (l *list) resourceTitle(r *gen.Resource) string {
	if n := l.Names.Resource(r.Name); n != nil {
		return l.in(n.Title)
	}
	return l.madeUp(Unnamed{Resource: r.Name, Needed: true}, r.Name)
}

// ── records ──

func (l *list) resource(r *gen.Resource, fields *object) *object {
	out := newObject().set("title", l.resourceTitle(r))
	if n := l.Names.Resource(r.Name); n != nil {
		out.set("plural", l.in(n.Plural))
	}
	out.force("nameField", l.known(r, fields)).set("path", "/"+r.Segment).force("fields", fields)
	switch f := r.StateField; {
	case f != nil && fields.has(f.Wire):
		out.set("states", newObject().set("field", f.Wire).force("moves", l.moves(r)))
	case f != nil:
		l.unnamedStatus(r)
	}
	return out
}

// unnamedStatus: a record that has a status shows it, with every value it can have, since nobody can be
// kept from seeing that (3.7); unless the behavior hides it on purpose.
func (l *list) unnamedStatus(r *gen.Resource) {
	f := r.StateField
	if b := l.behavior(r); b != nil && slices.ContainsFunc(b.Fields, func(x ir.BehaviorField) bool { return x.Name == f.Wire && x.Hidden }) {
		return
	}
	l.madeUp(Unnamed{Resource: r.Name, Place: f.Wire, Needed: true}, f.Wire)
	named := l.Names.Field(r.Name, f.Wire)
	for _, v := range f.Enum {
		if named == nil || !slices.ContainsFunc(named.Values, func(x names.Value) bool { return x.Is == v }) {
			l.madeUp(Unnamed{Resource: r.Name, Place: f.Wire, Value: v, Needed: true}, v)
		}
	}
}

// known are the fields a record is known by; nil = none.
func (l *list) known(r *gen.Resource, fields *object) any {
	called := slices.DeleteFunc(slices.Clone(l.called(r)), func(name string) bool { return !fields.has(name) })
	switch {
	case len(called) == 1:
		return called[0]
	case len(called) > 1:
		return called
	case fields.has("name"):
		return "name"
	}
	return nil
}

// called is what somebody has said a record is known by.
func (l *list) called(r *gen.Resource) []string {
	if b := l.behavior(r); b != nil && len(b.Called) > 0 {
		return b.Called
	}
	if n := l.Names.Resource(r.Name); n != nil {
		return n.Called
	}
	return nil
}

func (l *list) behavior(r *gen.Resource) *ir.BehaviorResource { return l.Doc.Behavior.Resource(r.Name) }

// moves are the changes of a status that the actions make.
func (l *list) moves(r *gen.Resource) []any {
	out := []any{}
	add := func(from any, to, action string) {
		out = append(out, newObject().force("from", from).set("to", to).set("action", action))
	}
	if l.Model.Behavior == nil {
		return out
	}
	for _, d := range l.Model.Behavior.Actions {
		if d.Spec == nil {
			continue
		}
		name := l.name(d.About) + "." + d.Name
		if d.Res == r && d.To != "" {
			if d.Creates {
				add(nil, d.To, name)
			}
			for _, from := range d.From {
				add(from, d.To, name)
			}
		}
		for _, e := range d.Effects {
			if e.Resource == r.Name && e.To != "" {
				for _, from := range e.From {
					add(from, e.To, name)
				}
			}
		}
	}
	return out
}

// place is a field somebody has named, and where it is.
type place struct {
	key, at string
	label   string
	said    *ir.BehaviorField // what the behavior says; nil = nothing
	named   *names.Field
}

// places are the attributes of a resource that have a name, in the order they are shown: what it is
// known by, what the behavior speaks of, what the names of the API have, and what is common. under
// is the list whose rows are looked at: productOrderItem.
func (l *list) places(r *gen.Resource, under string) []place {
	var out []place
	inside := func(at string) (string, bool) {
		at = strings.ReplaceAll(at, "[].", ".")
		if under == "" {
			return at, true
		}
		return strings.CutPrefix(at, under+".")
	}
	add := func(p place) {
		if p.label != "" && !slices.ContainsFunc(out, func(x place) bool { return x.key == p.key }) {
			out = append(out, p)
		}
	}
	b := l.behavior(r)
	saidOf := func(name string) *ir.BehaviorField {
		if b == nil {
			return nil
		}
		i := slices.IndexFunc(b.Fields, func(f ir.BehaviorField) bool { return strings.ReplaceAll(f.Name, "[].", ".") == name })
		if i < 0 {
			return nil
		}
		return &b.Fields[i]
	}
	for _, name := range l.Names.Places(r.Name) {
		key, ok := inside(name)
		if !ok {
			continue
		}
		n, said := l.Names.Field(r.Name, name), saidOf(name)
		label := l.in(n.Text)
		if said != nil && said.Label != nil {
			label = l.in(said.Label)
		}
		if said == nil || !said.Hidden {
			add(place{key: key, at: key, label: label, said: said, named: n})
		}
	}
	if b != nil {
		for i := range b.Fields {
			f := &b.Fields[i]
			if key, ok := inside(f.Name); ok && !f.Hidden && f.Label != nil {
				at, _ := inside(f.Place())
				add(place{key: key, at: at, label: l.in(f.Label), said: f})
			}
		}
	}
	if under == "" {
		slices.SortStableFunc(out, func(a, b place) int { return cmp.Compare(l.rank(r, a), l.rank(r, b)) })
	}
	return out
}

// rank is how far to the front an attribute belongs.
func (l *list) rank(r *gen.Resource, p place) int {
	if called := l.called(r); slices.Contains(called, p.key) {
		return slices.Index(called, p.key)
	}
	const front = 100 // more than anything is called by
	n := l.Names.Resource(r.Name)
	switch {
	case p.key == "name":
		return front
	case p.said != nil && p.said.Label != nil:
		return front + 1
	case n != nil && slices.ContainsFunc(n.Fields, func(f names.Field) bool { return f.Place == p.at }):
		return front + 2
	}
	return front + 3
}

// fields are the attributes of a record that have a name.
func (l *list) fields(r *gen.Resource) *object {
	out := newObject()
	for _, p := range l.places(r, "") {
		s, err := l.spot(r, p.at)
		if err != nil {
			continue // a common name for what this record does not have, or part of a list
		}
		if f := l.field(r, p, s, p.at); f != nil {
			out.set(p.key, f)
		}
	}
	return out
}

func (l *list) spot(r *gen.Resource, at string) (*gen.Spot, error) {
	if at == "id" {
		return &gen.Spot{Place: at, In: r.Root, Field: r.Root.FieldByRole(gen.RolePK)}, nil
	}
	return r.Root.Spot(at)
}

// field describes one attribute; nil when there is nothing to show of it. full is its place from
// the record on.
func (l *list) field(r *gen.Resource, p place, s *gen.Spot, full string) *object {
	out := newObject()
	kind := s.Kind()
	options := l.options(r, p, s, full, r.StateField != nil && full == r.StateField.Wire)
	if kind == gen.KindText && options != nil {
		out.set("type", gen.KindChoice).set("title", p.label).set("open", true)
	} else {
		out.set("type", kind).set("title", p.label)
	}
	if options != nil {
		out.set("options", options)
	}
	if p.at != p.key {
		out.set("at", p.at)
	}
	switch kind {
	case gen.KindObject, gen.KindAny:
		return nil
	case gen.KindReference:
		out.force("to", l.target(r, s, full))
	case gen.KindList:
		of := l.rows(r, s, full, p.label)
		if len(of.keys) == 0 {
			return nil
		}
		out.set("of", of)
	}
	out.set("personal", p.said != nil && p.said.Personal || s.Field != nil && s.Field.Personal)
	return out
}

// rows describes what is in one row of a list. A list of references has the reference itself.
func (l *list) rows(r *gen.Resource, s *gen.Spot, full, title string) *object {
	of := newObject()
	for _, p := range l.places(r, full) {
		row, err := s.List.Model.Spot(p.at)
		if err != nil {
			continue
		}
		if f := l.field(r, p, row, full+"."+p.at); f != nil {
			of.set(p.key, f)
		}
	}
	row := *s
	row.Rows = true
	if len(of.keys) == 0 && row.Kind() == gen.KindReference {
		of.set(capability.This, newObject().set("type", gen.KindReference).set("title", title).force("to", l.target(r, &row, full)))
	}
	return of
}

// options are the values of a choice with their names; nil = there are none to choose from. needed: those
// without one stop generate, as the values of a status and of what has to be given do.
func (l *list) options(r *gen.Resource, p place, s *gen.Spot, full string, needed bool) any {
	if s.Field == nil {
		return nil
	}
	called := func(v string) string {
		if p.said != nil && p.said.Labels[v] != nil {
			return l.in(p.said.Labels[v])
		}
		if p.named != nil {
			for _, x := range p.named.Values {
				if x.Is == v {
					return l.in(x.Text)
				}
			}
		}
		return ""
	}
	values := s.Field.Enum
	if len(values) == 0 && s.Kind() == gen.KindText {
		values = l.suggested(p)
	}
	var out []any
	for _, v := range l.ordered(values, p) {
		title := called(v)
		if title == "" {
			title = l.madeUp(Unnamed{Resource: r.Name, Place: full, Value: v, Needed: needed}, v)
		}
		out = append(out, newObject().force("value", v).set("title", title))
	}
	if out == nil {
		return nil
	}
	return out
}

// suggested are the values somebody has named for an attribute that takes any text.
func (l *list) suggested(p place) []string {
	var out []string
	if p.said != nil {
		for v := range p.said.Labels {
			out = append(out, v)
		}
		slices.Sort(out)
	}
	if len(out) == 0 && p.named != nil {
		for _, v := range p.named.Values {
			out = append(out, v.Is)
		}
	}
	return out
}

// ordered puts values in the order they were named in.
func (l *list) ordered(values []string, p place) []string {
	if p.named == nil {
		return values
	}
	at := func(v string) int {
		if i := slices.IndexFunc(p.named.Values, func(x names.Value) bool { return x.Is == v }); i >= 0 {
			return i
		}
		return len(p.named.Values)
	}
	out := slices.Clone(values)
	slices.SortStableFunc(out, func(a, b string) int { return cmp.Compare(at(a), at(b)) })
	return out
}

// target is what a reference is about: resources of this application, or nil.
func (l *list) target(r *gen.Resource, s *gen.Spot, full string) any {
	if about := l.Model.About(s); about != nil {
		return l.name(about)
	}
	if l.Doc.Solution == nil {
		return nil
	}
	for _, ref := range l.Doc.Solution.References {
		if ref.Component != l.Model.Package || ref.Resource != r.Camel() || bare(ref.Path) != bare(full) {
			continue
		}
		var to []string
		for _, t := range ref.To {
			to = append(to, t.Component+"."+t.Resource)
		}
		if len(to) == 1 {
			return to[0]
		}
		return to
	}
	return nil
}

// bare is a place without what is in brackets.
func bare(place string) string {
	steps, _, err := capability.Steps(place)
	if err != nil {
		return place
	}
	var out []string
	for _, s := range steps {
		out = append(out, s.Key)
	}
	return strings.Join(out, ".")
}

// ── events and searches ──

var eventKinds = []struct{ kind, name string }{{"Create", "created"}, {"AttributeValueChange", "changed"}, {"StateChange", "stateChanged"}, {"Delete", "deleted"}}

// events are those that are really told: the spec declares more than there are.
func (l *list) events(out *object, r *gen.Resource) {
	titles := map[string]string{"created": l.say.created, "changed": l.say.changed, "stateChanged": l.say.stateChanged, "deleted": l.say.deleted}
	for _, e := range eventKinds {
		if r.Events[e.kind] == "" || e.name == "stateChanged" && r.StateField == nil || e.name == "deleted" && !r.Ops.Delete {
			continue
		}
		out.set(l.name(r)+"."+e.name, newObject().set("title", say(titles[e.name], l.resourceTitle(r), "", "")).set("resource", r.Camel()).
			set("eventType", r.EventType(e.kind)).set("exchange", l.Model.Exchange).set("permission", l.permission(r, "read")))
	}
}

func (l *list) query(r *gen.Resource, fields *object) *object {
	filters := []string{}
	for _, key := range fields.keys {
		f := fields.values[key].(*object)
		kind, at := f.values["type"].(string), key
		if a, ok := f.values["at"].(string); ok {
			at = a
		}
		if kind == gen.KindReference {
			at += ".id"
		} else if !slices.Contains([]string{gen.KindText, gen.KindChoice, gen.KindDate, gen.KindDatetime, gen.KindNumber, gen.KindInteger, gen.KindBoolean}, kind) {
			continue
		}
		if capability.CanFilter(at) {
			filters = append(filters, key)
		}
	}
	return newObject().set("title", say(l.say.find, l.resourceTitle(r), "", "")).set("resource", r.Camel()).
		set("call", newObject().set("method", "GET").set("path", "/"+r.Segment)).force("filters", filters).set("permission", l.permission(r, "list"))
}

// ── actions ──

func (l *list) action(out *object, d *gen.Doing) error {
	a, name := d.Spec, l.name(d.About)+"."+d.Name
	if out.has(name) {
		return fmt.Errorf("two actions are called %s; give one of them another name", name)
	}
	kind := "change"
	if d.Creates {
		kind = "create"
	}
	o := newObject().set("title", l.in(a.Label)).set("description", l.in(a.Hint)).set("icon", a.Icon).set("tone", a.Tone).set("confirm", l.in(a.Confirm)).
		set("resource", d.About.Camel()).set("kind", kind).set("from", a.From).set("to", a.To)
	input := l.input(d)
	o.set("call", l.call(d)).force("input", input)
	o.force("output", newObject().set("record", newObject().set("type", "record").set("title", l.resourceTitle(d.Res)).set("to", l.name(d.Res))).
		set("done", newObject().set("type", "text").set("title", l.say.done).set("at", "header:X-Action-Id").set("hidden", true)))
	if does := l.does(d); len(does) > 0 {
		o.set("does", does)
	}
	o.set("emits", d.Emits).force("refusals", l.refusals(d))
	undo, hidden := l.undo(d, name)
	o.set("undo", undo)
	action := d.Name
	if d.Creates && !d.Address {
		action = "create"
	}
	o.set("permission", l.permission(d.Res, action)).set("example", l.example(d))
	if t := a.Retired; t != nil {
		retired := newObject().set("since", t.Since)
		if t.Instead != "" {
			retired.set("instead", l.name(d.About)+"."+t.Instead)
		}
		o.set("retired", retired.set("why", l.in(t.Why)))
	}
	out.set(name, o)
	if hidden != nil {
		out.set(l.name(d.About)+".undo"+upperFirst(d.Name), hidden)
	}
	return nil
}

// call is how an action is asked for.
func (l *list) call(d *gen.Doing) *object {
	path := "/" + d.Res.Segment
	switch {
	case d.OnRecord():
		path += "/{record}/" + d.Name
	case d.Address:
		path += "/" + d.Name
	}
	out := newObject().set("method", "POST").set("path", path)
	if d.Creates && !d.Address {
		out.set("headers", newObject().set("Prefer", "handling=strict"))
	}
	if fixed := l.fixed(d); len(fixed.keys) > 0 {
		out.set("fixed", fixed)
	}
	return out.set("idempotent", true).set("keptFor", "forever")
}

// fixed is what is always sent the same way: what the behavior says, and the types a version 5
// API wants its objects to name.
func (l *list) fixed(d *gen.Doing) *object {
	out := newObject()
	if !d.Creates {
		return out
	}
	root := d.Res.Root
	if t := root.FieldByRole(gen.RoleType); t != nil && l.Model.VersionMajor >= 5 {
		out.set("@type", d.Res.Name)
	}
	var places []string
	for place := range d.Spec.Send {
		places = append(places, place)
	}
	slices.Sort(places)
	for _, place := range places {
		v := d.Spec.Send[place]
		if v.Kind == ir.ValueNumber {
			out.set(place, "{n}")
		} else {
			out.force(place, v.Is)
		}
	}
	for _, place := range slices.Concat(asked(d.Spec.Ask, ""), places) {
		l.types(out, root, place)
	}
	return out
}

// asked are the places the answers go to, with [] for the rows of a list.
func asked(questions []ir.BehaviorAsk, under string) []string {
	var out []string
	for _, q := range questions {
		if q.Type != "" {
			continue
		}
		at := under + q.Place()
		if len(q.Of) == 0 {
			out = append(out, at)
			continue
		}
		out = append(out, asked(q.Of, at+"[].")...)
	}
	return out
}

var brackets = regexp.MustCompile(`\[[^\]]*\]`)

// types adds the @type of every object on the way to a place that has to have one.
func (l *list) types(out *object, m *gen.Model, place string) {
	parts := strings.Split(brackets.ReplaceAllString(place, "[]"), ".")
	for i := 1; i < len(parts); i++ {
		at := strings.Join(parts[:i], ".")
		s, err := m.Spot(at)
		if err != nil || s.Model() == nil || s.Kind() == gen.KindReference && len(parts)-1 == i {
			continue
		}
		if t := s.Model().FieldByRole(gen.RoleType); t != nil && t.Required && !out.has(at+".@type") {
			out.set(at+".@type", s.Model().Class)
		}
	}
}

func (l *list) input(d *gen.Doing) *object {
	out := newObject()
	if d.OnRecord() {
		out.set("record", newObject().set("type", "reference").set("title", l.resourceTitle(d.Res)).set("to", l.name(d.Res)).set("required", true))
	}
	for _, q := range d.Spec.Ask {
		out.set(q.Name, l.question(d, d.Res.Root, q, ""))
	}
	if r := d.Spec.Reason; r != nil {
		out.set("reason", newObject().set("type", "text").set("title", cmp.Or(l.in(r.Label), l.say.reason)).set("required", !r.Optional).set("maxLength", 1000))
	}
	return out
}

// question is something whoever acts is asked for. under is the list it is asked for each row of.
func (l *list) question(d *gen.Doing, m *gen.Model, q ir.BehaviorAsk, under string) *object {
	out := newObject()
	at := q.Place()
	full := strings.TrimPrefix(under+"."+at, ".")
	if q.Type != "" {
		out.set("type", q.Type).set("title", l.in(q.Label))
	} else if s, err := m.Spot(at); err == nil {
		kind := s.Kind()
		out.set("type", kind).set("title", l.in(q.Label))
		if options := l.options(d.Res, place{key: q.Name, at: at, named: l.Names.Field(d.Res.Name, bare(full))}, s, full, !q.Optional); options != nil {
			out.set("type", gen.KindChoice).set("open", kind == gen.KindText).set("options", options)
		}
		if kind == gen.KindReference {
			to := l.target(d.Res, s, full)
			out.force("to", to)
			if with := l.with(s, to, q); len(with.keys) > 0 {
				out.set("with", with)
			}
		}
		if s.List != nil && !s.Rows {
			of := newObject()
			for _, row := range q.Of {
				of.set(row.Name, l.question(d, s.List.Model, row, full))
			}
			out.set("of", of)
		}
	}
	out.set("help", l.in(q.Help))
	if q.Min != nil {
		out.force("min", *q.Min)
	}
	if q.Max != nil {
		out.force("max", *q.Max)
	}
	if n := l.length(m, q); n > 0 {
		out.force("maxLength", n)
	}
	out.set("required", !q.Optional).set("personal", q.Personal)
	if q.Type == "" && at != q.Name {
		out.set("at", at)
	}
	return out
}

// length is how long a text may be: as it was said, or as there is room for.
func (l *list) length(m *gen.Model, q ir.BehaviorAsk) int {
	if q.MaxLength > 0 || q.Type != "" {
		return q.MaxLength
	}
	if s, err := m.Spot(q.Place()); err == nil && s.Kind() == gen.KindText {
		return s.Field.MaxLength()
	}
	return 0
}

// with is what a reference needs beside its id: the kind of record it is about, when there is only
// one, and its own type where the spec wants it.
func (l *list) with(s *gen.Spot, to any, q ir.BehaviorAsk) *object {
	out := newObject()
	keys := make([]string, 0, len(q.With))
	for k := range q.With {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	for _, k := range keys {
		out.set(k, q.With[k])
	}
	if m := s.Model(); !out.has("@type") && m != nil && m.Kind != "root" {
		if t := m.FieldByRole(gen.RoleType); t != nil && t.Required {
			out.set("@type", m.Class)
		}
	}
	if one, ok := to.(string); ok && !out.has("@referredType") && !(s.Ref != nil && s.Ref.Resource) {
		out.set("@referredType", upperFirst(one[strings.LastIndexByte(one, '.')+1:]))
	}
	return out
}

// does says what an action does beside changing its own record.
func (l *list) does(d *gen.Doing) []string {
	var out []string
	for _, e := range d.Effects {
		r := l.resourceNamed(e.Resource)
		if r == nil {
			continue
		}
		title, s := l.resourceTitle(r), ""
		switch e.Do {
		case "add":
			s = say(l.say.add, title, l.fieldTitle(r, e.Field), "")
		case "subtract":
			s = say(l.say.subtract, title, l.fieldTitle(r, e.Field), "")
		case "create":
			s = say(l.say.make, title, "", "")
		case "append":
			if r != d.Res {
				s = say(l.say.append, title, l.fieldTitle(r, e.List), "")
			}
		case "change":
			if s = say(l.say.change, title, "", ""); e.To != "" {
				s = say(l.say.setTo, title, "", l.stateTitle(r, e.To))
			}
		}
		if s != "" && !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	return out
}

func (l *list) resourceNamed(name string) *gen.Resource {
	for _, r := range l.Model.Resources {
		if r.Name == name {
			return r
		}
	}
	return nil
}

func (l *list) placeOf(r *gen.Resource, at string) *place {
	for _, p := range l.places(r, "") {
		if p.at == at {
			return &p
		}
	}
	return nil
}

func (l *list) fieldTitle(r *gen.Resource, at string) string {
	if p := l.placeOf(r, at); p != nil {
		return p.label
	}
	return l.madeUp(Unnamed{Resource: r.Name, Place: at}, at)
}

func (l *list) stateTitle(r *gen.Resource, state string) string {
	p := l.placeOf(r, r.StateField.Wire)
	if p == nil {
		return l.madeUp(Unnamed{Resource: r.Name, Place: r.StateField.Wire, Value: state, Needed: true}, state)
	}
	s, err := l.spot(r, p.at)
	if err != nil {
		return state
	}
	options, _ := l.options(r, *p, s, p.at, true).([]any)
	for _, o := range options {
		if x := o.(*object); x.values["value"] == state {
			return x.values["title"].(string)
		}
	}
	return state
}

func (l *list) refusals(d *gen.Doing) []any {
	out := []any{}
	for _, code := range d.Codes() {
		out = append(out, newObject().set("code", code).set("title", cmp.Or(d.Refusals[code], l.Model.Behavior.Words[code], code)))
	}
	return out
}

// undo says how an action is taken back; for one the service takes back by itself also the action
// that does it, which nobody is offered.
func (l *list) undo(d *gen.Doing, name string) (undo, hidden *object) {
	switch {
	case d.Inverse != nil:
		return newObject().set("action", l.name(d.Inverse.About)+"."+d.Inverse.Name).set("input", newObject().set("record", "output.record")).
			set("title", l.in(d.Inverse.Spec.Label)), nil
	case !d.Undo:
		return newObject().force("never", l.in(d.Spec.Undo.Never)), nil
	}
	back := l.name(d.About) + ".undo" + upperFirst(d.Name)
	title := say(l.say.takeBack, "", "", l.in(d.Spec.Label))
	record := newObject().set("type", "reference").set("title", l.resourceTitle(d.Res)).set("to", l.name(d.Res)).set("required", true)
	hidden = newObject().set("title", title).set("resource", d.About.Camel()).set("kind", "change").
		set("call", newObject().set("method", "POST").set("path", "/"+d.Res.Segment+"/{record}/"+d.Name+"/undo").set("idempotent", true).set("keptFor", "forever")).
		force("input", newObject().set("record", record).set("done", newObject().set("type", "text").set("title", l.say.done).set("required", true).set("hidden", true))).
		force("output", newObject().set("record", newObject().set("type", "record").set("title", l.resourceTitle(d.Res)).set("to", l.name(d.Res)))).
		set("emits", d.Emits).
		force("refusals", []any{newObject().set("code", "changed-since").set("title", l.Model.Behavior.Words["changed-since"])}).
		set("undo", newObject().set("never", l.say.isUndo)).set("permission", l.permission(d.Res, d.Name)).set("hidden", true)
	of, emits := "input.record", d.Emits
	if d.Creates { // the record is the one it has made, and there is none afterwards
		of, emits = "output.record", l.Model.Gone(d)
	}
	hidden.set("emits", emits)
	return newObject().set("action", back).set("input", newObject().set("record", of).set("done", "output.done")).set("title", title), hidden
}

func (l *list) example(d *gen.Doing) *object {
	x := d.Spec.Example
	if x == nil {
		return nil
	}
	out := newObject()
	if x.Record != "" {
		out.set("record", newObject().set("id", x.Record))
	}
	for _, q := range d.Spec.Ask {
		if raw, ok := x.Input[q.Name]; ok {
			out.force(q.Name, given(raw))
		}
	}
	if raw, ok := x.Input["reason"]; ok && d.Spec.Reason != nil {
		out.force("reason", given(raw))
	}
	return out
}

func upperFirst(s string) string {
	r := []rune(s)
	if len(r) > 0 {
		r[0] = unicode.ToUpper(r[0])
	}
	return string(r)
}
