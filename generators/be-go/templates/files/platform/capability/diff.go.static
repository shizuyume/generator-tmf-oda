package capability

import (
	"bytes"
	"cmp"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"time"
)

// What a change means for whoever uses a list: a flow, the canvas, another program (02-daftar-kemampuan.md, 3.9).
const (
	Breaking = "breaking" // what worked may not any more: something is gone, has another type, has to be given, or allows less
	Look     = "look"     // what worked still does, but perhaps not as before: somebody has to look
	Safe     = "safe"     // something was added, or is called otherwise
)

// Change is one difference between two lists of a component. Where leads to what changed: a section and a
// name in it (actions, stock.productStock.reserve), and below that a part and a name (input, items), as deep as
// it goes (of, quantity). A kind of record has its full name there, stock.productStock; a member of the list
// itself, such as basePath, has no Where. What is gone, new, or the member of that thing that changed (type,
// min, call.path), and Was and Is are its values.
type Change struct {
	Class string   `json:"class"`
	Where []string `json:"where"`
	What  string   `json:"what"`
	Was   any      `json:"was,omitempty"`
	Is    any      `json:"is,omitempty"`
}

// Diff says what changed from one list of a component to the next, in the order of the list and by name. A
// list that is nil is not there: the component is gone, and everything it could do with it.
func Diff(was, is *List) ([]Change, error) {
	switch {
	case was == nil && is == nil:
		return nil, nil
	case is == nil:
		return []Change{{Class: Breaking, Where: []string{}, What: "gone"}}, nil
	case was == nil:
		return []Change{{Class: Safe, Where: []string{}, What: "new"}}, nil
	case was.Component != is.Component:
		return nil, fmt.Errorf("capabilities: one list is of %s, the other of %s", was.Component, is.Component)
	}
	a, err := decoded(was.raw)
	if err != nil {
		return nil, err
	}
	b, err := decoded(is.raw)
	if err != nil {
		return nil, err
	}
	d := &differ{component: is.Component}
	d.list(a, b)
	return d.out, nil
}

func decoded(raw []byte) (map[string]any, error) {
	var out map[string]any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&out); err != nil {
		return nil, fmt.Errorf("capabilities: %w", err)
	}
	return out, nil
}

type differ struct {
	component string
	out       []Change
}

func (d *differ) note(class string, where []string, what string, was, is any) {
	d.out = append(d.out, Change{Class: class, Where: append([]string{}, where...), What: what, Was: was, Is: is})
}

// The ways a value is used: read in a record, given to an action, or got back from it.
const (
	asField = iota
	asInput
	asOutput
)

func (d *differ) list(a, b map[string]any) {
	d.scalars(Safe, nil, a, b, "title", "language")
	d.scalars(Look, nil, a, b, "apiVersion", "source", "basePath", "server")
	d.things([]string{"resources"}, a["resources"], b["resources"], d.component+".", came(Safe), d.resource)
	d.things([]string{"events"}, a["events"], b["events"], "", came(Safe), d.event)
	d.things([]string{"actions"}, a["actions"], b["actions"], "", came(Safe), d.action)
	d.things([]string{"queries"}, a["queries"], b["queries"], "", came(Safe), d.query)
	d.rest(nil, a, b, "apiVersion", "component", "revision", "$comment", "title", "language", "source", "basePath", "server",
		"resources", "events", "actions", "queries")
}

// things compares the members of two objects that are things with names. One that is gone breaks what used
// it, one that is new is what added says, and the others are compared by changed. prefix goes before each name.
func (d *differ) things(where []string, a, b any, prefix string, added func(map[string]any) (string, any), changed func(where []string, a, b map[string]any)) {
	x, y := object(a), object(b)
	for _, name := range slices.Sorted(maps.Keys(union(x, y))) {
		at := append(slices.Clip(where), prefix+name)
		switch {
		case x[name] == nil:
			class, said := added(object(y[name]))
			d.note(class, at, "new", nil, said)
		case y[name] == nil:
			d.note(Breaking, at, "gone", nil, nil)
		default:
			changed(at, object(x[name]), object(y[name]))
		}
	}
}

func came(class string) func(map[string]any) (string, any) {
	return func(map[string]any) (string, any) { return class, nil }
}

// set compares two lists of texts as sets: each that left and each that was added is a thing below where.
func (d *differ) set(where []string, part string, a, b any, left, added string) {
	x, y := texts(a), texts(b)
	for _, s := range x {
		if !slices.Contains(y, s) {
			d.note(left, append(slices.Clip(where), part, s), "gone", nil, nil)
		}
	}
	for _, s := range y {
		if !slices.Contains(x, s) {
			d.note(added, append(slices.Clip(where), part, s), "new", nil, nil)
		}
	}
}

// scalars compares members that change as a whole.
func (d *differ) scalars(class string, where []string, a, b map[string]any, keys ...string) {
	for _, key := range keys {
		if !same(a[key], b[key]) {
			d.note(class, where, key, a[key], b[key])
		}
	}
}

// rest are the members nobody has said anything about: when one changes, somebody has to look.
func (d *differ) rest(where []string, a, b map[string]any, known ...string) {
	for _, key := range slices.Sorted(maps.Keys(union(a, b))) {
		if !slices.Contains(known, key) {
			d.scalars(Look, where, a, b, key)
		}
	}
}

// flag is true or not: true makes it look, as hidden does, and not being it any more is safe.
func (d *differ) flag(where []string, key string, a, b map[string]any) {
	switch was, is := a[key] == true, b[key] == true; {
	case was == is:
	case is:
		d.note(Look, where, key, was, is)
	default:
		d.note(Safe, where, key, was, is)
	}
}

// ── records ──

// resource compares a kind of record. How its status moves is said by the actions (from, to, does), and
// compared there.
func (d *differ) resource(where []string, a, b map[string]any) {
	d.scalars(Safe, where, a, b, "title", "plural")
	d.scalars(Look, where, a, b, "nameField", "path")
	d.values(append(slices.Clip(where), "fields"), a["fields"], b["fields"], asField)
	was, is := object(a["states"]), object(b["states"])
	switch {
	case a["states"] == nil && b["states"] == nil:
	case b["states"] == nil:
		d.note(Breaking, where, "states", was["field"], nil) // there is no status to wait for any more
	case a["states"] == nil:
		d.note(Safe, where, "states", nil, is["field"])
	case !same(was["field"], is["field"]):
		d.note(Look, where, "states.field", was["field"], is["field"])
	}
	d.rest(where, a, b, "title", "plural", "nameField", "path", "fields", "states")
}

// values compares the fields of a record, the inputs of an action or its outputs. A new input that has to be
// given breaks whoever does not give it; any other new one is safe.
func (d *differ) values(where []string, a, b any, role int) {
	d.things(where, a, b, "", func(v map[string]any) (string, any) {
		if role == asInput && v["required"] == true && nothing(v["default"]) {
			return Breaking, "required"
		}
		return Safe, nil
	}, func(at []string, x, y map[string]any) { d.value(at, x, y, role) })
}

func (d *differ) value(where []string, a, b map[string]any, role int) {
	if !same(a["type"], b["type"]) {
		class := Breaking
		if anyText(a) && anyText(b) {
			class = Look // a text, and a choice that takes any text
		}
		d.note(class, where, "type", a["type"], b["type"])
		return
	}
	d.scalars(Safe, where, a, b, "title", "help")
	d.things(append(slices.Clip(where), "options"), byKey(a["options"], "value"), byKey(b["options"], "value"), "", came(Look),
		func(at []string, x, y map[string]any) { d.scalars(Safe, at, x, y, "title") })
	d.open(where, a["open"] == true, b["open"] == true, role)
	d.targets(where, a["to"], b["to"])
	d.values(append(slices.Clip(where), "of"), a["of"], b["of"], role)
	d.flag(where, "hidden", a, b)
	d.scalars(Look, where, a, b, "personal", "at", "param")
	known := []string{"type", "title", "help", "options", "open", "to", "of", "hidden", "personal", "at", "param"}
	if role == asInput {
		d.required(where, a, b)
		d.limit(where, "min", a, b, 1) // a higher least value allows less
		d.limit(where, "max", a, b, -1)
		d.limit(where, "maxLength", a, b, -1)
		d.scalars(Look, where, a, b, "with")
		known = append(known, "required", "default", "min", "max", "maxLength", "with")
	}
	d.rest(where, a, b, known...)
}

// anyText is a value that can be any text.
func anyText(v map[string]any) bool {
	return v["type"] == "text" || v["type"] == "choice" && v["open"] == true
}

// open says whether values that are not among the options may come. Those that read them have to look;
// an input that took them does not any more.
func (d *differ) open(where []string, was, is bool, role int) {
	switch {
	case was == is:
	case is:
		d.note(Look, where, "open", was, is)
	case role == asInput:
		d.note(Breaking, where, "open", was, is)
	default:
		d.note(Safe, where, "open", was, is)
	}
}

// targets compares the kinds of record a reference leads to. That it leads to records of this application
// now is safe; that it leads to more, or to none here, has to be looked at; that one is gone breaks.
func (d *differ) targets(where []string, a, b any) {
	was, is := texts(a), texts(b)
	class := Breaking
	switch {
	case slices.Equal(was, is):
		return
	case len(was) == 0:
		class = Safe
	case len(is) == 0 || !slices.ContainsFunc(was, func(t string) bool { return !slices.Contains(is, t) }):
		class = Look
	}
	d.note(class, where, "to", a, b)
}

// required: an input that has to be given now breaks whoever does not give it, unless there is a value it
// takes then; one that loses that value while it has to be given breaks them too.
func (d *differ) required(where []string, a, b map[string]any) {
	was, is := a["required"] == true, b["required"] == true
	had, has := !nothing(a["default"]), !nothing(b["default"])
	switch {
	case !was && is && !has:
		d.note(Breaking, where, "required", false, true)
	case !was && is:
		d.note(Look, where, "required", false, true)
	case was && !is:
		d.note(Safe, where, "required", true, false)
	}
	switch {
	case same(a["default"], b["default"]):
	case is && had && !has:
		d.note(Breaking, where, "default", a["default"], nil)
	case !had:
		d.note(Safe, where, "default", nil, b["default"])
	default:
		d.note(Look, where, "default", a["default"], b["default"])
	}
}

// limit compares a bound of an input: sense 1 for a least value, -1 for a greatest. One that allows less
// breaks whoever gave more; one that allows more is safe.
func (d *differ) limit(where []string, key string, a, b map[string]any, sense float64) {
	was, had := number(a[key])
	is, has := number(b[key])
	switch {
	case !had && !has, had && has && was == is:
	case !had, has && (is-was)*sense > 0:
		d.note(Breaking, where, key, a[key], b[key])
	default:
		d.note(Safe, where, key, a[key], b[key])
	}
}

// ── events, actions, searches ──

func (d *differ) event(where []string, a, b map[string]any) {
	d.scalars(Safe, where, a, b, "title")
	d.scalars(Look, where, a, b, "resource", "eventType", "exchange", "at", "permission")
	d.rest(where, a, b, "title", "resource", "eventType", "exchange", "at", "permission")
}

// action compares an action. One of another kind is another action: that is all that is said of it.
func (d *differ) action(where []string, a, b map[string]any) {
	if !same(a["kind"], b["kind"]) {
		d.note(Breaking, where, "kind", a["kind"], b["kind"])
		return
	}
	d.scalars(Safe, where, a, b, "title", "description", "icon", "tone", "confirm", "resource", "example")
	d.set(where, "from", a["from"], b["from"], Look, Look)
	d.scalars(Look, where, a, b, "to")
	d.call(where, object(a["call"]), object(b["call"]))
	d.values(append(slices.Clip(where), "input"), a["input"], b["input"], asInput)
	d.values(append(slices.Clip(where), "output"), a["output"], b["output"], asOutput)
	d.set(where, "does", a["does"], b["does"], Look, Look)
	d.set(where, "emits", a["emits"], b["emits"], Look, Look)
	d.things(append(slices.Clip(where), "refusals"), byKey(a["refusals"], "code"), byKey(b["refusals"], "code"), "", came(Look),
		func(at []string, x, y map[string]any) {
			d.scalars(Safe, at, x, y, "title")
			d.scalars(Look, at, x, y, "match")
		})
	d.undo(where, object(a["undo"]), object(b["undo"]))
	d.scalars(Look, where, a, b, "permission")
	d.flag(where, "hidden", a, b)
	switch {
	case same(a["retired"], b["retired"]):
	case nothing(b["retired"]):
		d.note(Safe, where, "retired", a["retired"], nil) // offered again
	default:
		d.note(Look, where, "retired", a["retired"], b["retired"]) // the flows that use it have to move
	}
	d.rest(where, a, b, "kind", "title", "description", "icon", "tone", "confirm", "resource", "example", "from", "to", "call",
		"input", "output", "does", "emits", "refusals", "undo", "permission", "hidden", "retired")
}

// call compares how an action is asked for. That it is safe to ask again, or that the answer is kept
// longer, is safe; anything else has to be looked at: what was sent before may not be right any more.
func (d *differ) call(where []string, a, b map[string]any) {
	for _, key := range slices.Sorted(maps.Keys(union(a, b))) {
		was, is := a[key], b[key]
		if same(was, is) {
			continue
		}
		class := Look
		if key == "idempotent" && is == true || key == "keptFor" && kept(is) > kept(was) {
			class = Safe
		}
		d.note(class, where, "call."+key, was, is)
	}
}

// kept is how long a key is remembered; 24 hours when nothing says so.
func kept(v any) time.Duration {
	s, _ := v.(string)
	switch {
	case s == "forever":
		return time.Duration(1<<63 - 1)
	case len(s) < 2:
		return 24 * time.Hour
	}
	n, err := strconv.Atoi(s[:len(s)-1])
	if err != nil {
		return 0
	}
	unit := map[byte]time.Duration{'m': time.Minute, 'h': time.Hour, 'd': 24 * time.Hour, 'w': 7 * 24 * time.Hour}[s[len(s)-1]]
	return time.Duration(n) * unit
}

// undo compares how an action is taken back. That it cannot be any more has to be looked at; that it can
// now is safe, and so are other words for why it cannot.
func (d *differ) undo(where []string, a, b map[string]any) {
	never := func(u map[string]any) bool { return !nothing(u["never"]) }
	switch {
	case same(a, b):
	case never(a) && never(b):
		d.note(Safe, where, "undo.never", a["never"], b["never"])
	case never(b):
		d.note(Look, where, "undo", a, b)
	case never(a):
		d.note(Safe, where, "undo", a, b)
	default:
		for _, key := range slices.Sorted(maps.Keys(union(a, b))) {
			class := Look
			if key == "title" {
				class = Safe
			}
			if !same(a[key], b[key]) {
				d.note(class, where, "undo."+key, a[key], b[key])
			}
		}
	}
}

func (d *differ) query(where []string, a, b map[string]any) {
	d.scalars(Safe, where, a, b, "title")
	d.scalars(Look, where, a, b, "resource", "call")
	d.set(where, "filters", a["filters"], b["filters"], Breaking, Safe)
	d.scalars(Look, where, a, b, "permission")
	d.rest(where, a, b, "title", "resource", "call", "filters", "permission")
}

// ── values ──

func object(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func union(a, b map[string]any) map[string]any {
	out := maps.Clone(a)
	if out == nil {
		out = map[string]any{}
	}
	maps.Copy(out, b)
	return out
}

// byKey is a list of objects by what each of them has at key.
func byKey(v any, key string) map[string]any {
	rows, _ := v.([]any)
	out := map[string]any{}
	for _, row := range rows {
		if o := object(row); o != nil {
			out[text(o[key])] = o
		}
	}
	return out
}

// texts are the texts of a list, or the one text there is, in order.
func texts(v any) []string {
	var out []string
	switch x := v.(type) {
	case string:
		out = []string{x}
	case []any:
		for _, s := range x {
			out = append(out, text(s))
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}

func number(v any) (float64, bool) {
	if v == nil {
		return 0, false
	}
	n, err := strconv.ParseFloat(text(v), 64)
	return n, err == nil
}

// nothing is a value that says nothing: absent, empty, or false.
func nothing(v any) bool { return empty(v) || v == false }

// same reports whether two values are the same, whatever the order of their members.
func same(a, b any) bool {
	if nothing(a) && nothing(b) {
		return true
	}
	x, err := Text(a)
	if err != nil {
		return false
	}
	y, err := Text(b)
	return err == nil && x == y
}

// ── words ──

var sections = map[string]string{"resources": "resource", "events": "event", "actions": "action", "queries": "search"}

var parts = map[string]string{"fields": "field", "input": "input", "output": "output", "options": "value", "refusals": "refusal",
	"filters": "filter", "from": "from", "does": "does", "emits": "emits"}

// Thing is what a change is about in words: action stock.productStock.reserve, input items.quantity. "" = the
// component itself.
func (c Change) Thing() string {
	if len(c.Where) < 2 {
		return ""
	}
	out := sections[c.Where[0]] + " " + c.Where[1]
	for i := 2; i+1 < len(c.Where); i += 2 {
		part, name := c.Where[i], c.Where[i+1]
		switch part {
		case "of":
			out += "." + name
			continue
		case "options", "does":
			name = strconv.Quote(name)
		}
		out += ", " + cmp.Or(parts[part], part) + " " + name
	}
	return out
}

// String is the change in one line: action stock.productStock.reserve, input quantity: min 1 → 2.
func (c Change) String() string {
	what := c.What
	switch c.What {
	case "gone":
	case "new":
		if c.Is != nil {
			what += ", " + text(c.Is)
		}
	default:
		what += " " + shown(c.Was) + " → " + shown(c.Is)
	}
	if thing := c.Thing(); thing != "" {
		return thing + ": " + what
	}
	return what
}

func shown(v any) string {
	if nothing(v) && v != false {
		return "none"
	}
	s, err := Text(v)
	if err != nil {
		return fmt.Sprint(v)
	}
	return s
}

// ── what flows use ──

// Used is what the flows in force, or still running, use of the components, as GET /catalog/used of the
// orchestrator answers (flow-api.md): actions with the inputs they are given, events, searches with the fields
// they look by, and kinds of record (<component>.<resource>) with the fields that are read of them. Flows,
// when there, say the same for each flow by its id, so that a change can say whom it hurts.
type Used struct {
	Actions   map[string][]string `json:"actions"`
	Events    map[string][]string `json:"events"`
	Queries   map[string][]string `json:"queries"`
	Resources map[string][]string `json:"resources"`
	Flows     map[string]*Used    `json:"flows"`
}

// ParseUsed reads what is used.
func ParseUsed(data []byte) (*Used, error) {
	var u Used
	if err := json.Unmarshal(data, &u); err != nil {
		return nil, fmt.Errorf("used: %w", err)
	}
	return &u, nil
}

// Whom says whether a change in the list of a component touches anything that is used, and the flows it is
// used by when they are known.
func (u *Used) Whom(component string, c Change) (touched bool, flows []string) {
	touched = u.touches(component, c)
	for _, id := range slices.Sorted(maps.Keys(u.Flows)) {
		if f := u.Flows[id]; f != nil && f.touches(component, c) {
			touched = true
			flows = append(flows, id)
		}
	}
	return touched, flows
}

func (u *Used) touches(component string, c Change) bool {
	if len(c.Where) < 2 {
		return u.anyOf(component)
	}
	name, rest := c.Where[1], c.Where[2:]
	switch c.Where[0] {
	case "events":
		_, ok := u.Events[name]
		return ok
	case "queries":
		by, ok := u.Queries[name]
		if ok && len(rest) == 2 && rest[0] == "filters" {
			return slices.Contains(by, rest[1])
		}
		return ok
	case "resources":
		read, ok := u.Resources[name]
		if ok && len(rest) >= 2 && rest[0] == "fields" {
			return slices.ContainsFunc(read, func(f string) bool { return overlap(f, rest[1]) })
		}
		return ok
	case "actions":
		given, ok := u.Actions[name]
		if !ok || len(rest) < 2 || rest[0] != "input" {
			return ok
		}
		if len(rest) == 2 && c.Class == Breaking && slices.Contains([]string{"new", "required", "default"}, c.What) {
			return !slices.Contains(given, rest[1]) // what they do not give, and have to now
		}
		return slices.Contains(given, rest[1])
	}
	return false
}

// anyOf reports whether anything of a component is used.
func (u *Used) anyOf(component string) bool {
	for _, names := range []map[string][]string{u.Actions, u.Events, u.Queries, u.Resources} {
		for name := range names {
			if strings.HasPrefix(name, component+".") {
				return true
			}
		}
	}
	return false
}

// overlap: one field is the other, or lies inside of it.
func overlap(a, b string) bool {
	inside := func(x, y string) bool { return strings.HasPrefix(x, y+".") || strings.HasPrefix(x, y+"[") }
	return a == b || inside(a, b) || inside(b, a)
}
