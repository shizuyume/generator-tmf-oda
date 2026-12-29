package rules

import (
	"bytes"
	"encoding/json"
	"regexp"
	"slices"
	"strings"

	"tmfoda/internal/when"
)

// yamlOrder is how the keys of a flow are written, whatever they are inside of. Others follow by name.
var yamlOrder = []string{"apiVersion", "kind", "name", "title", "description", "owner", "start", "stop", "defaults", "steps", "view",
	"id", "type", "event", "manual", "ask", "schedule", "action", "find", "flow", "who", "except", "due", "remind", "show", "input", "where", "take",
	"branches", "otherwise", "outcomes", "rows", "atOnce", "do", "for", "until", "match", "since", "when", "about", "key", "retry", "refused", "failed", "none",
	"overdue", "undo", "stopped", "field", "from", "or", "plus", "minus", "each", "as", "text", "value", "note", "next", "join"}

// ToYAML writes a flow as a file for specs/: the same flow always gives the same text.
func ToYAML(document []byte) ([]byte, error) {
	var v map[string]any
	if err := decode(document, &v); err != nil {
		return nil, err
	}
	var b bytes.Buffer
	yamlMap(&b, v, 0)
	return b.Bytes(), nil
}

func yamlKeys(m map[string]any) []string {
	keys := sortedKeys(m)
	at := func(k string) int {
		if i := slices.Index(yamlOrder, k); i >= 0 {
			return i
		}
		return len(yamlOrder)
	}
	slices.SortStableFunc(keys, func(a, b string) int { return at(a) - at(b) })
	return keys
}

func yamlMap(b *bytes.Buffer, m map[string]any, depth int) {
	for i, key := range yamlKeys(m) {
		if i > 0 || depth == 0 {
			b.WriteString(strings.Repeat("  ", depth))
		}
		b.WriteString(yamlText(key))
		b.WriteByte(':')
		yamlValue(b, m[key], depth+1)
	}
}

// yamlValue writes what stands behind a key: small things on the same line, others below.
func yamlValue(b *bytes.Buffer, v any, depth int) {
	if line, ok := yamlLine(v); ok {
		b.WriteString(" " + line + "\n")
		return
	}
	b.WriteByte('\n')
	switch x := v.(type) {
	case map[string]any:
		b.WriteString(strings.Repeat("  ", depth))
		yamlMap(b, x, depth)
	case []any:
		for _, one := range x {
			b.WriteString(strings.Repeat("  ", depth) + "- ")
			if line, ok := yamlLine(one); ok {
				b.WriteString(line + "\n")
			} else if m, ok := one.(map[string]any); ok {
				yamlMap(b, m, depth+1)
			} else {
				b.WriteString(yamlFlow(one) + "\n")
			}
		}
	}
}

const longestLine = 100

// yamlLine is a value on one line, when it is short enough to be read there.
func yamlLine(v any) (string, bool) {
	line := yamlFlow(v)
	switch x := v.(type) {
	case map[string]any:
		return line, len(x) == 0 || len(line) <= longestLine
	case []any:
		return line, len(x) == 0 || len(line) <= longestLine
	}
	return line, true
}

func yamlFlow(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case string:
		return yamlText(x)
	case map[string]any:
		parts := make([]string, 0, len(x))
		for _, key := range yamlKeys(x) {
			parts = append(parts, yamlText(key)+": "+yamlFlow(x[key]))
		}
		if len(parts) == 0 {
			return "{}"
		}
		return "{ " + strings.Join(parts, ", ") + " }"
	case []any:
		parts := make([]string, len(x))
		for i, one := range x {
			parts[i] = yamlFlow(one)
		}
		return "[" + strings.Join(parts, ", ") + "]"
	}
	data, _ := json.Marshal(v)
	return string(data)
}

// plainText needs no quotes in YAML: it cannot be taken for a number, a date, or anything else.
var plainText = regexp.MustCompile(`^[A-Za-z_@][A-Za-z0-9_@./%()+-]*( [A-Za-z0-9_@./%()+-]+)*$`)

var yamlWords = []string{"true", "false", "null", "yes", "no", "on", "off", "y", "n"}

func yamlText(s string) string {
	if plainText.MatchString(s) && !strings.HasPrefix(s, "@") && !slices.Contains(yamlWords, strings.ToLower(s)) {
		return s
	}
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	_ = e.Encode(s) // a JSON text is a YAML text
	return strings.TrimSpace(b.String())
}

// Names are what a flow uses of the components: the names of actions, events, searches and kinds of
// record, each with the fields it uses of them. With them one can tell whether a change would break it.
func (d *Document) Names(cat *Catalog) map[string]map[string][]string {
	out := map[string]map[string][]string{"actions": {}, "events": {}, "queries": {}, "resources": {}}
	add := func(kind, name string, fields ...string) {
		if name == "" {
			return
		}
		for _, f := range append([]string(nil), fields...) {
			if !slices.Contains(out[kind][name], f) {
				out[kind][name] = append(out[kind][name], f)
			}
		}
		if out[kind][name] == nil {
			out[kind][name] = []string{}
		}
		slices.Sort(out[kind][name])
	}
	add("events", d.Start.Event)
	for _, s := range d.Stop {
		add("events", s.Event)
	}
	for _, s := range d.Steps {
		add("actions", s.Action, sortedKeys(s.Input)...)
		add("queries", s.Find, sortedKeys(s.Where)...)
		add("events", s.Event)
		if s.Undo != nil {
			add("actions", s.Undo.Action, sortedKeys(s.Undo.Input)...)
		}
	}
	t := Typing{Doc: d, Cat: cat}
	for _, path := range d.paths() {
		steps, ok := when.ParsePath(path)
		if !ok {
			continue
		}
		for n := 1; n < len(steps); n++ { // the record that the next key is a field of
			if v, ok := t.At(pathOf(steps[:n]), Place{}); ok && v.Record != nil {
				add("resources", v.Record.Name, steps[n].Key)
			}
		}
	}
	return out
}

func pathOf(steps []when.Step) string {
	keys := make([]string, len(steps))
	for i, s := range steps {
		keys[i] = s.Key
	}
	return strings.Join(keys, ".")
}

// AboutKind is the path of the record that a process is about when the flow itself says where it is, or
// the kind of record that starts it.
func (d *Document) AboutKind() string { return d.aboutResource() }
