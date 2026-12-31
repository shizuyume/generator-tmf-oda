package effect

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"

	"tmfoda/internal/capability"
	"tmfoda/internal/when"
)

// Person is who acts.
type Person struct{ ID, Name, Kind string }

// Work is an action about to be done.
type Work struct {
	Action    *Action
	Resources map[string]*Resource
	ID        string // of the record; of a new one: the id it is going to have
	Record    Doc    // as it is; of a new one: what was sent
	Ask       map[string]any
	Now       time.Time
	Me        Person
	Zone      *time.Location

	// Find gives the records that have all these values (place → value), by id; Get one of them,
	// nil when it is not there. NewID is the id of a record that is going to be made.
	Find  func(resource string, where map[string]any) ([]Doc, error)
	Get   func(k Key) (Doc, error)
	NewID func(resource string, doc Doc) (string, error)
}

// run is the state of a Work: the records as they were, and as they become.
type run struct {
	*Work
	was, is map[Key]Doc
	order   []Key // of what is there, in the order it was first used
	made    []Made
	as      map[string]Key
	log     []Entry
}

// Do works out what the action does. An error that is no *Refusal is a fault.
func (w *Work) Do() (*Result, error) {
	r, err := w.do()
	if err != nil {
		return nil, err
	}
	return r.result(), nil
}

// Guess is what the action uses of the records there are, worked out with what it reads before anything is
// held. It refuses nothing: what it read may have been half changed by somebody else at that moment, and only
// Do, once these are held, can say no. When it runs into a no, it gives every record it has read, because any of
// them may be what decides. An error is a fault.
func (w *Work) Guess() ([]Key, error) {
	r, err := w.do()
	var no *Refusal
	switch {
	case err == nil:
		return r.result().Touches(), nil
	case r == nil || !errors.As(err, &no):
		return nil, err
	}
	own := r.own()
	read := slices.DeleteFunc(slices.Collect(maps.Keys(r.was)), func(k Key) bool { return k == own })
	slices.SortFunc(read, func(a, b Key) int { return cmp.Or(cmp.Compare(a.Resource, b.Resource), cmp.Compare(a.ID, b.ID)) })
	return read, nil
}

// do works the action out; with a refusal, also what it got to.
func (w *Work) do() (*run, error) {
	r, err := w.start()
	if err != nil {
		return nil, err
	}
	own := r.own()
	if !w.Action.Creates {
		if err := r.may(own, w.Action.From, ""); err != nil {
			return r, err
		}
	}
	for _, step := range []func() error{r.answers, func() error { return r.settle(own, w.Action.To, w.Action.Set, nil) }, r.effects} {
		if err := step(); err != nil {
			return r, err
		}
	}
	return r, nil
}

// Fail works out what a new record becomes when the action was refused.
func (w *Work) Fail() (*Result, error) {
	r, err := w.start()
	if err != nil {
		return nil, err
	}
	if f := w.Action.Failed; f != nil {
		if err := r.settle(r.own(), f.To, f.Set, nil); err != nil {
			return nil, err
		}
	}
	return r.result(), nil
}

// start takes the record as it is, and gives a new one its first values.
func (w *Work) start() (*run, error) {
	r := &run{Work: w, was: map[Key]Doc{}, is: map[Key]Doc{}, as: map[string]Key{}}
	doc := clone(w.Record)
	if doc == nil {
		doc = Doc{}
	}
	if w.Action.Creates {
		if err := r.begin(w.Action.Resource, doc); err != nil {
			return nil, err
		}
	}
	r.was[r.own()], r.is[r.own()] = doc, clone(doc)
	return r, nil
}

func (r *run) own() Key { return Key{r.Action.Resource, r.ID} }

// result sorts out what there is to write.
func (r *run) result() *Result {
	own := r.own()
	out := &Result{Record: r.is[own], Made: r.made, Log: slices.DeleteFunc(r.log, func(e Entry) bool { return r.quiet(e) })}
	for i := range out.Made {
		out.Made[i].Doc = r.is[out.Made[i].Key]
	}
	for _, k := range r.order {
		out.Others = append(out.Others, Changed{Key: k, Was: r.was[k], Is: r.is[k]})
	}
	slices.SortFunc(out.Others, func(a, b Changed) int { return cmp.Or(cmp.Compare(a.Resource, b.Resource), cmp.Compare(a.ID, b.ID)) })
	return out
}

// quiet is an entry nobody has to take back: when a record was changed last is written anew then.
func (r *run) quiet(e Entry) bool {
	res := r.Resources[e.Resource]
	return res != nil && res.Touched != "" && e.At == res.Touched
}

// begin gives a new record its first values, and takes out what is not up to whoever sends it.
func (r *run) begin(resource string, doc Doc) error {
	res := r.Resources[resource]
	if res == nil {
		return fmt.Errorf("effect: there is no resource %s", resource)
	}
	before := clone(doc)
	for _, p := range res.Initial {
		v, err := r.value(p.Value, scope{doc: before})
		if err != nil {
			return err
		}
		places, err := capability.Places(doc, p.At)
		if err != nil {
			return err
		}
		for _, place := range places {
			if when.Empty(when.Read(doc, place)) && v != nil {
				if err := capability.Put(doc, place, v); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

// Clean takes out of a request what only the service writes: the managed attributes, and what the
// effects of the action fill in.
func (w *Work) Clean() error {
	places := []string{}
	if res := w.Resources[w.Action.Resource]; res != nil {
		places = append(places, res.Managed...)
	}
	for _, e := range w.Action.Effects {
		for _, p := range e.Fill {
			if e.Each != "" {
				places = append(places, e.Each+"[]."+p.At)
			} else {
				places = append(places, p.At)
			}
		}
	}
	for _, place := range places {
		if err := capability.Put(w.Record, place, nil); err != nil {
			return err
		}
	}
	return nil
}

// answers writes what was asked for into the record; what goes nowhere stays in Ask.
func (r *run) answers() error {
	if r.Action.Creates {
		return nil // it is in what was sent
	}
	for _, q := range r.Action.Ask {
		if v := r.Ask[q.Name]; q.At != "" && !when.Empty(v) {
			if err := r.put(r.own(), q.At, v); err != nil {
				return err
			}
		}
	}
	return nil
}

// may refuses a record whose status is not one of from.
func (r *run) may(k Key, from []string, code string) error {
	res := r.Resources[k.Resource]
	if len(from) == 0 || res == nil || res.Status == "" {
		return nil
	}
	if is := text(when.Read(r.now(k), res.Status)); !slices.Contains(from, is) {
		return refuse(code, RefuseStatus, "%s %s is %s", k.Resource, k.ID, is)
	}
	return nil
}

// now is a record as it has become so far.
func (r *run) now(k Key) Doc {
	if doc := r.is[k]; doc != nil {
		return doc
	}
	return r.was[k]
}

// settle moves a record on and writes values into it.
func (r *run) settle(k Key, to string, set []Put, item any) error {
	if res := r.Resources[k.Resource]; to != "" && res != nil && res.Status != "" {
		if err := r.put(k, res.Status, to); err != nil {
			return err
		}
	}
	return r.write(k, "", set, scope{item: item, record: &k})
}

// write puts values into a record; under is where their places start.
func (r *run) write(k Key, under string, set []Put, s scope) error {
	for _, p := range set {
		v, err := r.value(p.Value, s)
		if err != nil {
			return err
		}
		if err := r.put(k, under+p.At, v); err != nil {
			return err
		}
	}
	return nil
}

// put writes a value into a record and notes what was there.
func (r *run) put(k Key, place string, v any) error {
	doc := r.open(k)
	places, err := capability.Places(doc, place)
	if err != nil {
		return err
	}
	for _, at := range places {
		was := clone(when.Read(doc, at))
		if err := capability.Put(doc, at, clone(v)); err != nil {
			return err
		}
		r.note(Entry{Resource: k.Resource, ID: k.ID, At: at, Was: was})
	}
	return nil
}

// note keeps the first value a place had.
func (r *run) note(e Entry) {
	if r.isMade(Key{e.Resource, e.ID}) {
		return
	}
	for _, x := range r.log {
		if x.Resource == e.Resource && x.ID == e.ID && x.At == e.At && x.By == "" && x.Row == nil && e.By == "" && e.Row == nil {
			return
		}
	}
	r.log = append(r.log, e)
}

func (r *run) isMade(k Key) bool {
	return (r.Action.Creates && k == r.own()) || slices.ContainsFunc(r.made, func(m Made) bool { return m.Key == k })
}

// open is a record that is about to change.
func (r *run) open(k Key) Doc {
	if r.is[k] == nil {
		r.is[k] = clone(r.was[k])
	}
	if k != r.own() && !slices.Contains(r.order, k) && !r.isMade(k) {
		r.order = append(r.order, k)
	}
	return r.is[k]
}

// ── values ──

// scope is where the paths of a value are looked up, beside the record of the action.
type scope struct {
	item   any  // a row of Each
	record *Key // the record an effect is about
	doc    Doc  // instead of the record of the action
	row    int
}

// data has the roots a path can start at.
func (r *run) data(s scope) map[string]any {
	doc := s.doc
	if doc == nil {
		doc = r.was[r.own()]
	}
	out := maps.Clone(doc)
	if out == nil {
		out = map[string]any{}
	}
	out["ask"] = r.Ask
	if s.item != nil {
		out["item"] = s.item
	}
	if s.record != nil {
		doc := r.was[*s.record]
		if doc == nil { // it has just been made
			doc = r.is[*s.record]
		}
		out["record"] = map[string]any(doc)
	}
	for name, k := range r.as {
		out[name] = map[string]any(r.is[k])
	}
	return out
}

// value is what a Value stands for; nil = nothing.
func (r *run) value(v Value, s scope) (any, error) {
	switch v.Kind {
	case Now:
		return r.Now.UTC().Format(time.RFC3339Nano), nil
	case Me:
		return r.me(v), nil
	case Null:
		return nil, nil
	case Count:
		return fmt.Sprint(s.row), nil
	case From, Same:
		x := r.at(v, s)
		if when.Empty(x) && v.Or != nil {
			return r.value(*v.Or, s)
		}
		if when.Empty(x) {
			return nil, nil
		}
		return clone(x), nil
	}
	return clone(v.Is), nil
}

func (r *run) me(v Value) any {
	if r.Me.ID == "" {
		return nil
	}
	if !v.Reference {
		return cmp.Or(r.Me.Name, r.Me.ID)
	}
	out := maps.Clone(v.With)
	if out == nil {
		out = map[string]any{}
	}
	out["id"] = r.Me.ID
	if r.Me.Name != "" {
		out["name"] = r.Me.Name
	}
	return out
}

// at is what is at the path of a value: a record itself becomes a reference to it.
func (r *run) at(v Value, s scope) any {
	var k *Key
	switch {
	case v.Path == "this":
		own := r.own()
		k = &own
	case v.Path == "record":
		k = s.record
	default:
		if made, ok := r.as[v.Path]; ok {
			k = &made
		}
	}
	if k != nil {
		return r.reference(*k, v.With)
	}
	x := when.Read(r.data(s), v.Path)
	if m, ok := x.(map[string]any); ok && len(v.With) > 0 {
		m = maps.Clone(m)
		maps.Copy(m, v.With)
		return m
	}
	return x
}

// reference is how others refer to a record.
func (r *run) reference(k Key, with map[string]any) any {
	out := maps.Clone(with)
	if out == nil {
		out = map[string]any{}
	}
	out["id"], out["@referredType"] = k.ID, k.Resource
	res := r.Resources[k.Resource]
	if res == nil {
		return out
	}
	if res.Href != "" {
		out["href"] = res.Href + "/" + k.ID
	}
	if res.Known == "id" {
		out["name"] = k.ID
	} else if name := text(when.Read(r.now(k), res.Known)); res.Known != "" && name != "" {
		out["name"] = name
	}
	return out
}

func text(v any) string {
	if v == nil {
		return ""
	}
	return fmt.Sprint(v)
}

// clone copies what can be written into.
func clone[T any](v T) T {
	out, _ := deep(any(v)).(T)
	return out
}

func deep(v any) any {
	switch x := v.(type) {
	case map[string]any:
		if x == nil {
			return x
		}
		out := make(map[string]any, len(x))
		for k, e := range x {
			out[k] = deep(e)
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = deep(e)
		}
		return out
	}
	return v
}

// ── effects ──

func (r *run) effects() error {
	for _, e := range r.Action.Effects {
		if err := r.effect(e); err != nil {
			return err
		}
	}
	return nil
}

// effect does one effect, once or for every row.
func (r *run) effect(e Effect) error {
	if e.Each == "" {
		return r.once(e, scope{}, "")
	}
	rows, _ := when.Read(r.was[r.own()], e.Each).([]any)
	for i, row := range rows {
		if err := r.once(e, scope{item: row, row: i + 1}, fmt.Sprintf("%s[%d].", e.Each, i)); err != nil {
			return err
		}
	}
	return nil
}

func (r *run) once(e Effect, s scope, under string) error {
	if e.When != nil {
		switch when.Holds(e.When, when.Scope{Data: r.data(s), Zone: r.Zone}) {
		case when.No:
			return nil
		case when.Unclear:
			return refuse("", RefuseUnclear, "the condition of %s", e.Do)
		}
	}
	do := map[string]func(Effect, scope) (Key, error){Change: r.change, Add: r.count, Subtract: r.count, Create: r.create, Append: r.append}[e.Do]
	if do == nil {
		return fmt.Errorf("effect: there is no effect %q", e.Do)
	}
	k, err := do(e, s)
	if err != nil {
		return err
	}
	s.record = &k
	return r.write(r.own(), under, e.Fill, s)
}

// targets are the records an effect can be about, best first.
func (r *run) targets(e Effect, s scope) ([]Key, error) {
	if e.Record == "" && len(e.Where) == 0 {
		return []Key{r.own()}, nil
	}
	if e.Record != "" {
		id := text(when.Read(r.data(s), e.Record+".id"))
		if id == "" {
			return nil, refuse(e.None, RefuseMissing, "%s says none", e.Record)
		}
		k := Key{e.Resource, id}
		found, err := r.load(k)
		if err != nil {
			return nil, err
		}
		if !found {
			return nil, refuse(e.None, RefuseMissing, "%s %s", e.Resource, id)
		}
		return []Key{k}, nil
	}
	where, all, err := r.where(e.Where, s)
	if err != nil {
		return nil, err
	}
	var out []Key
	if all {
		docs, err := r.Find(e.Resource, where)
		if err != nil {
			return nil, err
		}
		for _, doc := range docs {
			k := Key{e.Resource, text(doc["id"])}
			if r.was[k] == nil {
				r.was[k] = doc
			}
			out = append(out, k)
		}
	}
	if len(out) == 0 {
		return nil, refuse(e.None, RefuseMissing, "no %s has %v", e.Resource, where)
	}
	return out, nil
}

// where is what a record has to have. false: a value that has to be the same is not there, so
// nothing fits.
func (r *run) where(tests []Put, s scope) (map[string]any, bool, error) {
	out := map[string]any{}
	for _, t := range tests {
		v, err := r.value(t.Value, s)
		if err != nil {
			return nil, false, err
		}
		if when.Empty(v) {
			if t.Kind == Same {
				continue
			}
			return out, false, nil
		}
		out[t.At] = v
	}
	return out, true, nil
}

// load makes sure that a record is known; false: it is not there.
func (r *run) load(k Key) (bool, error) {
	if r.was[k] != nil {
		return true, nil
	}
	doc, err := r.Get(k)
	if err != nil || doc == nil {
		return false, err
	}
	r.was[k] = doc
	return true, nil
}

// change moves another record on, or writes into it.
func (r *run) change(e Effect, s scope) (Key, error) {
	keys, err := r.targets(e, s)
	if err != nil {
		return Key{}, err
	}
	var no error
	for _, k := range keys {
		if no = r.may(k, e.From, e.Refuse); no != nil {
			continue
		}
		s.record = &k
		if err := r.settle(k, e.To, nil, s.item); err != nil {
			return k, err
		}
		return k, r.write(k, "", e.Set, s)
	}
	return Key{}, no
}

// count adds to a number of another record, or takes away from it.
func (r *run) count(e Effect, s scope) (Key, error) {
	v, err := r.value(e.Amount, s)
	if err != nil {
		return Key{}, err
	}
	by, ok := when.NumberOf(v)
	if !ok {
		return Key{}, refuse("", RefuseAmount, "%v is no amount", v)
	}
	if e.Do == Subtract {
		if sign(by) < 0 {
			return Key{}, refuse("", RefuseAmount, "%s is less than nothing", by)
		}
		by = negative(by)
	}
	keys, err := r.targets(e, s)
	if err != nil {
		return Key{}, err
	}
	var no error
	for _, k := range keys {
		if no = r.may(k, e.From, e.Refuse); no != nil {
			continue
		}
		var to when.Number
		if to, no = counted(when.Read(r.now(k), e.Field), by, e.Min, e.Max, e.Refuse); no != nil {
			continue
		}
		if err := r.tally(k, e, v, to, by); err != nil {
			return k, err
		}
		s.record = &k
		if err := r.settle(k, e.To, nil, s.item); err != nil {
			return k, err
		}
		return k, r.write(k, "", e.Set, s)
	}
	return Key{}, no
}

// counted is a number after something was added to it, when that is within the limits.
func counted(is any, by when.Number, min, max, code string) (when.Number, error) {
	n, ok := when.NumberOf(is)
	if !ok && !when.Empty(is) {
		return n, refuse("", RefuseAmount, "%v is no number", is)
	}
	to, ok := n.Plus(by)
	if !ok {
		return n, refuse("", RefuseUnit, "%s and %s", n.Unit, by.Unit)
	}
	for _, limit := range []struct {
		text string
		side int
	}{{min, -1}, {max, 1}} {
		if limit.text == "" {
			continue
		}
		at, ok := when.NumberOf(json.Number(limit.text))
		if !ok {
			return n, fmt.Errorf("effect: %q is no number", limit.text)
		}
		if c, _ := to.Compare(at); c == limit.side {
			return n, refuse(code, RefuseLimit, "%s would be %s", n, to)
		}
	}
	return to, nil
}

func sign(n when.Number) int {
	c, _ := n.Compare(when.Number{})
	return c
}

func negative(n when.Number) when.Number {
	out, _ := when.Number{}.Minus(n)
	return out
}

// tally writes a number that was counted. How it was written before stays: a number, or an object
// with one in it.
func (r *run) tally(k Key, e Effect, amount any, to, by when.Number) error {
	doc := r.open(k)
	at, v := e.Field, any(json.Number(to.String()))
	switch is := when.Read(doc, e.Field).(type) {
	case map[string]any:
		at += "." + part(is)
	case nil:
		if m, ok := amount.(map[string]any); ok { // the first amount brings its unit
			whole := clone(m)
			whole[part(m)] = v
			v = whole
		}
	}
	if err := capability.Put(doc, at, v); err != nil {
		return err
	}
	r.note(Entry{Resource: k.Resource, ID: k.ID, At: at, By: by.String(), Min: e.Min, Max: e.Max})
	return nil
}

// part is where the number is in money or a quantity.
func part(m map[string]any) string {
	if _, ok := m["value"]; ok {
		return "value"
	}
	return "amount"
}

// create makes another record.
func (r *run) create(e Effect, s scope) (Key, error) {
	doc, after := Doc{}, false
	for _, p := range e.Set {
		v, err := r.value(p.Value, s)
		if err != nil {
			return Key{}, err
		}
		after = after || p.Kind == From && (p.Path == "this" || strings.HasPrefix(p.Path, "this."))
		if v == nil {
			continue
		}
		if err := capability.Put(doc, p.At, v); err != nil {
			return Key{}, err
		}
	}
	if err := r.begin(e.Resource, doc); err != nil {
		return Key{}, err
	}
	id, err := r.NewID(e.Resource, doc)
	if err != nil {
		return Key{}, err
	}
	doc["id"] = id
	k := Key{e.Resource, id}
	r.is[k] = doc
	r.made = append(r.made, Made{Key: k, After: after})
	r.log = append(r.log, Entry{Resource: k.Resource, ID: k.ID, Made: "-"})
	if e.As != "" {
		r.as[e.As] = k
	}
	return k, nil
}

// append adds a row to a list.
func (r *run) append(e Effect, s scope) (Key, error) {
	keys, err := r.targets(e, s)
	if err != nil {
		return Key{}, err
	}
	k := keys[0]
	row := Doc{}
	s.record = &k
	for _, p := range e.Set {
		v, err := r.value(p.Value, s)
		if err != nil {
			return k, err
		}
		if v == nil {
			continue
		}
		if err := capability.Put(row, p.At, v); err != nil {
			return k, err
		}
	}
	doc := r.open(k)
	rows, _ := when.Read(doc, e.List).([]any)
	if err := capability.Put(doc, e.List, slices.Concat(rows, []any{row})); err != nil {
		return k, err
	}
	r.note(Entry{Resource: k.Resource, ID: k.ID, At: e.List, Row: clone(any(row))})
	return k, nil
}

// Finish completes the log with what the database has made of what was written: a time has fewer
// digits there, and a reference may have got more. stored gives a record as it is now.
func Finish(log []Entry, resources map[string]*Resource, stored func(Key) Doc) []Entry {
	for i := range log {
		e := &log[i]
		doc := stored(Key{e.Resource, e.ID})
		switch {
		case e.Made != "":
			e.Made = looks(doc, resources[e.Resource])
		case e.Row != nil:
			if rows, _ := when.Read(doc, e.At).([]any); len(rows) > 0 {
				e.Row = clone(rows[len(rows)-1])
			}
		case e.By == "":
			e.Is = clone(when.Read(doc, e.At))
		}
	}
	return log
}

// looks is a record as one text, without when it was changed last.
func looks(doc Doc, res *Resource) string {
	doc = clone(doc)
	if res != nil && res.Touched != "" {
		_ = capability.Put(doc, res.Touched, nil)
	}
	if res != nil {
		for _, at := range res.Links { // what it is called there may be another name by now
			if id, ok := referred(doc[at]); ok {
				doc[at] = id
			}
		}
	}
	return sum(doc)
}

// Differs reports whether the attributes of two states of a record are not the same, and which.
func Differs(was, is Doc) []string {
	var out []string
	for _, key := range slices.Sorted(maps.Keys(union(was, is))) {
		if key != "id" && key != "href" && !alike(was[key], is[key]) {
			out = append(out, key)
		}
	}
	return out
}

func union(a, b Doc) Doc {
	out := maps.Clone(a)
	if out == nil {
		out = Doc{}
	}
	maps.Copy(out, b)
	return out
}

// alike compares two values as JSON.
func alike(a, b any) bool {
	if when.Empty(a) && when.Empty(b) {
		return true
	}
	x, errX := capability.Text(a)
	y, errY := capability.Text(b)
	return errX == nil && errY == nil && x == y
}

// Words are what a refusal means, for a person; "" = the action has none for it.
func (a *Action) Words(code string) string { return strings.TrimSpace(a.Refusals[code]) }
