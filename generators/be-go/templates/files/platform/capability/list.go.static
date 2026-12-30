// Package capability reads what a component can do (capabilities/v1): it writes the request for an
// action or a search, says what an answer means, and leaves out what somebody may not see.
//
// These files are copied as they are to templates/files/platform/capability; a test keeps the two
// alike. generators/shared/capabilities/rules.mjs does the same in JavaScript, and vectors.json
// next to it is what both are held to.
package capability

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io/fs"
	"path"
	"slices"
	"strings"
	"unicode"
)

// List is what one component can do.
type List struct {
	Component string               `json:"component"`
	Title     string               `json:"title"`
	Language  string               `json:"language"`
	Revision  string               `json:"revision"`
	BasePath  string               `json:"basePath"`
	Server    *Server              `json:"server"`
	Resources map[string]*Resource `json:"resources"`
	Events    map[string]*Event    `json:"events"`
	Actions   map[string]*Action   `json:"actions"`
	Queries   map[string]*Query    `json:"queries"`

	raw []byte
}

// Server says where the API of another system is: the names of settings, never their values.
type Server struct {
	URLEnv    string `json:"urlEnv"`
	SecretEnv string `json:"secretEnv"`
}

// Resource is a kind of record.
type Resource struct {
	Title     string            `json:"title"`
	Path      string            `json:"path"`
	NameField Names             `json:"nameField"`
	Fields    map[string]*Field `json:"fields"`
	States    *States           `json:"states"`
}

// States says which field tells where a record stands.
type States struct {
	Field string `json:"field"`
}

// Event is something that is told when it happens.
type Event struct {
	Title      string `json:"title"`
	Resource   string `json:"resource"`
	EventType  string `json:"eventType"`
	Exchange   string `json:"exchange"`
	At         string `json:"at"`
	Permission string `json:"permission"`
}

// Action is something that can be done.
type Action struct {
	Title      string            `json:"title"`
	Resource   string            `json:"resource"`
	Kind       string            `json:"kind"`
	Call       Call              `json:"call"`
	Input      map[string]*Field `json:"input"`
	Output     map[string]*Field `json:"output"`
	Refusals   []Refusal         `json:"refusals"`
	Undo       Undo              `json:"undo"`
	Permission string            `json:"permission"`
	Example    map[string]any    `json:"example"`
	Emits      []string          `json:"emits"`
	Hidden     bool              `json:"hidden"`
}

// Query is a search.
type Query struct {
	Title      string   `json:"title"`
	Resource   string   `json:"resource"`
	Call       Call     `json:"call"`
	Filters    []string `json:"filters"`
	Permission string   `json:"permission"`
}

// Call is how it is asked for.
type Call struct {
	Method     string            `json:"method"`
	Path       string            `json:"path"`
	Headers    map[string]string `json:"headers"`
	Fixed      map[string]any    `json:"fixed"`
	Idempotent bool              `json:"idempotent"`
	KeyHeader  string            `json:"keyHeader"`
	KeptFor    string            `json:"keptFor"`
}

// Refusal is a no the caller can do something about. Match tells it apart in the answer of
// another system; a component of ours says its code.
type Refusal struct {
	Code  string `json:"code"`
	Title string `json:"title"`
	Match *struct {
		Status int    `json:"status"`
		At     string `json:"at"`
		Is     any    `json:"is"`
	} `json:"match"`
}

// Undo is the action that takes this one back, with its input as input.<name> or output.<name>;
// Never says why there is none.
type Undo struct {
	Action string            `json:"action"`
	Input  map[string]string `json:"input"`
	Never  string            `json:"never"`
}

// Field is a value: of a record, or one that an action takes or gives.
type Field struct {
	Type     string            `json:"type"`
	Title    string            `json:"title"`
	Options  []Option          `json:"options"`
	Open     bool              `json:"open"`
	To       Names             `json:"to"`
	Of       map[string]*Field `json:"of"`
	At       string            `json:"at"`
	Param    string            `json:"param"`
	Hidden   bool              `json:"hidden"`
	Personal bool              `json:"personal"`
	Required bool              `json:"required"`
	Default  any               `json:"default"`
	With     map[string]any    `json:"with"`
}

// This is the place of a row itself: a list of references has a reference in each row, and nothing
// around it.
const This = "this"

// Option is one value of a choice.
type Option struct {
	Value any    `json:"value"`
	Title string `json:"title"`
}

// Names is none, one or several names.
type Names []string

// UnmarshalJSON reads null, a text or a list of them.
func (n *Names) UnmarshalJSON(data []byte) error {
	var one *string
	if json.Unmarshal(data, &one) == nil {
		*n = nil
		if one != nil {
			*n = Names{*one}
		}
		return nil
	}
	return json.Unmarshal(data, (*[]string)(n))
}

// Parse reads the list of a component.
func Parse(data []byte) (*List, error) {
	l := &List{raw: data}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	if err := dec.Decode(l); err != nil {
		return nil, fmt.Errorf("capabilities: %w", err)
	}
	if l.Component == "" {
		return nil, fmt.Errorf("capabilities: this is no list of a component")
	}
	return l, nil
}

// Load reads the lists of all components: <component>/capabilities.json in fsys.
func Load(fsys fs.FS) (map[string]*List, error) {
	files, err := fs.Glob(fsys, "*/capabilities.json")
	if err != nil {
		return nil, err
	}
	out := map[string]*List{}
	for _, file := range files {
		data, err := fs.ReadFile(fsys, file)
		if err != nil {
			return nil, err
		}
		l, err := Parse(data)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", file, err)
		}
		if l.Component != path.Dir(file) {
			return nil, fmt.Errorf("%s: this is the list of %s", file, l.Component)
		}
		out[l.Component] = l
	}
	return out, nil
}

// Raw is the list as it was written.
func (l *List) Raw() []byte { return l.raw }

// For is the list with only what may agrees to: actions by their own permission; resources and
// their events by that to read the resource; searches by that to read the resource too, since
// what they find is told in its fields, and by their own. What is left stays in its order.
func (l *List) For(may func(permission string) bool) ([]byte, error) {
	readable := func(resource string) bool {
		r := l.Resources[resource]
		if r == nil {
			return false
		}
		return may(l.Component + ":" + strings.TrimPrefix(r.Path, "/") + ":read")
	}
	searchable := func(q *Query) bool { return q != nil && readable(q.Resource) && may(q.Permission) }
	keep := map[string]func(key string) bool{
		"resources": readable,
		"events":    func(key string) bool { e := l.Events[key]; return e != nil && readable(e.Resource) },
		"actions":   func(key string) bool { a := l.Actions[key]; return a != nil && may(a.Permission) },
		"queries":   func(key string) bool { return searchable(l.Queries[key]) },
	}
	return rewrite(l.raw, func(key string, value json.RawMessage) (json.RawMessage, bool, error) {
		wanted := keep[key]
		if wanted == nil {
			return value, true, nil
		}
		kept, err := rewrite(value, func(name string, v json.RawMessage) (json.RawMessage, bool, error) { return v, wanted(name), nil })
		return kept, true, err
	})
}

// rewrite goes through the members of a JSON object in their order, and writes those that fn keeps.
func rewrite(object []byte, fn func(key string, value json.RawMessage) (json.RawMessage, bool, error)) ([]byte, error) {
	dec := json.NewDecoder(bytes.NewReader(object))
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		return nil, fmt.Errorf("capabilities: an object was expected")
	}
	out := bytes.NewBufferString("{")
	for dec.More() {
		t, err := dec.Token()
		if err != nil {
			return nil, err
		}
		key, _ := t.(string)
		var value json.RawMessage
		if err := dec.Decode(&value); err != nil {
			return nil, err
		}
		value, keep, err := fn(key, value)
		if err != nil {
			return nil, err
		}
		if !keep {
			continue
		}
		if out.Len() > 1 {
			out.WriteByte(',')
		}
		name, _ := json.Marshal(key)
		out.Write(name)
		out.WriteByte(':')
		out.Write(value)
	}
	out.WriteByte('}')
	return out.Bytes(), nil
}

// Resource finds the kind of record a name of the list belongs to: of an event, an action, a
// search, or <component>.<resource>.
func (l *List) Resource(name string) *Resource {
	switch {
	case l.Events[name] != nil:
		return l.Resources[l.Events[name].Resource]
	case l.Queries[name] != nil:
		return l.Resources[l.Queries[name].Resource]
	case l.Actions[name] != nil:
		return l.Resources[l.Actions[name].Resource]
	}
	return l.Resources[strings.TrimPrefix(name, l.Component+".")]
}

// Target is the resource a reference leads to: the only one there is, or the one its
// @referredType names. "" = nobody here has it.
func (f *Field) Target(ref map[string]any) string {
	if len(f.To) == 1 {
		return f.To[0]
	}
	kind, _ := ref["@referredType"].(string)
	i := slices.IndexFunc(f.To, func(to string) bool { return kind != "" && strings.HasSuffix(to, "."+lowerFirst(kind)) })
	if i < 0 {
		return ""
	}
	return f.To[i]
}

func lowerFirst(s string) string {
	r := []rune(s)
	if len(r) > 0 {
		r[0] = unicode.ToLower(r[0])
	}
	return string(r)
}
