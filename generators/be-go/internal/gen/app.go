package gen

import (
	"cmp"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"tmfoda/internal/ir"
	"tmfoda/internal/naming"
)

// Parts a service can have beyond data and API. They decide which packages and
// migrations it gets (internal/plan) and are kept in the manifest.
const (
	PartAccess  = "access"   // sign-in, the access matrix, how far a grant reaches
	PartReview  = "review"   // access reviews
	PartFiles   = "files"    // stored files
	PartNumbers = "numbers"  // automatic numbers
	PartAudit   = "audit"    // the audit log and the history of a status
	PartForms   = "forms"    // screens to fill in, made from records
	PartChoice  = "choice"   // references that only some records can be chosen for
	PartLeft    = "leftover" // work nobody can do any more
)

// Attr is an attribute of a resource: a field, or a reference to another one.
type Attr struct {
	Field *Field
	Ref   *Ref
}

func (a Attr) IsRef() bool { return a.Ref != nil }

// Wire is its name in the API.
func (a Attr) Wire() string {
	if a.Ref != nil {
		return a.Ref.Wire
	}
	return a.Field.Wire
}

// Column and GoName are where the row keeps it.
func (a Attr) Column() string { return a.col().Column }
func (a Attr) GoName() string { return a.col().Name }

func (a Attr) col() *Field {
	if a.Ref != nil {
		return a.Ref.FK
	}
	return a.Field
}

// Cond is an attribute with the value it must have.
type Cond struct {
	Attr
	Value any
}

// Go is the value as a Go expression.
func (c Cond) Go() string { return goLiteral(c.Value) }

// What a Set writes.
const (
	SetNow   = "now"   // the time of the service
	SetMe    = "me"    // the caller
	SetNull  = "null"  // nothing
	SetValue = "value" // Value
)

// Set is a value the service fills in by itself.
type Set struct {
	Attr
	Kind  string
	Value any
}

// Go is the fixed value as a Go expression.
func (s Set) Go() string { return goLiteral(s.Value) }

// Expr is what is written, as a Go expression over now (time.Time) and me (the id of the
// caller; empty for a system).
func (s Set) Expr() string {
	switch s.Kind {
	case SetNow:
		return "now"
	case SetMe:
		return "idOrNil(me)"
	case SetNull:
		return "nil"
	}
	return s.Go()
}

// Pointer is the same as a value of the row (all of them are pointers).
func (s Set) Pointer() string {
	switch s.Kind {
	case SetNow:
		return "&now"
	case SetMe:
		return "someone(me)"
	case SetNull:
		return "nil"
	}
	if s.Field != nil && s.Field.Base == TDecimal {
		return fmt.Sprintf("ptr(tmf.Decimal(%q))", fmt.Sprint(s.Value))
	}
	return "ptr(" + s.Go() + ")"
}

// Hop is a reference on the way to another record: Column of Table holds the id of
// a row of Target.
type Hop struct {
	Table, Column string
	Target        *Model
}

// Path leads over references to a record, or to one of its fields.
type Path struct {
	Hops  []Hop
	Field *Field // nil: the record itself
}

// Last is the index of the last hop, and Before that of the one before i.
func (p *Path) Last() int        { return len(p.Hops) - 1 }
func (p *Path) Before(i int) int { return i - 1 }

// FileRule is what an attribute of type file accepts.
type FileRule struct {
	Accept []string
	MaxKB  int
	Public bool // whoever is signed in may open it
}

// UniqueSet are columns no two live rows share together.
type UniqueSet struct{ Attrs []Attr }

// Columns are their names, for the index.
func (u UniqueSet) Columns() []string {
	out := make([]string, len(u.Attrs))
	for i, a := range u.Attrs {
		out[i] = a.Column()
	}
	return out
}

// Ask is an attribute the caller has to send with an action.
type Ask struct {
	Attr
	Optional bool
}

// Next numbers a copy: one more than the highest Field among the records with the
// same By.
type Next struct {
	Field *Field
	By    *Ref
}

// Once says that there is at most one live record with this status and the same By. An index
// keeps it, so it is true however a record comes to be like that.
type Once struct {
	Status string
	In     *Field // where the status is
	By     *Ref
}

// Key is how the manifest remembers it: <reference>+<status>=<value>.
func (o *Once) Key() string { return o.By.FK.Column + "+" + o.In.Column + "=" + o.Status }

// Index is what its index is called after the table.
func (o *Once) Index() string { return IndexOf(o.Key()) }

// Is is the condition for the records it is about.
func (o *Once) Is() string { return ident(o.In.Column) + " = " + sqlString(o.Status) }

// IndexOf is what the index of a key of the manifest is called after its table.
func IndexOf(key string) string {
	columns, value, _ := strings.Cut(key, "=")
	return strings.TrimSuffix(strings.ReplaceAll(columns, "+", "_")+"_"+naming.Snake(value), "_")
}

// Action is one step of a record: POST /<collection>/{id}/<Name>.
type Action struct {
	Name, Label    string
	Copy           bool     // makes a new record out of this one
	From           []string // of the status; none = any
	To             string   // empty = the status stays
	Ask            []Ask
	Reason         bool // the caller may say why
	ReasonOptional bool
	Set            []Set
	Next           *Next
	Spec           ir.ActionSpec // as the definition says it

	// Of a component of a solution (steps.go): what the journal of actions calls it, and whether it is taken back by
	// putting back what it changed, POST /<collection>/{id}/<Name>/undo.
	Full string
	Undo bool
	// Engine: it has effects, so the engine of actions carries it out (steps_effect.go), not the code of its resource.
	Engine bool
}

// GoName is the exported name of the action.
func (a *Action) GoName() string { return naming.Exported(a.Name) }

// Requires are the attributes it asks for, those that may be left out or the others.
func (a *Action) Requires(optional bool) []Ask {
	var out []Ask
	for _, q := range a.Ask {
		if q.Optional == optional {
			out = append(out, q)
		}
	}
	return out
}

// Because is the attribute it asks for that says why: statusReason, cancelReason.
func (a *Action) Because() *Field {
	for _, q := range a.Ask {
		if !a.Reason && q.Field != nil && q.Field.Base == TString && strings.HasSuffix(strings.ToLower(q.Field.Wire), "reason") {
			return q.Field
		}
	}
	return nil
}

// asks reports whether the caller of the action gives this attribute.
func (a *Action) asks(x Attr) bool {
	return slices.ContainsFunc(a.Ask, func(q Ask) bool { return q.Attr == x })
}

// Same is the reference whose record keeps two copies from getting the same number.
func (a *Action) Same() *Ref {
	if a.Next == nil {
		return nil
	}
	return a.Next.By
}

// History is where the changes of the status of a resource are kept.
type History struct {
	Res          *Resource
	Of           *Ref
	From, To, At *Field
	Reason       *Field
	By           *Ref
	Copy         []Copied
}

// Copied is an attribute that is taken over from another record.
type Copied struct{ From, To Attr }

// Audit is where every change is written down.
type Audit struct {
	Res                   *Resource
	At, Action, Type, Key *Field
	Name, Reason          *Field
	By                    *Ref
	Changes               *Child
	Attribute, Old, New   *Field
}

// Visible says which records of a resource a grant reaches; nil = all of them.
type Visible struct {
	As               *Ref // those whose As is visible
	AsResource       *Resource
	Own, Place, Kind *Path
}

// applyApp takes over what the domain definition says beyond its data. Names that
// do not exist, or mean nothing where they stand, are errors that say where.
func (c *Component) applyApp(app *ir.App) error {
	if app == nil {
		return nil
	}
	c.Language, c.TimeZone = app.Language, app.TimeZone
	r := &resolver{c: c, byName: map[string]*Resource{}, bySegment: map[string]*Resource{}}
	for _, res := range c.Resources {
		r.byName[res.Name], r.bySegment[res.Segment] = res, res
	}
	for _, res := range c.Resources {
		if err := r.resource(res, app.Resources[res.Name]); err != nil {
			return fmt.Errorf("%s: %w", res.Name, err)
		}
	}
	for _, res := range c.Resources { // after all of them: what they refer to has to be known
		for _, rf := range res.Root.Refs {
			if err := r.choice(res, rf, app.Resources[res.Name].References[rf.Wire]); err != nil {
				return fmt.Errorf("%s: %w", res.Name, err)
			}
		}
	}
	if err := r.audit(app.Audit, app.Resources); err != nil {
		return fmt.Errorf("audit: %w", err)
	}
	for i := range app.Forms {
		if err := r.form(&app.Forms[i]); err != nil {
			return fmt.Errorf("forms.%s.%w", app.Forms[i].Name, err)
		}
	}
	if err := r.access(app.Access); err != nil {
		return fmt.Errorf("access.%w", err)
	}
	for _, res := range c.Resources { // after access: paths may end at the user
		for _, rf := range res.Mine() {
			if c.Security == nil || rf.Model != c.Security.User.Res.Root {
				return fmt.Errorf("%s.%s: initial: me needs a reference to the resource access.login names", res.Name, rf.Wire)
			}
		}
		if err := r.visible(res, app.Resources[res.Name].Visible); err != nil {
			return fmt.Errorf("%s.visible: %w", res.Name, err)
		}
	}
	if len(c.Picks()) > 0 {
		c.addPart(PartChoice)
	}
	for i := range app.Forms { // after both: it is about who can do what, and where
		if err := r.leftover(c.Forms[i], &app.Forms[i]); err != nil {
			return fmt.Errorf("forms.%s.%w", app.Forms[i].Name, err)
		}
	}
	return r.check()
}

type resolver struct {
	c                 *Component
	byName, bySegment map[string]*Resource
}

// ── names ──

func (r *resolver) res(where, name string) (*Resource, error) {
	if res := r.byName[name]; res != nil {
		return res, nil
	}
	return nil, fmt.Errorf("%s: there is no resource %s", where, name)
}

func (r *resolver) attr(where string, m *Model, name string) (Attr, error) {
	if f := m.WireField(name); f != nil {
		return Attr{Field: f}, nil
	}
	for _, rf := range m.Refs {
		if rf.Wire == name {
			return Attr{Ref: rf}, nil
		}
	}
	return Attr{}, fmt.Errorf("%s: %s has no attribute %s", where, m.Class, name)
}

// field finds a field of one of the base types; name "" (not given) is nil.
func (r *resolver) field(where string, m *Model, name string, bases ...string) (*Field, error) {
	if name == "" {
		return nil, nil
	}
	a, err := r.attr(where, m, name)
	if err != nil {
		return nil, err
	}
	if a.Field == nil || (len(bases) > 0 && !slices.Contains(bases, a.Field.Base)) {
		return nil, fmt.Errorf("%s: %s.%s has to be %s", where, m.Class, name, strings.Join(bases, " or "))
	}
	return a.Field, nil
}

// ref finds a reference, to target unless that is nil.
func (r *resolver) ref(where string, m *Model, name string, target *Resource) (*Ref, error) {
	if name == "" {
		return nil, nil
	}
	a, err := r.attr(where, m, name)
	if err != nil {
		return nil, err
	}
	if a.Ref == nil || !a.Ref.Resource {
		return nil, fmt.Errorf("%s: %s.%s is no reference", where, m.Class, name)
	}
	if target != nil && a.Ref.Model != target.Root {
		return nil, fmt.Errorf("%s: %s.%s refers to %s, not to %s", where, m.Class, name, a.Ref.Model.Class, target.Name)
	}
	return a.Ref, nil
}

func (r *resolver) list(where string, m *Model, name string) (*Child, error) {
	for _, ch := range m.Children {
		if ch.Wire == name {
			return ch, nil
		}
	}
	return nil, fmt.Errorf("%s: %s has no collection %s", where, m.Class, name)
}

func (r *resolver) path(where string, m *Model, text string) (*Path, error) {
	if text == "" {
		return nil, nil
	}
	p := &Path{}
	parts := strings.Split(text, ".")
	for i, name := range parts {
		a, err := r.attr(where, m, name)
		if err != nil {
			return nil, err
		}
		if a.Ref == nil || !a.Ref.Resource {
			if i != len(parts)-1 || a.Field == nil {
				return nil, fmt.Errorf("%s: %s.%s is no reference", where, m.Class, name)
			}
			p.Field = a.Field
			return p, nil
		}
		p.Hops = append(p.Hops, Hop{Table: m.Table, Column: a.Ref.FK.Column, Target: a.Ref.Model})
		m = a.Ref.Model
	}
	return p, nil
}

// End is the kind of record a path without a field leads to.
func (p *Path) End() *Model { return p.Hops[len(p.Hops)-1].Target }

func (r *resolver) conditions(where string, m *Model, given ir.Condition) ([]Cond, error) {
	var out []Cond
	for _, name := range slices.Sorted(maps.Keys(given)) {
		a, err := r.attr(where, m, name)
		if err != nil {
			return nil, err
		}
		v, err := valueFor(a, given[name])
		if err != nil {
			return nil, fmt.Errorf("%s.%s: %w", where, name, err)
		}
		out = append(out, Cond{Attr: a, Value: v})
	}
	return out, nil
}

func (r *resolver) sets(where string, m *Model, given map[string]any) ([]Set, error) {
	var out []Set
	for _, name := range slices.Sorted(maps.Keys(given)) {
		a, err := r.attr(where, m, name)
		if err != nil {
			return nil, err
		}
		s := Set{Attr: a}
		switch given[name] {
		case nil:
			s.Kind = SetNull
		case "now":
			s.Kind = SetNow
			if a.Field == nil || a.Field.Base != TTime {
				return nil, fmt.Errorf("%s.%s: now needs an attribute of type datetime", where, name)
			}
		case "me":
			s.Kind = SetMe
			if a.Ref == nil {
				return nil, fmt.Errorf("%s.%s: me needs a reference to the user", where, name)
			}
		default:
			s.Kind = SetValue
			if s.Value, err = valueFor(a, given[name]); err != nil {
				return nil, fmt.Errorf("%s.%s: %w", where, name, err)
			}
		}
		out = append(out, s)
	}
	return out, nil
}

func (r *resolver) asks(where string, m *Model, given []ir.AskSpec) ([]Ask, error) {
	var out []Ask
	for _, g := range given {
		if g.Type != "" {
			continue // no attribute: only effects use it (steps_effect.go)
		}
		a, err := r.attr(where, m, g.Name)
		if err != nil {
			return nil, err
		}
		out = append(out, Ask{Attr: a, Optional: g.Optional})
	}
	return out, nil
}

// status checks values of the attribute that holds the status of a resource.
func status(where string, res *Resource, values ...string) error {
	if res.StateField == nil {
		return fmt.Errorf("%s: %s has no attribute status, state or lifecycleStatus", where, res.Name)
	}
	for _, v := range values {
		if v != "" && len(res.StateField.Enum) > 0 && !slices.Contains(res.StateField.Enum, v) {
			return fmt.Errorf("%s: %q is no %s of %s (%s)", where, v, res.StateField.Wire, res.Name, strings.Join(res.StateField.Enum, ", "))
		}
	}
	return nil
}

// valueFor is a YAML value as the attribute holds it: string, int64, float64 or bool.
func valueFor(a Attr, v any) (any, error) {
	if a.Ref != nil {
		if s, ok := v.(string); ok {
			return s, nil
		}
		return nil, fmt.Errorf("the id of a record is needed")
	}
	f := a.Field
	switch n := v.(type) {
	case string:
		if f.Base == TString {
			if len(f.Enum) > 0 && !slices.Contains(f.Enum, n) {
				return nil, fmt.Errorf("%q is not one of %s", n, strings.Join(f.Enum, ", "))
			}
			return n, nil
		}
	case bool:
		if f.Base == TBool {
			return n, nil
		}
	case float64: // JSON has only these
		if f.Base == TInt && n == float64(int64(n)) {
			return int64(n), nil
		}
		if f.Base == TFloat || f.Base == TDecimal {
			return n, nil
		}
	}
	return nil, fmt.Errorf("%v does not fit an attribute of type %s", v, f.Base)
}

func goLiteral(v any) string {
	switch n := v.(type) {
	case string:
		return strconv.Quote(n)
	case bool:
		return strconv.FormatBool(n)
	case int64:
		return "int64(" + strconv.FormatInt(n, 10) + ")"
	case float64:
		return "float64(" + strconv.FormatFloat(n, 'g', -1, 64) + ")"
	}
	return "nil"
}

// ── one resource ──

func (r *resolver) resource(res *Resource, own ir.AppResource) error {
	m := res.Root
	var hidden []string
	for _, f := range m.Fields {
		spec, ok := own.Fields[f.Wire]
		if !ok || f.Wire == "" {
			continue
		}
		f.Managed, f.AutoNumber, f.Format, f.Label, f.Labels, f.Personal = spec.Managed, spec.AutoNumber, spec.Format, spec.Label, spec.Labels, spec.Personal
		if spec.AutoNumber != "" {
			if f.Base != TString {
				return fmt.Errorf("%s: autoNumber needs a text", f.Wire)
			}
			c := r.c
			c.addPart(PartNumbers)
		}
		if spec.Format == "file" {
			f.File = &FileRule{Accept: spec.Accept, MaxKB: spec.MaxSizeKb, Public: spec.Public}
			if len(spec.Accept) == 0 {
				return fmt.Errorf("%s: a file needs accept", f.Wire)
			}
			res.Files = append(res.Files, f)
			r.c.addPart(PartFiles)
		}
		if spec.Initial == "now" && f.Base == TTime {
			if !spec.Managed {
				return fmt.Errorf("%s: initial: now is for what the service writes itself (managed: true); somebody who sends a time says which", f.Wire)
			}
			f.Initial = "now"
		} else if spec.Initial != nil {
			v, err := valueFor(Attr{Field: f}, spec.Initial)
			if err != nil {
				return fmt.Errorf("%s: initial: %w", f.Wire, err)
			}
			f.Initial = fmt.Sprint(v)
		}
		if f.Managed {
			// only a resource that can be created through the API needs a first value
			if f.Required && f.Initial == "" && f.AutoNumber == "" && res.Ops.Create {
				return fmt.Errorf("%s: it is required and managed, so it needs initial or autoNumber", f.Wire)
			}
			f.Required = false
			hidden = append(hidden, f.Wire)
		}
		if spec.Unique {
			if f.Base != TString {
				return fmt.Errorf("%s: only a text can be unique by itself", f.Wire)
			}
			m.Unique = append(m.Unique, f)
		}
	}
	for _, rf := range m.Refs {
		spec := own.References[rf.Wire]
		rf.Label, rf.Managed, rf.Mine = spec.Label, spec.Managed, spec.Mine
		if rf.Mine && rf.Managed {
			return fmt.Errorf("%s: initial is for what a request can say, and nobody sends what is managed", rf.Wire)
		}
		if rf.Managed {
			rf.Required = false
			hidden = append(hidden, rf.Wire)
		}
	}
	for _, ch := range m.Children {
		spec := own.Collections[ch.Wire]
		ch.Label = spec.Label
		for _, f := range ch.Model.Fields {
			f.Label, f.Labels, f.Personal = spec.Fields[f.Wire].Label, spec.Fields[f.Wire].Labels, spec.Fields[f.Wire].Personal
		}
	}
	// what an action asks for is given when a record is made, and after that only that way
	var asked []string
	for _, a := range own.Actions {
		if a.Kind != "copy" {
			for _, q := range a.Ask {
				if q.Type == "" {
					asked = append(asked, q.Name)
				}
			}
		}
	}
	if len(hidden)+len(asked) > 0 {
		all := []string{}
		for _, f := range m.WireFields() {
			all = append(all, f.Wire)
		}
		for _, rf := range m.Refs {
			all = append(all, rf.Wire)
		}
		for _, ch := range m.Children {
			all = append(all, ch.Wire)
		}
		res.SeedProps = all
		res.CreateProps = slices.DeleteFunc(slices.Clone(all), func(w string) bool { return slices.Contains(hidden, w) })
		res.UpdateProps = slices.DeleteFunc(slices.Clone(res.CreateProps), func(w string) bool { return w == "id" || slices.Contains(asked, w) })
	}
	for _, names := range own.Unique {
		var set UniqueSet
		for _, n := range names {
			a, err := r.attr("unique", m, n)
			if err != nil {
				return err
			}
			set.Attrs = append(set.Attrs, a)
		}
		m.UniqueSets = append(m.UniqueSets, set)
	}
	for _, spec := range own.Actions {
		a, err := r.action(res, spec)
		if err != nil {
			return fmt.Errorf("actions.%s: %w", spec.Name, err)
		}
		if res.Action(a.Name) != nil {
			return fmt.Errorf("actions.%s: there twice", a.Name)
		}
		res.Actions = append(res.Actions, a)
	}
	if len(own.Editable) > 0 {
		if err := status("editable", res, own.Editable...); err != nil {
			return err
		}
		res.Editable = own.Editable
	}
	if h := own.History; h != nil {
		hist, err := r.history(res, h)
		if err != nil {
			return fmt.Errorf("history: %w", err)
		}
		res.History = hist
		r.c.addPart(PartAudit)
	}
	return nil
}

func (r *resolver) action(res *Resource, spec ir.ActionSpec) (*Action, error) {
	m := res.Root
	a := &Action{Name: spec.Name, Label: spec.Label, Copy: spec.Kind == "copy", From: spec.From, To: spec.To, Spec: spec}
	if a.Label == "" {
		a.Label = sentence(spec.Name)
	}
	if slices.Contains([]string{"list", "read", "create", "update", "delete", "matrix", "actions"}, a.Name) {
		return nil, fmt.Errorf("the name belongs to the API itself")
	}
	if len(spec.From) > 0 || spec.To != "" {
		if err := status("from, to", res, append(slices.Clone(spec.From), spec.To)...); err != nil {
			return nil, err
		}
	}
	if spec.To != "" && !res.StateField.Managed {
		return nil, fmt.Errorf("it changes %s, which has to be managed: true then", res.StateField.Wire)
	}
	var err error
	if a.Ask, err = r.asks("ask", m, spec.Ask); err != nil {
		return nil, err
	}
	for _, q := range a.Ask {
		if q.Field != nil && q.Field.File != nil {
			return nil, fmt.Errorf("ask: %s is a file, which has an address of its own", q.Wire())
		}
		if q.Ref != nil && !q.Ref.Resource && len(spec.Effects) == 0 {
			return nil, fmt.Errorf("ask: %s is a record of another component; only an action with effects can ask for one", q.Wire())
		}
	}
	if a.Set, err = r.sets("set", m, spec.Set); err != nil {
		return nil, err
	}
	if a.Copy && a.To != "" { // the status of the copy; that of the record stays
		a.Set = append(a.Set, Set{Attr: Attr{Field: res.StateField}, Kind: SetValue, Value: a.To})
	}
	if spec.Reason != nil {
		a.Reason, a.ReasonOptional = true, spec.Reason.Optional
	}
	if !a.Copy && (spec.Next != nil || spec.Once != nil) {
		return nil, fmt.Errorf("next and once belong to kind: copy")
	}
	for field, by := range spec.Next {
		a.Next = &Next{}
		if a.Next.Field, err = r.field("next", m, field, TInt); err != nil {
			return nil, err
		}
		if a.Next.By, err = r.ref("next", m, by, nil); err != nil {
			return nil, err
		}
	}
	if spec.Once != nil {
		if err := status("once.status", res, spec.Once.Status); err != nil {
			return nil, err
		}
		once := &Once{Status: spec.Once.Status, In: res.StateField}
		if once.By, err = r.ref("once.by", m, spec.Once.By, nil); err != nil {
			return nil, err
		}
		if !slices.ContainsFunc(a.Set, func(s Set) bool { return s.Field == once.In && s.Value == once.Status }) {
			return nil, fmt.Errorf("once: a copy does not get the status %s, neither by set nor by to", once.Status)
		}
		if !slices.ContainsFunc(m.Once, func(o *Once) bool { return o.Key() == once.Key() }) {
			m.Once = append(m.Once, once)
		}
	}
	return a, nil
}

func (r *resolver) history(res *Resource, h *ir.HistorySpec) (*History, error) {
	to, err := r.res("resource", h.Resource)
	if err != nil {
		return nil, err
	}
	if err := status("resource", res); err != nil {
		return nil, err
	}
	m := to.Root
	out := &History{Res: to}
	g := &getter{r: r, m: m}
	out.Of = g.ref("of", h.Of, res)
	out.From, out.To = g.field("from", h.From, TString), g.field("to", h.To, TString)
	out.At, out.Reason = g.field("at", h.At, TTime), g.field("reason", h.Reason, TString)
	out.By = g.ref("by", h.By, nil)
	for _, from := range slices.Sorted(maps.Keys(h.Copy)) {
		out.Copy = append(out.Copy, Copied{From: (&getter{r: r, m: res.Root, err: &g.fail}).attr("copy", from), To: g.attr("copy", h.Copy[from])})
	}
	if g.fail != nil {
		return nil, g.fail
	}
	for _, x := range out.Copy {
		if a, b := x.From, x.To; a.IsRef() != b.IsRef() || a.IsRef() && a.Ref.Model != b.Ref.Model || !a.IsRef() && a.Field.Base != b.Field.Base {
			return nil, fmt.Errorf("copy: %s and %s are not of the same kind", a.Wire(), b.Wire())
		}
	}
	return out, nil
}

func (r *resolver) audit(a *ir.AuditSpec, resources map[string]ir.AppResource) error {
	if a == nil {
		return nil
	}
	res, err := r.res("resource", a.Resource)
	if err != nil {
		return err
	}
	g := &getter{r: r, m: res.Root}
	out := &Audit{Res: res, At: g.field("at", a.At, TTime), Action: g.field("action", a.Action, TString), Type: g.field("type", a.Type, TString),
		Key: g.field("key", a.Key, TString), Name: g.field("name", a.Name, TString), Reason: g.field("reason", a.Reason, TString), By: g.ref("by", a.By, nil)}
	if a.Changes != nil {
		if out.Changes = g.list("changes.list", a.Changes.List); out.Changes != nil {
			e := &getter{r: r, m: out.Changes.Model, err: &g.fail}
			out.Attribute, out.Old, out.New = e.field("changes.attribute", a.Changes.Attribute, TString), e.field("changes.old", a.Changes.Old, TString), e.field("changes.new", a.Changes.New, TString)
		}
	}
	if g.fail != nil {
		return g.fail
	}
	r.c.Audit = out
	r.c.addPart(PartAudit)
	res.Root.LookUps = append(res.Root.LookUps, []string{out.Key.Column, out.Type.Column}) // the key first: often it is all that is asked for
	for _, x := range r.c.Resources {
		off := resources[x.Name].Audit
		x.Audited = x != res && (off == nil || *off)
	}
	return nil
}

func (r *resolver) visible(res *Resource, v *ir.VisibleSpec) error {
	if v == nil {
		return nil
	}
	sec := r.c.Security
	if sec == nil {
		return fmt.Errorf("it needs access")
	}
	out := &Visible{}
	var err error
	if v.As != "" {
		if out.As, err = r.ref("as", res.Root, v.As, nil); err != nil {
			return err
		}
		for _, x := range r.c.Resources {
			if x.Root == out.As.Model {
				out.AsResource = x
			}
		}
		res.Visible = out
		return nil
	}
	ends := func(where, text string, target *Resource) (*Path, error) {
		p, err := r.path(where, res.Root, text)
		if err != nil || p == nil {
			return p, err
		}
		if target == nil || p.Field != nil || p.End() != target.Root {
			return nil, fmt.Errorf("%s: %s does not lead to the resource access.%s names", where, text, map[string]string{"own": "login", "place": "place", "kind": "narrow.to"}[where])
		}
		return p, nil
	}
	if out.Own, err = ends("own", v.Own, sec.User.Res); err != nil {
		return err
	}
	var place, kind *Resource
	if sec.Place != nil {
		place = sec.Place.Res
	}
	if sec.Narrow != nil {
		kind = sec.Narrow.ToRes
	}
	if out.Place, err = ends("place", v.Place, place); err != nil {
		return err
	}
	if out.Kind, err = ends("kind", v.Kind, kind); err != nil {
		return err
	}
	if out.Kind != nil && out.Place == nil {
		return fmt.Errorf("kind: it narrows the places a grant is for, so it needs place")
	}
	res.Visible = out
	return nil
}

// check looks at what several blocks say together.
func (r *resolver) check() error {
	taken := map[string]string{"access": PartAccess, "session": PartAccess, "me": PartAccess, "file": PartFiles}
	for _, res := range r.c.Resources {
		if part := taken[res.Segment]; part != "" && r.c.Has(part) {
			return fmt.Errorf("%s: the address /%s is needed by the service itself; give the resource another path", res.Name, res.Segment)
		}
	}
	for _, res := range r.c.Resources {
		if len(res.Editable) > 0 && (r.c.FilledIn(res) != nil || r.c.Defines(res) != nil) {
			return fmt.Errorf("%s.editable: its form says already when it can be changed", res.Name)
		}
		if r.c.Has(PartForms) && r.c.Security == nil {
			return fmt.Errorf("forms need access: they ask who is filling them in")
		}
		if v := res.Visible; v != nil && v.As != nil && (v.AsResource == nil || v.AsResource.Visible == nil) {
			return fmt.Errorf("%s.visible: %s has no visible of its own", res.Name, v.As.Model.Class)
		}
		names := r.c.ActionsOf(res)
		for i, name := range names {
			if slices.Contains(names[:i], name) {
				return fmt.Errorf("%s.actions.%s: the service has a step of this name itself", res.Name, name)
			}
		}
		if res.StateField != nil && len(res.Actions) > 0 && r.c.Security == nil {
			r.c.Warnings = append(r.c.Warnings, res.Name+": without access, its actions are only guarded by the policy file")
		}
		if rf := r.tells(res); rf != nil {
			r.c.Warnings = append(r.c.Warnings, fmt.Sprintf("%s: whoever may see it sees it for every %s, those hidden from them included; visible: { as: %s } keeps the two together",
				res.Name, rf.Model.Class, rf.Wire))
		}
	}
	return r.onlyService()
}

// tells is a reference by which records without a visible of their own give away others that
// have one; nil = there is none.
func (r *resolver) tells(res *Resource) *Ref {
	if r.c.Security == nil || res.Visible != nil {
		return nil
	}
	for _, rf := range res.Root.Refs {
		if slices.ContainsFunc(r.c.Resources, func(x *Resource) bool { return x.Root == rf.Model && x.Visible != nil }) {
			return rf
		}
	}
	return nil
}

// onlyService refuses a definition in which somebody else can write where the service
// writes things down: into the audit log, a history, or the items of a review.
func (r *resolver) onlyService() error {
	steps := map[*Resource]bool{} // whether what is written can take steps
	if r.c.Audit != nil {
		steps[r.c.Audit.Res] = false
	}
	if s := r.c.Security; s != nil && s.Review != nil {
		steps[s.Review.Item.Res] = true
	}
	for _, res := range r.c.Resources {
		if res.History != nil {
			steps[res.History.Res] = false
		}
	}
	for _, res := range r.c.Resources {
		may, ours := steps[res]
		if ours && (res.Ops.Create || res.Ops.Update || res.Ops.Delete) {
			return fmt.Errorf("%s.operations: only the service writes these, so there can be list and retrieve", res.Name)
		}
		if ours && slices.ContainsFunc(res.Actions, func(a *Action) bool { return !may || a.Copy }) {
			return fmt.Errorf("%s.actions: only the service writes these, so nobody can change or copy one", res.Name)
		}
	}
	return nil
}

// ── the component ──

func (c *Component) addPart(p string) {
	if !slices.Contains(c.Parts, p) {
		c.Parts = append(c.Parts, p)
		slices.Sort(c.Parts)
	}
}

// Has reports whether the component has a part (Part…).
func (c *Component) Has(part string) bool { return slices.Contains(c.Parts, part) }

// Steps are the names of the resources that take steps: they have actions, or a
// form changes them.
func (c *Component) Steps() []string {
	var out []string
	for _, r := range c.Resources {
		if c.StepsOf(r) {
			out = append(out, r.Name)
		}
	}
	return out
}

// ActionsOf names everything that can be done with the records of r, as permissions
// do: the operations of the API, its own actions, and those of a form.
func (c *Component) ActionsOf(r *Resource) []string {
	out := r.Ops.Actions()
	for _, a := range r.Actions {
		out = append(out, a.Name)
	}
	for _, f := range c.Forms {
		if f.Record == r {
			out = append(out, f.ActionNames()...)
		}
		if f.Definition.Res == r {
			out = append(out, "publish")
		}
	}
	if c.Security != nil && c.Security.User.Res == r {
		out = append(out, "resetPassword")
	}
	if c.Behavior != nil {
		for _, d := range c.Behavior.Actions { // what happens at the POST of the spec is "create"; a step is there already
			if d.Res == r && (!d.Creates || d.Address) && d.Step == nil && r.Action(d.Name) == nil {
				out = append(out, d.Name)
			}
		}
	}
	return out
}

// Offer is something that can be done with a record, and when: a Go condition over m
// (the row), status, is(…), theirs (the caller has been asked to fill it in, or to decide),
// open (a decision still counts), left (whoever has been asked can no longer decide) and own (it
// says what the caller may do).
type Offer struct{ Action, When string }

// Offers are what GET /<collection>/{id}/actions looks at, in the order of its answer.
func (c *Component) Offers(r *Resource) []Offer {
	in := func(status ...string) string {
		quoted := make([]string, len(status))
		for i, s := range status {
			quoted[i] = strconv.Quote(s)
		}
		return "is(" + strings.Join(quoted, ", ") + ")"
	}
	when := map[string]string{"update": "true", "delete": "true"}
	if len(r.Editable) > 0 {
		when["update"], when["delete"] = in(r.Editable...), in(r.Editable...)
	}
	for _, a := range r.Actions {
		when[a.Name] = "true"
		if len(a.From) > 0 {
			when[a.Name] = in(a.From...)
		}
	}
	for _, f := range c.Forms {
		if d := f.Definition; d.Res == r {
			when["update"], when["delete"], when["publish"] = in(d.From), in(d.From), in(d.From)
		}
		if f.Record != r {
			continue
		}
		open := []string{f.Open}
		if f.Decision != nil {
			open = append(open, f.ToRevise)
			when["approve"], when["revise"] = "!theirs && "+in(f.ToReview), "!theirs && "+in(f.ToReview)
		}
		when["update"], when["delete"] = in(append([]string{f.Filling}, open...)...), in(f.Open)
		when["start"], when["fill"], when["submit"] = "theirs && "+in(open...), "theirs && "+in(f.Filling), "theirs && "+in(f.Filling)
	}
	if s := c.Security; s != nil && s.User.Res == r {
		var active []string
		for _, x := range s.User.Active {
			active = append(active, fmt.Sprintf("m.%s != nil && *m.%s == %s", x.GoName(), x.GoName(), x.Go()))
		}
		when["resetPassword"] = cmp.Or(strings.Join(active, " && "), "true")
	}
	if s := c.Security; s != nil && s.Review != nil && s.Review.Item.Res == r {
		for a := range when {
			when[a] = "theirs"
			if s.Review.Period.HandOver != "" {
				when[a] = "(theirs || left)"
			}
		}
		when[s.Review.Item.Decide] = "theirs && open"
	}
	if s := c.Security; s != nil && s.Review != nil && s.Review.Period.Res == r {
		for _, a := range r.Actions {
			if a.To == s.Review.Period.Closed {
				when[a.Name] += " && undecided == nil"
			}
		}
	}
	if c.RightsOf(r) {
		for name, w := range when {
			a := r.Action(name)
			// anybody may change what they are called, but not whether they can sign in; and a
			// copy is about somebody else's rights, or refused
			if c.IsUser(r) && !c.switches(a) || a != nil && a.Copy {
				continue
			}
			when[name] = strings.TrimSuffix("!own && "+w, " && true")
		}
	}
	var out []Offer
	for _, a := range c.ActionsOf(r) {
		if w := when[a]; w != "" {
			out = append(out, Offer{a, w})
		}
	}
	return out
}

// switches reports whether a step changes whether somebody can sign in.
func (c *Component) switches(a *Action) bool {
	return a != nil && slices.ContainsFunc(c.Security.User.Active, func(x Cond) bool {
		return a.To != "" && x.Field == c.Security.User.Res.StateField || a.asks(x.Attr) ||
			slices.ContainsFunc(a.Set, func(s Set) bool { return s.Attr == x.Attr })
	})
}

// ResourceOf is the resource whose records are rows of m.
func (c *Component) ResourceOf(m *Model) *Resource {
	for _, r := range c.Resources {
		if r.Root == m {
			return r
		}
	}
	return nil
}

// RightsOf reports whether the records of r say who may do what, so that nobody may
// change their own, nor take the last administrator away.
func (c *Component) RightsOf(r *Resource) bool {
	s := c.Security
	if s == nil {
		return false
	}
	return r == s.User.Res || r == s.Role.Res || r == s.Grant.Res || r == s.Matrix.Res || (s.Narrow != nil && r == s.Narrow.Res)
}

// StepsOf reports whether r takes steps: something other than its own form changes it.
func (c *Component) StepsOf(r *Resource) bool {
	return len(r.Actions) > 0 || len(r.Files) > 0 || len(r.Editable) > 0 || c.Language != "" && c.InEngine(r) || c.Security != nil && c.Security.User.Res == r || slices.ContainsFunc(c.Forms, func(f *Form) bool {
		return f.Record == r || f.Definition.Res == r || f.Definition.Activate != nil && f.Definition.Activate.Model == r.Root
	})
}

// Placing are the references that say where a record belongs and what it is about: the first
// on the way to its place and its kind, or to the record it is as visible as.
func (r *Resource) Placing() []*Ref {
	v := r.Visible
	if v == nil {
		return nil
	}
	leads := func(p *Path, rf *Ref) bool { return p != nil && p.Hops[0].Column == rf.FK.Column }
	return slices.DeleteFunc(slices.Clone(r.Root.Refs), func(rf *Ref) bool {
		return rf != v.As && !leads(v.Place, rf) && !leads(v.Kind, rf)
	})
}

// Moved are those of them that a step asks for.
func (r *Resource) Moved() []*Ref {
	return slices.DeleteFunc(r.Placing(), func(rf *Ref) bool {
		return !slices.ContainsFunc(r.Actions, func(a *Action) bool { return a.asks(Attr{Ref: rf}) })
	})
}

// Term is what an attribute is called, as far as the definition says so: itself, its values,
// and the attributes of the entries of a list.
type Term struct {
	Wire, Label string
	Values      map[string]string
	Entries     []Term
}

// Terms are those of the attributes of m, without the ones that go by their names.
func (m *Model) Terms() []Term {
	var out []Term
	add := func(t Term) {
		if t.Label != "" || len(t.Values)+len(t.Entries) > 0 {
			out = append(out, t)
		}
	}
	for _, f := range m.WireFields() {
		add(Term{Wire: f.Wire, Label: f.Label, Values: f.Labels})
	}
	for _, rf := range m.Refs {
		add(Term{Wire: rf.Wire, Label: rf.Label})
	}
	for _, ch := range m.Children {
		add(Term{Wire: ch.Wire, Label: ch.Label, Entries: ch.Model.Terms()})
	}
	return out
}

// AskedOfCopies are the attributes that somebody who has a record copied can give the new one.
func (r *Resource) AskedOfCopies() []Attr {
	var out []Attr
	for _, a := range r.Actions {
		for _, q := range a.Ask {
			if a.Copy && !slices.Contains(out, q.Attr) {
				out = append(out, q.Attr)
			}
		}
	}
	return out
}

// Action finds an action by name.
func (r *Resource) Action(name string) *Action {
	for _, a := range r.Actions {
		if a.Name == name {
			return a
		}
	}
	return nil
}

// InitialExpr is the first value of a new record as a Go expression.
func (f *Field) InitialExpr() string {
	switch f.Base {
	case TTime: // now
		return "time.Now().UTC()"
	case TInt:
		return "int64(" + f.Initial + ")"
	case TFloat:
		return "float64(" + f.Initial + ")"
	case TBool:
		return f.Initial
	}
	return strconv.Quote(f.Initial)
}

// getter collects the first problem of a series of lookups in one resource.
type getter struct {
	r    *resolver
	m    *Model
	fail error
	err  *error // where to report instead of fail
}

func (g *getter) keep(err error) {
	at := &g.fail
	if g.err != nil {
		at = g.err
	}
	if *at == nil {
		*at = err
	}
}

func (g *getter) field(where, name string, bases ...string) *Field {
	f, err := g.r.field(where, g.m, name, bases...)
	g.keep(err)
	return f
}

func (g *getter) ref(where, name string, target *Resource) *Ref {
	rf, err := g.r.ref(where, g.m, name, target)
	g.keep(err)
	return rf
}

func (g *getter) attr(where, name string) Attr {
	a, err := g.r.attr(where, g.m, name)
	g.keep(err)
	return a
}

func (g *getter) list(where, name string) *Child {
	ch, err := g.r.list(where, g.m, name)
	g.keep(err)
	return ch
}

func (g *getter) path(where, text string) *Path {
	p, err := g.r.path(where, g.m, text)
	g.keep(err)
	return p
}

var words = regexp.MustCompile(`-+`)

// sentence is a name in words: resetPassword → "Reset password".
func sentence(name string) string {
	s := words.ReplaceAllString(naming.Kebab(name), " ")
	return strings.ToUpper(s[:1]) + s[1:]
}
