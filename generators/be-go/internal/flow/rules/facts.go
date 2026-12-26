package rules

import (
	"slices"
	"strings"
	"time"

	"tmfoda/internal/when"
)

// Facts are the fields of a record by the names in the list of capabilities, wherever they are in the
// record itself. What the list does not name is not taken along.
func (c *Catalog) Facts(raw map[string]any, r *Resource, language string, zone *time.Location) map[string]any {
	if raw == nil || r == nil {
		return nil
	}
	out := factsOf(raw, r.Fields)
	for _, key := range []string{"id", "href", "@type"} {
		if v := raw[key]; !when.Empty(v) {
			out[key] = v
		}
	}
	if r.Fields.Get("name") == nil {
		if name := NameOf(out, r, language, zone); name != "" {
			out["name"] = name
		}
	}
	return out
}

func factsOf(raw map[string]any, fields *Fields) map[string]any {
	out := map[string]any{}
	if fields == nil {
		return out
	}
	for _, name := range fields.Names {
		f := fields.Get(name)
		if v := factOf(when.Read(raw, either(f.At, name)), f); !when.Empty(v) {
			put(out, name, v)
		}
	}
	return out
}

func factOf(v any, f *Field) any {
	switch f.Type {
	case "reference", "record":
		if m, ok := v.(map[string]any); ok {
			return referenceOf(m)
		}
	case "list":
		list, ok := v.([]any)
		if !ok || f.Of == nil {
			return v
		}
		out := make([]any, 0, len(list))
		for _, row := range list {
			m, ok := row.(map[string]any)
			if !ok {
				out = append(out, row)
				continue
			}
			one := factsOf(m, f.Of)
			if id := m["id"]; !when.Empty(id) && one["id"] == nil {
				one["id"] = id
			}
			out = append(out, one)
		}
		return out
	}
	return v
}

// referenceOf is a record or a reference as a reference: its id, its name, and what it refers to.
func referenceOf(m map[string]any) map[string]any {
	out := map[string]any{}
	for _, key := range []string{"id", "name"} {
		if v := m[key]; !when.Empty(v) {
			out[key] = v
		}
	}
	if to := m["@referredType"]; !when.Empty(to) {
		out["@referredType"] = to
	} else if is := m["@type"]; !when.Empty(is) {
		out["@referredType"] = is
	}
	if out["id"] == nil {
		return nil
	}
	return out
}

// put sets a value whose name may have dots, without changing what others hold.
func put(into map[string]any, name string, v any) {
	keys := strings.Split(name, ".")
	for _, key := range keys[:len(keys)-1] {
		inner, _ := into[key].(map[string]any)
		copied := map[string]any{}
		for k, x := range inner {
			copied[k] = x
		}
		into[key] = copied
		into = copied
	}
	into[keys[len(keys)-1]] = v
}

// NameOf is what people call a record: the fields the component says, or nothing.
func NameOf(facts map[string]any, r *Resource, language string, zone *time.Location) string {
	var out []string
	for _, name := range r.NameField {
		if said := Say(when.Read(facts, name), language, zone); said != "" {
			out = append(out, said)
		}
	}
	return strings.Join(out, ", ")
}

var months = map[string][]string{
	"id": {"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"},
	"en": {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"},
}

// Say is a value as people read it: a day in their language, a reference by its name.
func Say(v any, language string, zone *time.Location) string {
	names := months[language]
	if names == nil {
		names = months["en"]
	}
	if zone == nil {
		zone = time.UTC
	}
	if t, ok := when.Moment(v); ok {
		t = t.In(zone)
		clock := "15:04"
		if language == "id" {
			clock = "15.04"
		}
		return t.Format("2 ") + names[t.Month()-1] + t.Format(" 2006 "+clock)
	}
	if text, ok := v.(string); ok {
		if t, err := time.Parse(time.DateOnly, text); err == nil {
			return t.Format("2 ") + names[t.Month()-1] + t.Format(" 2006")
		}
	}
	said, _ := when.Value(map[string]any{"text": "{v}"}, when.Scope{Data: map[string]any{"v": v}})
	text, _ := said.(string)
	return text
}

// ── inputs, in the form a component asks for them ──

// fit gives inputs the types they have to have. bad is the first one that is missing or does not fit.
func (m *Machine) fit(in map[string]any, fields *Fields) (out map[string]any, bad string) {
	if fields == nil {
		return in, ""
	}
	out = map[string]any{}
	for _, name := range fields.Names {
		f := fields.Get(name)
		v := in[name]
		if when.Empty(v) {
			if f.Required && f.Default == nil {
				return nil, name
			}
			continue
		}
		fitting, ok := m.fitOne(v, f)
		if !ok {
			return nil, name
		}
		out[name] = fitting
	}
	return out, ""
}

func (m *Machine) fitOne(v any, f *Field) (any, bool) {
	if f.Type == "list" {
		return m.fitRows(v, f)
	}
	if list, ok := v.([]any); ok {
		if len(list) != 1 {
			return nil, false // which one?
		}
		v = list[0]
	}
	switch f.Type {
	case "reference", "record":
		if ref, ok := v.(map[string]any); ok {
			v = referenceOf(ref)
			return v, v.(map[string]any) != nil
		}
		return map[string]any{"id": v}, true
	case "text":
		if _, ok := v.(string); !ok {
			said, _ := when.Value(map[string]any{"text": "{v}"}, when.Scope{Data: map[string]any{"v": v}})
			return said, said != nil
		}
	case "number", "integer":
		n, ok := when.NumberOf(v)
		n = when.Plain(n)
		return n.JSON(), ok && (f.Type == "number" || !strings.Contains(n.String(), "."))
	case "money", "quantity":
		if _, ok := v.(map[string]any); !ok {
			n, ok := when.NumberOf(v)
			return map[string]any{map[string]string{"money": "value", "quantity": "amount"}[f.Type]: n.JSON()}, ok
		}
	case "date", "datetime":
		return m.fitTime(v, f.Type)
	}
	return v, true
}

func (m *Machine) fitRows(v any, f *Field) (any, bool) {
	list, ok := v.([]any)
	if !ok {
		list = []any{v}
	}
	if f.Of == nil {
		return list, true
	}
	out := make([]any, len(list))
	for i, row := range list {
		one, ok := row.(map[string]any)
		if !ok {
			return nil, false
		}
		fitting, bad := m.fit(one, f.Of)
		if bad != "" {
			return nil, false
		}
		out[i] = fitting
	}
	return out, true
}

// fitTime makes a day of a moment, or a moment of a day, where the application is.
func (m *Machine) fitTime(v any, want string) (any, bool) {
	zone := m.Zone
	if zone == nil {
		zone = time.UTC
	}
	t, isMoment := when.Moment(v)
	if !isMoment {
		text, _ := v.(string)
		day, err := time.ParseInLocation(time.DateOnly, text, zone)
		if err != nil {
			return nil, false
		}
		t = day
	}
	if want == "date" {
		return t.In(zone).Format(time.DateOnly), true
	}
	return t.UTC().Format(when.Instant), true
}

// ── what of a record a flow uses, so nothing else is kept ──

// Used are the names under each root that a flow reads: start, and steps.<id> with what is under them.
type Used map[string][]string

// Used finds what the flow reads.
func (d *Document) Used() Used {
	used := Used{}
	for _, path := range d.paths() {
		steps, ok := when.ParsePath(path)
		if !ok {
			continue
		}
		root := steps[0].Key
		rest := steps[1:]
		if root == "steps" && len(rest) > 0 {
			root, rest = "steps."+rest[0].Key, rest[1:]
		}
		for _, s := range rest {
			if !slices.Contains(used[root], s.Key) {
				used[root] = append(used[root], s.Key)
			}
			root += "." + s.Key
		}
	}
	return used
}

// Keep is a record with what is used under a root only, and what identifies it.
func (u Used) Keep(facts map[string]any, root string) map[string]any {
	if facts == nil {
		return nil
	}
	out := map[string]any{}
	for key, v := range facts {
		if key == "id" || key == "name" || key == "@type" || slices.Contains(u[root], key) {
			out[key] = v
		}
	}
	return out
}

// paths are all paths in a flow.
func (d *Document) paths() []string {
	reads := d.Start.reads()
	for i := range d.Stop {
		reads = append(reads, eventReads("stop", d.Stop[i].Event, d.Stop[i].Match, d.Stop[i].When)...)
	}
	reads = append(reads, whoReads("owner", d.Owner)...)
	for i := range d.Steps {
		if k := kinds[d.Steps[i].Type]; k != nil {
			reads = append(reads, k.reads(&d.Steps[i])...)
		}
	}
	var out []string
	for _, r := range reads {
		out = append(out, r.paths()...)
	}
	return out
}

func (s Start) reads() []read {
	out := []read{{at: "start.when", when: s.When, event: s.Event}}
	if s.About != "" {
		out = append(out, read{at: "start.about", path: s.About})
	}
	if key, ok := s.Key.(string); ok {
		out = append(out, read{at: "start.key", path: key})
	} else if s.Key != nil {
		out = append(out, read{at: "start.key", value: s.Key})
	}
	return out
}

// paths are the paths in one expression.
func (r read) paths() []string {
	var out []string
	if r.path != "" {
		out = append(out, r.path)
	}
	return append(append(out, pathsIn(r.value)...), pathsInWhen(r.when)...)
}

func pathsIn(expression any) []string {
	m, ok := expression.(map[string]any)
	if !ok {
		return nil
	}
	if from, ok := m["from"].(string); ok {
		return []string{from}
	}
	if said, ok := m["text"].(string); ok {
		return when.Slots(said)
	}
	if _, ok := m["value"]; ok {
		return nil
	}
	if each, ok := m["each"].(string); ok {
		only, _ := m["when"].(map[string]any)
		return append(append([]string{each}, pathsInWhen(only)...), pathsIn(m["as"])...)
	}
	var out []string
	for _, key := range sortedKeys(m) {
		out = append(out, pathsIn(m[key])...)
	}
	return out
}

func pathsInWhen(c map[string]any) []string {
	var out []string
	for _, group := range []string{"all", "any"} {
		list, _ := c[group].([]any)
		for _, x := range list {
			one, _ := x.(map[string]any)
			out = append(out, pathsInWhen(one)...)
		}
	}
	for _, each := range []string{"some", "every", "none", "field"} {
		if path, ok := c[each].(string); ok {
			out = append(out, path)
		}
	}
	if where, ok := c["where"].(map[string]any); ok {
		out = append(out, pathsInWhen(where)...)
	}
	for _, op := range when.Operators {
		sides, ok := c[op].([]any)
		if !ok {
			sides = []any{c[op]}
		}
		for _, side := range sides {
			out = append(out, pathsIn(side)...)
		}
	}
	return out
}

func isMissing(output map[string]any, path string) bool { return when.Empty(when.Read(output, path)) }
