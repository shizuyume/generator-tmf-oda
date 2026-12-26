package capability

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"net/url"
	"slices"
	"strconv"
	"strings"
)

// Request is what has to be sent. Path and Body are fixed texts: the same input always gives the
// same ones, so they can be kept and sent again as they are. The key that makes a repetition safe,
// who asks, and the correlation id are up to whoever sends it.
type Request struct {
	Method  string            `json:"method"`
	Path    string            `json:"path"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
}

// Problem says why there is no request: which input, and what is wrong with it.
type Problem struct {
	Input string // "" = the action or the search itself
	Code  string // unknown, required, type
}

func (p *Problem) Error() string {
	if p.Input == "" {
		return "capability: " + p.Code
	}
	return "capability: " + p.Input + ": " + p.Code
}

// Request writes the request for an action, or for a search without paging.
func (l *List) Request(name string, input map[string]any) (Request, error) {
	if a := l.Actions[name]; a != nil {
		return l.action(a, input)
	}
	return l.Search(name, input, Page{})
}

// Page is which part of what a search finds is wanted; 0 = as the component likes.
type Page struct {
	Offset, Limit int
	Sort          string
}

func (l *List) action(a *Action, input map[string]any) (Request, error) {
	if p := unknown(input, a.Input); p != nil {
		return Request{}, p
	}
	r := Request{Method: a.Call.Method, Path: strings.TrimSuffix(l.BasePath, "/") + a.Call.Path, Headers: map[string]string{"Content-Type": "application/json"}}
	maps.Copy(r.Headers, a.Call.Headers)
	body := map[string]any{}
	for _, key := range slices.Sorted(maps.Keys(a.Input)) {
		f, v := a.Input[key], input[key]
		if empty(v) {
			v = f.Default
		}
		if empty(v) {
			if f.Required {
				return Request{}, &Problem{Input: key, Code: "required"}
			}
			continue
		}
		if in := "{" + key + "}"; strings.Contains(r.Path, in) {
			id := idOf(v)
			if id == "" {
				return Request{}, &Problem{Input: key, Code: "type"}
			}
			r.Path = strings.ReplaceAll(r.Path, in, escape(id))
			continue
		}
		sent, p := f.sent(key, v)
		if p != nil {
			return Request{}, p
		}
		if err := Put(body, f.place(key), sent); err != nil {
			return Request{}, err
		}
	}
	for _, place := range slices.Sorted(maps.Keys(a.Call.Fixed)) {
		if err := fix(body, place, a.Call.Fixed[place]); err != nil {
			return Request{}, err
		}
	}
	text, err := Text(body)
	r.Body = text
	return r, err
}

// fix writes a value that is always the same. One that lies deeper is only written where there is
// something around it: what was not sent needs no type.
func fix(body map[string]any, place string, value any) error {
	if !strings.ContainsAny(place, ".[") {
		return Put(body, place, value)
	}
	return PutThere(body, place, func(row int) any {
		if value == "{n}" {
			return strconv.Itoa(row)
		}
		return value
	})
}

func unknown(input map[string]any, known map[string]*Field) *Problem {
	for _, key := range slices.Sorted(maps.Keys(input)) {
		if known[key] == nil && !empty(input[key]) {
			return &Problem{Input: key, Code: "unknown"}
		}
	}
	return nil
}

func (f *Field) place(key string) string {
	if f.At != "" {
		return f.At
	}
	return key
}

// sent is a value as the component wants it.
func (f *Field) sent(path string, v any) (any, *Problem) {
	switch f.Type {
	case "reference":
		return f.reference(path, v)
	case "list":
		return f.rows(path, v)
	}
	if _, isObject := v.(map[string]any); isObject != slices.Contains([]string{"money", "quantity", "period", "record"}, f.Type) {
		return nil, &Problem{Input: path, Code: "type"}
	}
	if _, isList := v.([]any); isList {
		return nil, &Problem{Input: path, Code: "type"}
	}
	return v, nil
}

// reference is { id, name, @referredType } and what the component wants beside it.
func (f *Field) reference(path string, v any) (any, *Problem) {
	id := idOf(v)
	if id == "" {
		return nil, &Problem{Input: path, Code: "type"}
	}
	out := maps.Clone(f.With)
	if out == nil {
		out = map[string]any{}
	}
	out["id"] = id
	if m, ok := v.(map[string]any); ok {
		for _, key := range []string{"name", "@referredType"} {
			if !empty(m[key]) {
				out[key] = m[key]
			}
		}
	}
	return out, nil
}

func (f *Field) rows(path string, v any) (any, *Problem) {
	rows, ok := v.([]any)
	if !ok {
		return nil, &Problem{Input: path, Code: "type"}
	}
	out := make([]any, 0, len(rows))
	for i, row := range rows {
		at := fmt.Sprintf("%s[%d]", path, i)
		given, ok := row.(map[string]any)
		if !ok {
			return nil, &Problem{Input: at, Code: "type"}
		}
		if p := unknown(given, f.Of); p != nil {
			return nil, &Problem{Input: at + "." + p.Input, Code: p.Code}
		}
		sent := map[string]any{}
		for _, key := range slices.Sorted(maps.Keys(f.Of)) {
			of, v := f.Of[key], given[key]
			if empty(v) {
				v = of.Default
			}
			if empty(v) {
				if of.Required {
					return nil, &Problem{Input: at + "." + key, Code: "required"}
				}
				continue
			}
			x, p := of.sent(at+"."+key, v)
			if p != nil {
				return nil, p
			}
			if err := Put(sent, of.place(key), x); err != nil {
				return nil, &Problem{Input: at + "." + key, Code: "type"}
			}
		}
		out = append(out, sent)
	}
	return out, nil
}

// Search writes the request for the records that have all these values. Every condition is sent as
// filter= (TMF630), one for each scope: a component refuses an attribute it does not know there,
// where it would not mind an unknown parameter and answer with everything.
func (l *List) Search(name string, where map[string]any, page Page) (Request, error) {
	q := l.Queries[name]
	if q == nil || l.Resources[q.Resource] == nil {
		return Request{}, &Problem{Input: "", Code: "unknown"}
	}
	fields := l.Resources[q.Resource].Fields
	var own, params []string
	for _, key := range slices.Sorted(maps.Keys(where)) {
		f, v := fields[key], where[key]
		if key == "id" && f == nil {
			f = &Field{Type: "text"}
		}
		if f == nil || (key != "id" && !slices.Contains(q.Filters, key)) {
			return Request{}, &Problem{Input: key, Code: "unknown"}
		}
		if empty(v) {
			return Request{}, &Problem{Input: key, Code: "required"}
		}
		if l.Server != nil {
			params = append(params, param(f.param(key), f.word(v)))
			continue
		}
		list, test, p := f.condition(key, v)
		switch {
		case p != nil:
			return Request{}, p
		case list == "":
			own = append(own, test)
		default:
			params = append(params, param("filter", list+"[?("+test+")]"))
		}
	}
	if len(own) > 0 {
		params = slices.Insert(params, 0, param("filter", "$[?("+strings.Join(own, " && ")+")]"))
	}
	if page.Limit > 0 {
		params = append(params, param("limit", strconv.Itoa(page.Limit)))
	}
	if page.Offset > 0 {
		params = append(params, param("offset", strconv.Itoa(page.Offset)))
	}
	if page.Sort != "" {
		params = append(params, param("sort", page.Sort))
	}
	r := Request{Method: q.Call.Method, Path: strings.TrimSuffix(l.BasePath, "/") + q.Call.Path, Headers: map[string]string{}}
	maps.Copy(r.Headers, q.Call.Headers)
	if len(params) > 0 {
		r.Path += "?" + strings.Join(params, "&")
	}
	return r, nil
}

func (f *Field) param(key string) string {
	if f.Param != "" {
		return f.Param
	}
	return f.place(key)
}

// condition is the test for a value, and the list whose rows it is about: "" = the record itself.
func (f *Field) condition(key string, v any) (list, test string, p *Problem) {
	steps, err := parsePlace(f.place(key))
	if err != nil {
		return "", "", &Problem{Input: key, Code: "type"}
	}
	if f.Type == "reference" {
		steps = append(steps, step{key: "id", index: -1})
	}
	var names, before []string
	fixed := ""
	for _, s := range steps {
		names = append(names, s.key)
		if s.index >= 0 || (list != "" && (s.every || s.name != "")) {
			return "", "", &Problem{Input: key, Code: "unknown"} // the first row, or a list in a list, cannot be looked for
		}
		if s.every || s.name != "" {
			before, names = names, nil
			list = strings.Join(before, ".")
			if s.name != "" {
				fixed = "@." + s.name + "==" + literal(s.is) + " && "
			}
		}
	}
	if len(names) == 0 {
		return "", "", &Problem{Input: key, Code: "unknown"}
	}
	word := literal(f.word(v))
	if slices.Contains([]string{"number", "integer", "boolean"}, f.Type) {
		word = f.word(v)
	}
	return list, fixed + "@." + strings.Join(names, ".") + "==" + word, nil
}

// word is a value as it is written in an address.
func (f *Field) word(v any) string {
	if f.Type == "reference" {
		return idOf(v)
	}
	if n, ok := v.(float64); ok {
		return strconv.FormatFloat(n, 'f', -1, 64)
	}
	return fmt.Sprint(v)
}

func literal(s string) string {
	return "'" + strings.NewReplacer(`\`, `\\`, `'`, `\'`).Replace(s) + "'"
}

func param(name, value string) string { return escape(name) + "=" + escape(value) }

// escape writes everything but letters, digits and -._~ as %XX, as rules.mjs does.
func escape(s string) string { return strings.ReplaceAll(url.QueryEscape(s), "+", "%20") }

// idOf is the id of a reference, or a text that is one.
func idOf(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case json.Number:
		return x.String()
	case map[string]any:
		if _, deep := x["id"].(map[string]any); !deep && x["id"] != nil {
			return idOf(x["id"])
		}
	}
	return ""
}

// empty is what says nothing: absent, null, only spaces, a list or an object without content.
func empty(v any) bool {
	switch x := v.(type) {
	case nil:
		return true
	case string:
		return strings.TrimSpace(x) == ""
	case []any:
		return len(x) == 0
	case map[string]any:
		return len(x) == 0
	}
	return false
}

// Text writes JSON the same way every time: keys in order at every level, no spaces, and no
// character escaped that need not be. (U+2028 and U+2029 are, as encoding/json has it.)
func Text(v any) (string, error) {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if err := e.Encode(v); err != nil {
		return "", err
	}
	return strings.TrimSuffix(b.String(), "\n"), nil
}
