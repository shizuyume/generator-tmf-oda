package rules

import (
	"encoding/json"
	"slices"
	"strconv"

	"tmfoda/internal/when"
)

// checker looks for what is wrong with a flow before anybody publishes it.
type checker struct {
	Typing
	problems []Problem
	graph    *graph
}

// Check finds what keeps a flow from running (errors) and what its author may not have meant (warnings).
func Check(d *Document, cat *Catalog, language string) []Problem {
	c := &checker{Typing: Typing{Doc: d, Cat: cat, Language: language}}
	c.graph = newGraph(d)
	c.links()
	linked := !Broken(c.problems)
	if linked {
		c.problems = append(c.problems, c.graph.problems()...)
	}
	c.start()
	c.stops()
	for i := range d.Steps {
		s := &d.Steps[i]
		if s.Title == "" {
			c.warn(s, "title", "title-missing", nil)
		}
		kinds[s.Type].check(c, s)
		for _, r := range kinds[s.Type].reads(s) {
			c.reading(s, r, linked)
		}
	}
	return inOrder(d, c.problems)
}

func (c *checker) add(level string, s *Step, field, code string, params map[string]any) {
	p := Problem{Field: field, Code: code, Level: level, Params: params}
	if s != nil {
		p.Step = s.ID
	}
	same := func(x Problem) bool { return x.Step == p.Step && x.Field == p.Field && x.Code == p.Code }
	if !slices.ContainsFunc(c.problems, same) {
		c.problems = append(c.problems, p)
	}
}

func (c *checker) bad(s *Step, field, code string, params map[string]any) {
	c.add(LevelError, s, field, code, params)
}

func (c *checker) warn(s *Step, field, code string, params map[string]any) {
	c.add(LevelWarning, s, field, code, params)
}

func (c *checker) said(id, en string) string { return words(id, en).In(c.Language) }

func (c *checker) titleOf(action string) string {
	if a := c.Cat.Action(action); a != nil {
		return a.Title
	}
	return action
}

// links: every way out has to lead to a step that is there.
func (c *checker) links() {
	seen := map[string]bool{}
	for i := range c.Doc.Steps {
		s := &c.Doc.Steps[i]
		if seen[s.ID] {
			c.bad(s, "id", "id-taken", nil)
		}
		seen[s.ID] = true
	}
	if first := c.Doc.First(); first == "" || c.Doc.Step(first) == nil {
		c.bad(nil, "start.next", "start-missing", nil)
	}
	for i := range c.Doc.Steps {
		s := &c.Doc.Steps[i]
		for _, e := range Exits(s) {
			c.link(s, e.At, e.Target, e.Needed)
		}
	}
	for i, x := range c.Doc.Stop {
		c.link(nil, "stop."+strconv.Itoa(i)+".next", x.Next, false)
	}
	c.link(nil, "defaults.refused", c.Doc.Defaults.Refused, false)
	c.link(nil, "defaults.failed", c.Doc.Defaults.Failed, false)
}

func (c *checker) link(s *Step, at, target string, needed bool) {
	switch {
	case target == "" && needed:
		c.bad(s, at, "next-missing", nil)
	case target != "" && target != ToUndo && target != ToAttention && c.Doc.Step(target) == nil:
		c.bad(s, at, "step-missing", map[string]any{"next": target})
	}
}

// start: something has to begin the flow, and its conditions have to make sense.
func (c *checker) start() {
	s := c.Doc.Start
	switch s.Kind() {
	case "":
		c.bad(nil, "start", "start-missing", nil)
	case "event":
		c.event(nil, "start.event", s.Event)
	case "manual":
		path, _ := c.Doc.about()
		references := 0
		for _, a := range s.Manual.Ask {
			if a.Type == "reference" {
				references++
			}
		}
		if path == "" && references > 1 {
			c.warn(nil, "start.about", "about-open", nil)
		}
	case "schedule":
		c.schedule(s.Schedule)
	}
	for _, r := range s.reads() {
		c.reading(nil, r, false)
	}
	if s.Event == "" {
		return
	}
	for i := range c.Doc.Steps {
		if a := c.Cat.Action(c.Doc.Steps[i].Action); a != nil && slices.Contains(a.Emits, s.Event) {
			c.warn(&c.Doc.Steps[i], "action", "starts-itself", map[string]any{"action": a.Title})
		}
	}
}

func (c *checker) stops() {
	for i, x := range c.Doc.Stop {
		at := "stop." + strconv.Itoa(i)
		c.event(nil, at+".event", x.Event)
		if len(x.Match) == 0 {
			c.bad(nil, at+".match", "match-missing", nil)
		}
		for _, r := range eventReads(at, x.Event, x.Match, x.When) {
			c.reading(nil, r, false)
		}
	}
}

// ── what a step names ──

func (c *checker) action(s *Step) *Action {
	if s.Action == "" {
		c.bad(s, "action", "action-missing", nil)
		return nil
	}
	a := c.Cat.Action(s.Action)
	if a == nil {
		c.bad(s, "action", "action-gone", map[string]any{"title": s.Action})
	}
	return a
}

func (c *checker) query(s *Step) *Query {
	if s.Find == "" {
		c.bad(s, "find", "find-missing", nil)
		return nil
	}
	q := c.Cat.Query(s.Find)
	if q == nil {
		c.bad(s, "find", "find-gone", map[string]any{"title": s.Find})
	}
	return q
}

func (c *checker) event(s *Step, at, name string) {
	if name == "" {
		c.bad(s, at, "event-missing", nil)
	} else if c.Cat.Event(name) == nil {
		c.bad(s, at, "event-gone", map[string]any{"title": name})
	}
}

func (c *checker) who(s *Step, at string, w *Who) {
	if w.Role != "" && c.Cat.Roles != nil && c.Cat.Roles[w.Role] == "" {
		c.bad(s, at+".role", "who-unknown", map[string]any{"title": w.Role})
	}
	for i := range w.Any {
		c.who(s, at+".any."+strconv.Itoa(i), &w.Any[i])
	}
}

func (c *checker) span(s *Step, at, value, most string) {
	d, ok := when.Span(value)
	limit, _ := when.Span(most)
	if ok && d > limit {
		c.bad(s, at, "too-long", map[string]any{"most": most})
	}
}

func (c *checker) filters(s *Step, q *Query) {
	r := c.Cat.Resource(q.Resource)
	for _, name := range sortedKeys(s.Where) {
		at := "where." + name
		field := text
		if name != "id" {
			if !slices.Contains(q.Filters, name) || r == nil {
				c.bad(s, at, "input-unknown", map[string]any{"title": name})
				continue
			}
			field = r.Fields.Get(name)
		}
		if field != nil {
			c.input(s, at, s.Where[name], field, c.place(s))
		}
	}
}

// ── inputs ──

func (c *checker) inputs(s *Step, at string, in map[string]any, fields *Fields) {
	c.inputsAt(s, at, in, fields, c.place(s))
}

func (c *checker) inputsAt(s *Step, at string, in map[string]any, fields *Fields, p Place) {
	if fields == nil {
		return
	}
	for _, name := range fields.Names {
		if f := fields.Get(name); in[name] == nil && f.Required && f.Default == nil {
			c.bad(s, at+"."+name, "input-required", map[string]any{"title": either(f.Title, name)})
		}
	}
	for _, name := range sortedKeys(in) {
		if f := fields.Get(name); f != nil {
			c.input(s, at+"."+name, in[name], f, p)
		} else {
			c.bad(s, at+"."+name, "input-unknown", map[string]any{"title": name})
		}
	}
}

// input: what is given has to be of a kind that the input takes.
func (c *checker) input(s *Step, at string, expression any, f *Field, p Place) {
	title := map[string]any{"title": either(f.Title, at)}
	if m, ok := expression.(map[string]any); ok && m["each"] != nil && m["from"] == nil {
		c.rows(s, at, m, f, p)
		return
	}
	got := c.value(expression, p)
	switch {
	case got == nil:
	case got.Many && f.Type != "list":
		c.bad(s, at, "many-values", title)
	case got.Many:
	case !accepts(f.Type, got.Type), !sameKind(f.To, got.To), !offered(f, expression), !inRange(f, expression):
		c.bad(s, at, "input-type", title)
	}
}

func (c *checker) rows(s *Step, at string, m map[string]any, f *Field, p Place) {
	if f.Type != "list" {
		c.bad(s, at, "input-type", map[string]any{"title": either(f.Title, at)})
		return
	}
	each, _ := m["each"].(string)
	p.Item = c.itemOf(each, p)
	if as, ok := m["as"].(map[string]any); ok && as["from"] == nil && as["text"] == nil && as["value"] == nil && f.Of != nil {
		c.inputsAt(s, at, as, f.Of, p)
	}
}

// sameKind: a reference to one kind of record is none to another. Unknown kinds are let through.
func sameKind(want, got Names) bool {
	return len(want) == 0 || len(got) == 0 || slices.ContainsFunc(want, func(x string) bool { return slices.Contains(got, x) })
}

func offered(f *Field, v any) bool {
	if _, computed := v.(map[string]any); computed || f.Type != "choice" || f.Open || len(f.Options) == 0 {
		return true
	}
	return slices.ContainsFunc(f.Options, func(o Option) bool { return o.Value == v })
}

func inRange(f *Field, v any) bool {
	n, ok := v.(json.Number)
	if !ok {
		return true
	}
	x, _ := when.NumberOf(n)
	for sign, limit := range map[int]*json.Number{-1: f.Min, 1: f.Max} {
		if limit == nil {
			continue
		}
		to, _ := when.NumberOf(*limit)
		if d, _ := x.Compare(to); d == sign {
			return false
		}
	}
	return true
}

// ── paths and conditions ──

func (c *checker) place(s *Step) Place {
	p := Place{Step: s, Event: s.Event}
	if s.Type != "waitEvent" {
		p.Event = ""
	}
	if around := c.graph.around(s.ID); around != nil {
		outer := c.place(around)
		p.Item = outer.Item
		if around.Type == "each" {
			p.Item = c.itemOf(around.Rows, outer)
		}
	}
	return p
}

// reading checks one expression: its paths, and when it is a condition, its comparisons.
func (c *checker) reading(s *Step, r read, linked bool) {
	p := Place{Event: r.event}
	if s != nil {
		p = c.place(s)
		p.Event = r.event
	}
	if r.path != "" {
		c.path(s, r.at, r.path, p, linked)
	}
	c.expression(s, r.at, r.value, p, linked)
	c.condition(s, r.at, r.when, p, linked)
}

func (c *checker) expression(s *Step, at string, expression any, p Place, linked bool) {
	m, ok := expression.(map[string]any)
	if !ok {
		return
	}
	if from, ok := m["from"].(string); ok {
		c.path(s, at, from, p, linked)
		return
	}
	if said, ok := m["text"].(string); ok {
		for _, path := range when.Slots(said) {
			c.path(s, at, path, p, linked)
		}
		return
	}
	if _, fixed := m["value"]; fixed {
		return
	}
	if each, ok := m["each"].(string); ok {
		c.path(s, at, each, p, linked)
		p.Item = c.itemOf(each, p)
		only, _ := m["when"].(map[string]any)
		c.condition(s, at+".when", only, p, linked)
		c.expression(s, at, m["as"], p, linked)
		return
	}
	for _, key := range sortedKeys(m) {
		c.expression(s, at+"."+key, m[key], p, linked)
	}
}

// path: it has to name something, and a step it names has to be done by then.
func (c *checker) path(s *Step, at, path string, p Place, linked bool) {
	if _, ok := c.At(path, p); !ok {
		c.bad(s, at, "field-unknown", map[string]any{"title": path})
		return
	}
	step, ok := stepIn(path)
	if !ok || s == nil || !linked {
		return
	}
	if !c.graph.sure(s, step) {
		c.bad(s, at, "field-later", map[string]any{"title": c.Doc.Step(step).Called(), "step": step})
	}
}

func stepIn(path string) (string, bool) {
	steps, ok := when.ParsePath(path)
	if !ok || steps[0].Key != "steps" || len(steps) < 2 {
		return "", false
	}
	return steps[1].Key, true
}

func (c *checker) condition(s *Step, at string, cond map[string]any, p Place, linked bool) {
	if cond == nil {
		return
	}
	for _, group := range []string{"all", "any"} {
		list, _ := cond[group].([]any)
		for _, x := range list {
			one, _ := x.(map[string]any)
			c.condition(s, at, one, p, linked)
		}
	}
	for _, each := range []string{"some", "every", "none"} {
		if path, ok := cond[each].(string); ok {
			c.path(s, at, path, p, linked)
			p.Item = c.itemOf(path, p)
			where, _ := cond["where"].(map[string]any)
			c.condition(s, at, where, p, linked)
		}
	}
	if field, ok := cond["field"].(string); ok {
		c.path(s, at, field, p, linked)
		c.comparison(s, at, cond, field, p)
		for _, op := range when.Operators {
			sides, ok := cond[op].([]any)
			if !ok {
				sides = []any{cond[op]}
			}
			for _, side := range sides {
				if m, ok := side.(map[string]any); ok && m["from"] != nil {
					c.expression(s, at, side, p, linked)
				}
			}
		}
	}
}

// comparable are the kinds of value an operator is for.
var comparable = map[string][]string{
	"contains": {"text", "list", "choice"},
	"number":   {"number", "integer", "money", "quantity"},
	"time":     {"date", "datetime"},
	"equal":    {"text", "choice", "number", "integer", "boolean", "reference", "record", "date", "datetime", "time", "money", "quantity"},
}

func family(op string) string {
	switch op {
	case "contains":
		return op
	case "atLeast", "atMost", "moreThan", "lessThan", "between":
		return "number"
	case "before", "after", "on":
		return "time"
	}
	return "equal"
}

func (c *checker) comparison(s *Step, at string, cond map[string]any, field string, p Place) {
	v := c.value(map[string]any{"from": field, "take": cond["take"]}, p)
	i := slices.IndexFunc(when.Operators, func(op string) bool { _, ok := cond[op]; return ok })
	if v == nil || i < 0 {
		return
	}
	op, title := when.Operators[i], map[string]any{"title": either(v.Title, field)}
	switch {
	case op == "filled":
		return
	case v.Many && op != "contains":
		c.bad(s, at, "many-values", title)
		return
	case !slices.Contains(comparable[family(op)], v.Type):
		c.bad(s, at, "operator-type", title)
		return
	}
	sides, ok := cond[op].([]any)
	if !ok {
		sides = []any{cond[op]}
	}
	for _, side := range sides {
		c.side(s, at, v, op, side, title, p)
	}
	if v.Optional && s != nil && s.Type == "decision" && !asksFilled(s, field) {
		c.warn(s, at, "maybe-empty", title)
	}
}

// side: what a field is compared with has to be of its kind.
func (c *checker) side(s *Step, at string, v *Typed, op string, side any, title map[string]any, p Place) {
	m, computed := side.(map[string]any)
	if fixed, ok := m["value"].(map[string]any); computed && ok {
		_, money := fixed["value"]
		if v.Type == "money" != money && (v.Type == "money" || v.Type == "quantity") {
			c.bad(s, at, "input-type", title)
		}
		return
	}
	got := c.value(side, p)
	if got == nil {
		return
	}
	if got.Many {
		c.bad(s, at, "many-values", title)
		return
	}
	ok := true
	switch family(op) {
	case "number":
		ok = slices.Contains(comparable["number"], got.Type)
		if _, plain := side.(json.Number); plain && v.Type == "money" {
			c.warn(s, at, "unit-open", title)
		}
	case "time":
		_, isMoment := when.Moment(side)
		written, _ := side.(string)
		ok = slices.Contains(comparable["time"], got.Type) || !computed && (isMoment || len(written) == len("2006-01-02"))
	case "equal":
		ok = (accepts(v.Type, got.Type) || accepts(got.Type, v.Type)) && offered(v.Field, side)
	}
	if !ok {
		c.bad(s, at, "input-type", title)
	}
}

// asksFilled: another branch of the decision deals with an empty field.
func asksFilled(s *Step, field string) bool {
	return slices.ContainsFunc(s.Branches, func(b Branch) bool { return filledIn(b.When, field) })
}

func filledIn(c map[string]any, field string) bool {
	if c["field"] == field && c["filled"] != nil {
		return true
	}
	for _, group := range []string{"all", "any"} {
		list, _ := c[group].([]any)
		if slices.ContainsFunc(list, func(x any) bool { one, _ := x.(map[string]any); return filledIn(one, field) }) {
			return true
		}
	}
	return false
}
