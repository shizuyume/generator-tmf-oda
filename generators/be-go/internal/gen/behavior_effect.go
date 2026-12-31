package gen

import (
	"slices"

	"tmfoda/internal/effect"
	"tmfoda/internal/ir"
)

// kindOfEffect checks one kind of effect and fills in what is its own. A new kind is a line in
// kindsOfEffect, a method here, and one of run in package effect.
type kindOfEffect struct {
	keys  []string // what it may say beside do, each, when and fill
	check func(w *behaving, where string, d *Doing, e *ir.BehaviorEffect, out *effect.Effect, s *scoped)
}

var kindsOfEffect = map[string]kindOfEffect{
	ir.EffectChange:   {[]string{"record", "none", "refuse", "from", "to", "set"}, (*behaving).change},
	ir.EffectAdd:      {[]string{"record", "none", "refuse", "from", "to", "set", "field", "amount", "min", "max"}, (*behaving).count},
	ir.EffectSubtract: {[]string{"record", "none", "refuse", "from", "to", "set", "field", "amount", "min", "max"}, (*behaving).count},
	ir.EffectCreate:   {[]string{"resource", "as", "set"}, (*behaving).create},
	ir.EffectAppend:   {[]string{"record", "none", "list", "set"}, (*behaving).append},
}

// said are the keys an effect has.
func said(e *ir.BehaviorEffect) []string {
	var out []string
	for key, is := range map[string]bool{"record": e.Record != nil, "none": e.None != "", "refuse": e.Refuse != "", "from": len(e.From) > 0, "to": e.To != "",
		"set": len(e.Set) > 0, "field": e.Field != "", "amount": e.Amount != nil, "min": e.Min != nil, "max": e.Max != nil,
		"resource": e.Resource != "", "as": e.As != "", "list": e.List != ""} {
		if is {
			out = append(out, key)
		}
	}
	slices.Sort(out)
	return out
}

func (w *behaving) effect(where string, d *Doing, e *ir.BehaviorEffect, s *scoped) *effect.Effect {
	kind, ok := kindsOfEffect[e.Do]
	if !ok {
		w.wrong(where, "there is no effect %s", e.Do)
		return nil
	}
	for _, key := range said(e) {
		if !slices.Contains(kind.keys, key) {
			w.wrong(where, "%s says nothing about %s", e.Do, key)
		}
	}
	out := &effect.Effect{Do: e.Do, Each: e.Each, None: e.None, Refuse: e.Refuse, From: e.From, To: e.To, As: e.As, List: e.List, Field: e.Field}
	s.item, s.record = nil, nil
	under := s.res.Root
	if e.Each != "" {
		spot := w.spot(where+".each", s.res, e.Each)
		if spot == nil || spot.Kind() != KindList {
			w.wrong(where+".each", "%s is no list", e.Each)
			return nil
		}
		s.item, under = spot.Model(), spot.Model()
	}
	if len(e.When) > 0 {
		out.When = w.when(where+".when", e.When, *s)
	}
	kind.check(w, where, d, e, out, s)
	if s.record != nil {
		out.Resource = s.record.Name
		w.needed[s.record.Name] = true
	}
	out.Fill = w.puts(where+".fill", under, e.Fill, *s)
	return out
}

// target takes over which record an effect is about; without a word it is the record itself.
func (w *behaving) target(where string, e *ir.BehaviorEffect, out *effect.Effect, s *scoped) bool {
	t := e.Record
	switch {
	case t == nil:
		s.record = s.res
		return true
	case t.Find != "":
		s.record = w.byName[t.Find]
		if s.record == nil {
			w.wrong(where+".record", "there is no resource %s in this component; records of another one are changed by its own actions", t.Find)
			return false
		}
		if t.None != "" {
			out.None = t.None
		}
		looking := *s
		looking.record = nil
		out.Where = w.puts(where+".where", s.record.Root, t.Where, looking)
		for _, p := range out.Where {
			w.findable(where+".where", s.record, p.At)
		}
		return true
	}
	out.Record = t.Ref
	spot := w.reference(where+".record", t.Ref, *s)
	if spot == nil {
		return false
	}
	if s.record = w.c.About(spot); s.record == nil {
		w.wrong(where+".record", "%s leads to no record of this component; records of another one are changed by its own actions", t.Ref)
		return false
	}
	return true
}

// reference finds what a path leads to that has to be a reference.
func (w *behaving) reference(where, path string, s scoped) *Spot {
	m, place := s.res.Root, path
	if rest, ok := cutItem(path); ok && (s.item != nil || !m.hasItem()) {
		if s.item == nil {
			w.wrong(where, "there is no item here; that is a row of each")
			return nil
		}
		m, place = s.item, rest
	}
	spot, err := m.Spot(place)
	if err != nil {
		w.wrong(where, "%v", err)
		return nil
	}
	if spot.Kind() != KindReference {
		w.wrong(where, "%s is a %s, not a reference", path, spot.Kind())
		return nil
	}
	return spot
}

func cutItem(path string) (string, bool) {
	const item = "item."
	if len(path) > len(item) && path[:len(item)] == item {
		return path[len(item):], true
	}
	return "", false
}

func (w *behaving) change(where string, _ *Doing, e *ir.BehaviorEffect, out *effect.Effect, s *scoped) {
	if w.target(where, e, out, s) {
		w.moved(where, e, out, s)
	}
}

// moved takes over what becomes of the record of an effect.
func (w *behaving) moved(where string, e *ir.BehaviorEffect, out *effect.Effect, s *scoped) {
	for _, status := range append(slices.Clone(e.From), e.To) {
		w.isStatus(where, s.record, status)
	}
	out.Set = w.puts(where+".set", s.record.Root, e.Set, *s)
}

func (w *behaving) count(where string, _ *Doing, e *ir.BehaviorEffect, out *effect.Effect, s *scoped) {
	if e.Min != nil {
		out.Min = e.Min.String()
	}
	if e.Max != nil {
		out.Max = e.Max.String()
	}
	if !w.target(where, e, out, s) {
		return
	}
	spot := w.spot(where+".field", s.record, e.Field)
	if spot == nil {
		return
	}
	kind := spot.Kind()
	if !slices.Contains([]string{KindNumber, KindInteger, KindQuantity, KindMoney}, kind) {
		w.wrong(where+".field", "%s is a %s, and that cannot be counted", e.Field, kind)
		return
	}
	amount := *s
	if e.Record == nil || e.Record.Find != "" {
		amount.record = nil
	}
	out.Amount = w.value(where+".amount", nil, *e.Amount, amount)
	from := kindOf(e.Amount)
	if e.Amount.Kind == ir.ValueFrom {
		from = w.path(where+".amount", e.Amount.From, amount)
	}
	if from != "" && from != KindInteger && from != KindNumber && from != kind {
		w.wrong(where+".amount", "a %s cannot be counted together with a %s", from, kind)
	}
	w.moved(where, e, out, s)
}

// kindOf is the kind of a value that is written in the file.
func kindOf(v *ir.Value) string {
	if v.Kind != ir.ValueIs {
		return ""
	}
	if _, isText := v.Is.(string); isText {
		return KindText
	}
	return KindNumber
}

func (w *behaving) create(where string, _ *Doing, e *ir.BehaviorEffect, out *effect.Effect, s *scoped) {
	r := w.byName[e.Resource]
	if r == nil {
		w.wrong(where+".resource", "there is no resource %s in this component; records of another one are made by its own actions", e.Resource)
		return
	}
	out.Set = w.typed(w.puts(where+".set", r.Root, e.Set, *s), r.Root, r.Name, false)
	s.record = r
	if e.As == "" {
		return
	}
	if slices.Contains([]string{"ask", "item", "record", "this"}, e.As) || s.made[e.As] != nil {
		w.wrong(where+".as", "%s is taken", e.As)
	}
	s.made[e.As] = r
}

func (w *behaving) append(where string, _ *Doing, e *ir.BehaviorEffect, out *effect.Effect, s *scoped) {
	if !w.target(where, e, out, s) {
		return
	}
	spot := w.spot(where+".list", s.record, e.List)
	if spot == nil {
		return
	}
	if spot.Kind() != KindList {
		w.wrong(where+".list", "%s is no list", e.List)
		return
	}
	out.Set = w.typed(w.puts(where+".set", spot.Model(), e.Set, *s), spot.Model(), spot.Model().Class, true)
}

// typed puts on what an effect makes the @type a version 5 API wants, unless the behavior says it: a record names
// its resource, a new row of a list its kind where the spec asks for one. The requests of the list do the same.
func (w *behaving) typed(puts []effect.Put, m *Model, name string, row bool) []effect.Put {
	t := m.FieldByRole(RoleType)
	if t == nil || t.Wire == "" || w.c.VersionMajor < 5 || row && !t.Required {
		return puts
	}
	if slices.ContainsFunc(puts, func(p effect.Put) bool { return p.At == t.Wire }) {
		return puts
	}
	return append([]effect.Put{{At: t.Wire, Value: effect.Value{Is: name}}}, puts...)
}
