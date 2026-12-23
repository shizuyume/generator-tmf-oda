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
	"strings"
	"time"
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

// Errs collects validation messages.
type Errs struct{ msgs []string }

// Add records a message for a property path.
func (e *Errs) Add(path, format string, a ...any) {
	e.msgs = append(e.msgs, path+" "+fmt.Sprintf(format, a...))
}

// Messages returns the collected messages.
func (e *Errs) Messages() []string { return e.msgs }

// Empty reports whether nothing was recorded.
func (e *Errs) Empty() bool { return len(e.msgs) == 0 }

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
	if err := json.Unmarshal(raw, &f.V); err != nil {
		errs.Add(Path(parent, key), "must be %s", typeName(f.V))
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
		errs.Add(path, "is required")
	}
}

// NotNull records a message when a property is explicitly null (PATCH on a
// required property).
func NotNull[T any](f Field[T], path string, errs *Errs) {
	if f.Set && f.Null {
		errs.Add(path, "must not be null")
	}
}

// OneOf validates an enumerated string.
func OneOf(f Field[string], path string, allowed []string, errs *Errs) {
	if f.Has() && !slices.Contains(allowed, f.V) {
		errs.Add(path, "must be one of: %s", strings.Join(allowed, ", "))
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
		errs.Add(path, "must contain at least %d item(s)", min)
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
