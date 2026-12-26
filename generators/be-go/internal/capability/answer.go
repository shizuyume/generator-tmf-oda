package capability

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"tmfoda/internal/when"
)

// What an answer means for whoever asked.
const (
	Done    = "done"    // it happened, or was found
	Refused = "refused" // a no that is known: Code is one of the refusals of the action
	Wrong   = "wrong"   // the request is not as it should be, or a right is missing; asking again does not help
	Unsure  = "unsure"  // no answer, or not now: ask again with the same key and the same text
)

// Answer is what came of a request.
type Answer struct {
	Outcome string           `json:"outcome"`
	Code    string           `json:"code,omitempty"`    // which refusal, or in one word what is wrong
	Output  map[string]any   `json:"output,omitempty"`  // of an action, by the names of the list
	Rows    []map[string]any `json:"rows,omitempty"`    // of a search, by the names of the list
	Total   int              `json:"total,omitempty"`   // how many there are, beyond Rows
	Message string           `json:"message,omitempty"` // what the component says, for the log
	After   time.Duration    `json:"-"`                 // how long it wants to be left alone
}

// Read says what an answer to an action or a search means. status 0 = there was none.
func (l *List) Read(name string, status int, header http.Header, body []byte) Answer {
	var said any
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber()
	broken := dec.Decode(&said) != nil
	if status >= 200 && status < 300 {
		if broken && len(bytes.TrimSpace(body)) > 0 {
			return Answer{Outcome: Unsure, Message: "the answer is no JSON"}
		}
		return l.done(name, header, said)
	}
	a := Answer{Outcome: Wrong, Message: text(when.Read(said, "message")), After: after(header)}
	switch {
	case status == 0, status >= 500, status == http.StatusRequestTimeout, status == http.StatusTooManyRequests:
		a.Outcome = Unsure
		a.Code = text(when.Read(said, "problem"))
		return a
	case l.Actions[name] != nil:
		if code := l.Actions[name].refusal(status, said); code != "" {
			a.Outcome, a.Code = Refused, code
			return a
		}
	}
	a.Code = text(when.Read(said, "problem"))
	for _, code := range when.Resolve(said, "errors.code") {
		if a.Code == "" {
			a.Code = text(code)
		}
	}
	return a
}

func after(header http.Header) time.Duration {
	n, err := strconv.Atoi(header.Get("Retry-After"))
	if err != nil || n < 0 {
		return 0
	}
	return time.Duration(n) * time.Second
}

// refusal is the code of the no that an answer is; "" = none that is known.
func (a *Action) refusal(status int, said any) string {
	codes := []string{text(when.Read(said, "problem"))}
	for _, code := range when.Resolve(said, "errors.code") {
		codes = append(codes, text(code))
	}
	for _, r := range a.Refusals {
		m := r.Match
		if m == nil {
			if slices.Contains(codes, r.Code) {
				return r.Code
			}
			continue
		}
		if (m.Status == 0 || m.Status == status) && (m.At == "" || text(when.Read(said, m.At)) == text(m.Is)) {
			return r.Code
		}
	}
	return ""
}

func text(v any) string {
	if v == nil {
		return ""
	}
	return fmt.Sprint(v)
}

func (l *List) done(name string, header http.Header, said any) Answer {
	a := Answer{Outcome: Done}
	if q := l.Queries[name]; q != nil {
		rows, isList := said.([]any)
		if !isList && said != nil {
			rows = []any{said}
		}
		r := l.Resources[q.Resource]
		a.Rows = make([]map[string]any, 0, len(rows))
		for _, row := range rows {
			if doc, ok := row.(map[string]any); ok && r != nil {
				a.Rows = append(a.Rows, r.Named(doc))
			}
		}
		a.Total = len(a.Rows)
		if n, err := strconv.Atoi(header.Get("X-Total-Count")); err == nil {
			a.Total = n
		}
		return a
	}
	act := l.Actions[name]
	if act == nil {
		return a
	}
	a.Output = map[string]any{}
	for _, key := range slices.Sorted(maps.Keys(act.Output)) {
		f := act.Output[key]
		var v any
		switch at, isHeader := strings.CutPrefix(f.At, "header:"); {
		case isHeader:
			if h := header.Get(at); h != "" {
				v = h
			}
		case f.At == "":
			v = said
		default:
			v = when.Read(said, f.At)
		}
		if v = l.named(f, v); v != nil {
			a.Output[key] = v
		}
	}
	return a
}

// named is a value with the names of the list in it.
func (l *List) named(f *Field, v any) any {
	doc, ok := v.(map[string]any)
	if f.Type != "record" || !ok {
		return f.named(v)
	}
	if r := l.Resource(f.Target(doc)); r != nil {
		return r.Named(doc)
	}
	return v
}

func (f *Field) named(v any) any {
	switch f.Type {
	case "reference":
		return reference(v)
	case "list":
		rows, ok := v.([]any)
		if !ok {
			return nil
		}
		out := make([]any, 0, len(rows))
		for _, row := range rows {
			if doc, ok := row.(map[string]any); ok {
				out = append(out, names(doc, f.Of))
			}
		}
		return out
	}
	return v
}

// reference is what counts of one: { id, name, @referredType }.
func reference(v any) any {
	id := idOf(v)
	if id == "" {
		return nil
	}
	out := map[string]any{"id": id}
	if m, ok := v.(map[string]any); ok {
		for _, key := range []string{"name", "@referredType"} {
			if !empty(m[key]) {
				out[key] = m[key]
			}
		}
	}
	return out
}

func names(doc map[string]any, fields map[string]*Field) map[string]any {
	out := map[string]any{}
	for _, key := range slices.Sorted(maps.Keys(fields)) {
		f := fields[key]
		var is any = doc
		if f.place(key) != This {
			is = when.Read(doc, f.place(key))
		}
		if v := f.named(is); v != nil {
			_ = Put(out, key, v) // a key with dots is a place of its own
		}
	}
	return out
}

// Named is a record with the names of the list: its id, the fields the list has, and the short
// names of those that lie deep. What the list does not have stays out.
func (r *Resource) Named(doc map[string]any) map[string]any {
	out := names(doc, r.Fields)
	if id := idOf(doc["id"]); id != "" {
		out["id"] = id
	}
	return out
}

// Called is what people know a record by: the fields nameField names, with commas between them;
// two texts in a row are one name (Budi Santoso) and need none. named is the record as Named gives
// it. "" = it has none of them.
func (l *List) Called(resource string, named map[string]any, zone *time.Location) string {
	r := l.Resource(resource)
	if r == nil {
		return ""
	}
	out, before := "", ""
	for _, key := range r.NameField {
		f := r.Fields[key]
		if f == nil {
			continue
		}
		s := f.words(when.Read(named, key), l.Language, zone)
		switch {
		case s == "":
			continue
		case out == "":
			out = s
		case before == "text" && f.Type == "text":
			out += " " + s
		default:
			out += ", " + s
		}
		before = f.Type
	}
	return out
}

// Reference is how another record refers to this one. doc is the record as the component has it.
func (l *List) Reference(resource string, doc map[string]any, zone *time.Location) map[string]any {
	r := l.Resource(resource)
	if r == nil {
		return nil
	}
	out := map[string]any{"id": idOf(doc["id"])}
	if s := l.Called(resource, r.Named(doc), zone); s != "" {
		out["name"] = s
	}
	if kind, _ := doc["@type"].(string); kind != "" {
		out["@referredType"] = kind
	}
	return out
}

var months = map[string][]string{
	"id": {"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"},
	"en": {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"},
}

// words is a value as people read it.
func (f *Field) words(v any, language string, zone *time.Location) string {
	if empty(v) {
		return ""
	}
	switch f.Type {
	case "choice":
		for _, o := range f.Options {
			if text(o.Value) == text(v) {
				return o.Title
			}
		}
	case "reference":
		m, _ := v.(map[string]any)
		return strings.TrimSpace(text(m["name"]))
	case "datetime", "date":
		at, err := time.Parse(time.RFC3339, text(v))
		if err != nil {
			if at, err = time.Parse(time.DateOnly, text(v)); err != nil {
				return ""
			}
		} else if zone != nil {
			at = at.In(zone)
		}
		m := months[language]
		if m == nil {
			m = months["en"]
		}
		day := fmt.Sprintf("%d %s %d", at.Day(), m[at.Month()-1], at.Year())
		if f.Type == "date" {
			return day
		}
		if language == "id" {
			return day + at.Format(" 15.04")
		}
		return day + at.Format(" 15:04")
	case "money", "quantity", "period", "list", "record":
		return ""
	}
	return strings.TrimSpace(text(v))
}
