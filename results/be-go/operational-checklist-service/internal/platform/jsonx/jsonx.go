// Package jsonx decodes request bodies key by key. Unlike decoding straight into
// a struct it keeps three states per property: absent, null and set. PATCH needs
// that (an absent key keeps a value, null clears it), and every type error can
// name the exact property path.
package jsonx

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// Obj is one JSON object with undecoded values.
type Obj map[string]json.RawMessage

// Field is a decoded property.
type Field[T any] struct {
	Set  bool // the key was present (possibly null)
	Null bool // the value was JSON null
	V    T
}

// Has reports whether the property carries a non-null value.
func (f Field[T]) Has() bool { return f.Set && !f.Null }

// Ptr is the value as a nullable column keeps it: nil when there is none.
func (f Field[T]) Ptr() *T {
	if !f.Has() {
		return nil
	}
	return &f.V
}

// Or is Ptr with a value for when there is none.
func (f Field[T]) Or(initial T) *T {
	if !f.Has() {
		return &initial
	}
	return &f.V
}

// Assign notes in set what a PATCH says about a column: its value, NULL, or nothing when the
// property was not sent.
func Assign[T any](set map[string]any, column string, f Field[T]) {
	if !f.Set {
		return
	}
	if f.Null {
		set[column] = nil
		return
	}
	set[column] = f.V
	if raw, ok := any(f.V).(json.RawMessage); ok {
		set[column] = string(raw) // as text, which the driver takes for jsonb
	}
}

// Give is Assign for a step, where a blank text is none. It reports whether there is a value.
func Give[T any](set map[string]any, column string, f Field[T]) bool {
	if text, ok := any(f.V).(string); ok && strings.TrimSpace(text) == "" {
		f.Null = true
	}
	Assign(set, column, f)
	return f.Has()
}

// Problem is what is wrong with one property.
type Problem struct {
	Path    string `json:"path"`
	Message string `json:"message"`
	// Code and Params say the same to a program, where one is expected to know.
	Code   string            `json:"code,omitempty"`
	Params map[string]string `json:"params,omitempty"`
}

// Errs collects validation problems.
type Errs struct{ list []Problem }

// Add records a message for a property path.
func (e *Errs) Add(path, format string, a ...any) {
	e.list = append(e.list, Problem{Path: path, Message: fmt.Sprintf(format, a...)})
}

// AddCode records a message a program can read as well.
func (e *Errs) AddCode(path, code string, params map[string]string, format string, a ...any) {
	e.list = append(e.list, Problem{Path: path, Message: fmt.Sprintf(format, a...), Code: code, Params: params})
}

// Problems returns what was recorded.
func (e *Errs) Problems() []Problem { return e.list }

// Messages returns the problems as sentences, "<path> <message>".
func (e *Errs) Messages() []string {
	out := make([]string, len(e.list))
	for i, p := range e.list {
		out[i] = p.Path + " " + p.Message
	}
	return out
}

// Empty reports whether nothing was recorded.
func (e *Errs) Empty() bool { return len(e.list) == 0 }

// Path joins a parent path and a key.
func Path(parent, key string) string {
	if parent == "" {
		return key
	}
	return parent + "." + key
}

// Index joins a parent path and an array index.
func Index(parent string, i int) string { return fmt.Sprintf("%s[%d]", parent, i) }

// ParseObject decodes a request body that must be a JSON object.
func ParseObject(data []byte) (Obj, error) {
	data = bytes.TrimSpace(data)
	if len(data) == 0 {
		return nil, fmt.Errorf("request body is empty")
	}
	if !utf8.Valid(data) {
		return nil, fmt.Errorf("request body is not valid UTF-8")
	}
	if data[0] != '{' {
		return nil, fmt.Errorf("request body must be a JSON object")
	}
	var o Obj
	dec := json.NewDecoder(bytes.NewReader(data))
	if err := dec.Decode(&o); err != nil {
		return nil, fmt.Errorf("request body is not valid JSON: %v", err)
	}
	if dec.More() {
		return nil, fmt.Errorf("request body has trailing data")
	}
	return o, nil
}

// hasNUL finds the escape \u0000, which PostgreSQL stores neither in text nor in
// jsonb, in a JSON value.
func hasNUL(raw json.RawMessage) bool {
	for i := 0; ; i += 6 {
		j := bytes.Index(raw[i:], []byte(`\u0000`))
		if j < 0 {
			return false
		}
		i += j
		slashes := 0
		for k := i - 1; k >= 0 && raw[k] == '\\'; k-- {
			slashes++
		}
		if slashes%2 == 0 { // an odd number: the backslash itself is escaped
			return true
		}
	}
}

func isNull(raw json.RawMessage) bool { return bytes.Equal(bytes.TrimSpace(raw), []byte("null")) }

// Get decodes a scalar property. Types: string, int64, float64, bool,
// time.Time (RFC 3339), json.RawMessage (any JSON).
func Get[T any](o Obj, key, parent string, errs *Errs) Field[T] {
	var f Field[T]
	raw, ok := o[key]
	if !ok {
		return f
	}
	f.Set = true
	if isNull(raw) {
		f.Null = true
		return f
	}
	if hasNUL(raw) {
		errs.Add(Path(parent, key), "must not contain null characters")
		f.Set = false
		return f
	}
	if err := json.Unmarshal(raw, &f.V); err != nil {
		errs.AddCode(Path(parent, key), "type", nil, "must be %s", typeName(f.V))
		f.Set = false
	}
	return f
}

// GetObject decodes a nested object with decode.
func GetObject[T any](o Obj, key, parent string, errs *Errs, decode func(Obj, string, *Errs) T) Field[T] {
	var f Field[T]
	raw, ok := o[key]
	if !ok {
		return f
	}
	f.Set = true
	if isNull(raw) {
		f.Null = true
		return f
	}
	var child Obj
	if err := json.Unmarshal(raw, &child); err != nil || child == nil {
		errs.Add(Path(parent, key), "must be an object")
		f.Set = false
		return f
	}
	f.V = decode(child, Path(parent, key), errs)
	return f
}

// MaxItems is the most elements a list of a request may have.
const MaxItems = 1000

// GetArray decodes an array of objects with decode.
func GetArray[T any](o Obj, key, parent string, errs *Errs, decode func(Obj, string, *Errs) T) Field[[]T] {
	var f Field[[]T]
	raw, ok := o[key]
	if !ok {
		return f
	}
	f.Set = true
	if isNull(raw) {
		f.Null = true
		return f
	}
	var items []json.RawMessage
	if err := json.Unmarshal(raw, &items); err != nil {
		errs.Add(Path(parent, key), "must be an array")
		f.Set = false
		return f
	}
	if len(items) > MaxItems {
		errs.AddCode(Path(parent, key), "items-max", number("max", MaxItems), "must contain at most %d items", MaxItems)
		return f
	}
	f.V = make([]T, 0, len(items))
	for i, it := range items {
		var child Obj
		p := Index(Path(parent, key), i)
		if err := json.Unmarshal(it, &child); err != nil || child == nil {
			errs.Add(p, "must be an object")
			continue
		}
		f.V = append(f.V, decode(child, p, errs))
	}
	return f
}

// Required records a message when a required property is absent or null.
func Required[T any](f Field[T], path string, errs *Errs) {
	if !f.Has() {
		errs.AddCode(path, "required", nil, "is required")
	}
}

// NotBlank refuses a text without a single visible character.
func NotBlank(f Field[string], path string, errs *Errs) {
	if f.Has() && strings.TrimSpace(f.V) == "" {
		errs.AddCode(path, "required", nil, "must not be blank")
	}
}

// Shape validates a text that stands for a day (date) or an hour of the day (time).
func Shape(f Field[string], path, kind string, errs *Errs) {
	layout, example := time.DateOnly, "2027-01-31"
	if kind == "time" {
		layout, example = "15:04", "06:00"
	}
	if !f.Has() {
		return
	}
	if _, err := time.Parse(layout, f.V); err != nil || len(f.V) != len(example) {
		errs.AddCode(path, "type", map[string]string{"type": kind}, "must be a %s such as %s", kind, example)
	}
}

func number(name string, n int) map[string]string { return map[string]string{name: strconv.Itoa(n)} }

// NotNull records a message when a property is explicitly null (PATCH on a
// required property).
func NotNull[T any](f Field[T], path string, errs *Errs) {
	if f.Set && f.Null {
		errs.AddCode(path, "required", nil, "must not be null")
	}
}

// MaxLength validates that a text fits its column.
func MaxLength(f Field[string], path string, max int, errs *Errs) {
	if f.Has() && utf8.RuneCountInString(f.V) > max {
		errs.AddCode(path, "max-length", number("max", max), "must be at most %d characters long", max)
	}
}

// ID validates an id chosen by the client: it becomes part of an address.
func ID(f Field[string], path string, max int, errs *Errs) {
	if !f.Has() || f.V == "" {
		return
	}
	MaxLength(f, path, max, errs)
	bad := func(r rune) bool { return r <= ' ' || r == 0x7f || strings.ContainsRune(`/\?#%`, r) }
	if f.V == "." || f.V == ".." || strings.ContainsFunc(f.V, bad) {
		errs.Add(path, `must not contain spaces or any of / \ ? # %%`)
	}
}

// OneOf validates an enumerated string.
func OneOf(f Field[string], path string, allowed []string, errs *Errs) {
	if f.Has() && !slices.Contains(allowed, f.V) {
		errs.AddCode(path, "option", nil, "must be one of: %s", strings.Join(allowed, ", "))
	}
}

// JSONKind validates that a free-form property is an object or an array.
func JSONKind(f Field[json.RawMessage], path string, array bool, errs *Errs) {
	if !f.Has() {
		return
	}
	first := bytes.TrimSpace(f.V)
	switch {
	case array && (len(first) == 0 || first[0] != '['):
		errs.Add(path, "must be an array")
	case !array && (len(first) == 0 || first[0] != '{'):
		errs.Add(path, "must be an object")
	}
}

// MinItems validates the size of a present, non-null array.
func MinItems[T any](f Field[[]T], path string, min int, errs *Errs) {
	if min > 0 && f.Has() && len(f.V) < min {
		errs.AddCode(path, "items-min", number("min", min), "must contain at least %d item(s)", min)
	}
}

func typeName(v any) string {
	switch v.(type) {
	case string:
		return "a string"
	case int64:
		return "an integer"
	case float64:
		return "a number"
	case bool:
		return "a boolean"
	case time.Time:
		return "a date-time (RFC 3339)"
	default:
		return "valid JSON"
	}
}

// Keep returns the properties of o listed in allowed (the create or update
// payload schema); other keys are ignored, as the NestJS output does. A nil
// allowed list keeps everything.
func Keep(o Obj, allowed []string) Obj {
	if allowed == nil {
		return o
	}
	out := make(Obj, len(o))
	for _, k := range allowed {
		if v, ok := o[k]; ok {
			out[k] = v
		}
	}
	return out
}
