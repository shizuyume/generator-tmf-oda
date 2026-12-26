package capability

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

type sharedCase struct {
	What, Case, List, Name string
	Input                  map[string]any
	Page                   Page
	Status                 int
	Headers                map[string]string
	Said                   json.RawMessage
	Doc                    map[string]any
	Zone                   string
	May                    []string
	Is                     any
	Problem                *struct{ Input, Code string }
}

func shared(t *testing.T) (map[string]*List, []sharedCase) {
	t.Helper()
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var all struct {
		Lists map[string]json.RawMessage
		Cases []sharedCase
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	if err := dec.Decode(&all); err != nil {
		t.Fatal(err)
	}
	lists := map[string]*List{}
	for name, raw := range all.Lists {
		if lists[name], err = Parse(raw); err != nil {
			t.Fatal(err)
		}
	}
	return lists, all.Cases
}

// loose is a value as JSON has it, so that what Go and the cases say can be compared.
func loose(t *testing.T, v any) any {
	t.Helper()
	data, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	var out any
	if err := dec.Decode(&out); err != nil {
		t.Fatal(err)
	}
	return out
}

// What the browser does with rules.mjs, to the letter.
func TestSharedCases(t *testing.T) {
	lists, cases := shared(t)
	for _, c := range cases {
		l := lists[c.List]
		got, err := c.run(l)
		if c.Problem != nil {
			var p *Problem
			if !errors.As(err, &p) || p.Input != c.Problem.Input || p.Code != c.Problem.Code {
				t.Errorf("%s: %s: %v, want %+v", c.What, c.Case, err, *c.Problem)
			}
			continue
		}
		if err != nil {
			t.Errorf("%s: %s: %v", c.What, c.Case, err)
			continue
		}
		if have, want := loose(t, got), loose(t, c.Is); !reflect.DeepEqual(have, want) {
			t.Errorf("%s: %s:\n have %v\n want %v", c.What, c.Case, have, want)
		}
	}
	if len(cases) < 40 {
		t.Errorf("only %d cases", len(cases))
	}
}

func (c sharedCase) run(l *List) (any, error) {
	switch c.What {
	case "request":
		return l.Request(c.Name, c.Input)
	case "search":
		return l.Search(c.Name, c.Input, c.Page)
	case "answer":
		header := http.Header{}
		for k, v := range c.Headers {
			header.Set(k, v)
		}
		return answered(l.Read(c.Name, c.Status, header, c.Said)), nil
	case "reference":
		zone, err := time.LoadLocation(c.Zone)
		return l.Reference(c.Name, c.Doc, zone), err
	case "allowed":
		data, err := l.For(func(p string) bool { return slices.Contains(c.May, p) })
		if err != nil {
			return nil, err
		}
		return members(data)
	}
	return nil, errors.New("there is no such case")
}

// answered is an answer without what is not there.
func answered(a Answer) map[string]any {
	out := map[string]any{"outcome": a.Outcome}
	switch {
	case a.Outcome != Done:
		out["code"] = a.Code
	case a.Rows != nil:
		out["rows"], out["total"] = a.Rows, a.Total
	default:
		out["output"] = a.Output
	}
	return out
}

// members are the names in a list, in their order.
func members(list []byte) (map[string][]string, error) {
	out := map[string][]string{}
	_, err := rewrite(list, func(key string, value json.RawMessage) (json.RawMessage, bool, error) {
		if !slices.Contains([]string{"resources", "events", "actions", "queries"}, key) {
			return value, true, nil
		}
		out[key] = []string{}
		_, err := rewrite(value, func(name string, v json.RawMessage) (json.RawMessage, bool, error) {
			out[key] = append(out[key], name)
			return v, true, nil
		})
		return value, true, err
	})
	return out, err
}

func TestForKeepsTheOrder(t *testing.T) {
	lists, _ := shared(t)
	l := lists["stock"]
	all, err := l.For(func(string) bool { return true })
	if err != nil {
		t.Fatal(err)
	}
	var compact bytes.Buffer
	if err := json.Compact(&compact, l.Raw()); err != nil {
		t.Fatal(err)
	}
	if string(all) != compact.String() {
		t.Error("a list nobody is kept from comes back changed")
	}
	some, err := l.For(func(p string) bool { return strings.Contains(p, "productStock:read") })
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Parse(some); err != nil {
		t.Errorf("what is left is no list: %v", err)
	}
}

func TestRetryAfter(t *testing.T) {
	lists, _ := shared(t)
	a := lists["shop"].Read("shop.order.hold", 503, http.Header{"Retry-After": {"7"}}, []byte(`{"message":"busy"}`))
	if a.Outcome != Unsure || a.After != 7*time.Second || a.Message != "busy" {
		t.Errorf("%+v", a)
	}
	if a := lists["shop"].Read("shop.order.hold", 200, nil, []byte("<html>")); a.Outcome != Unsure {
		t.Errorf("a page is no answer: %+v", a)
	}
}

func TestLoad(t *testing.T) {
	list := []byte(`{"component":"a","basePath":"/a"}`)
	got, err := Load(fstest.MapFS{"a/capabilities.json": {Data: list}, "a/openapi.yaml": {Data: []byte("x")}})
	if err != nil || len(got) != 1 || got["a"] == nil {
		t.Fatalf("%v %v", got, err)
	}
	for name, files := range map[string]fstest.MapFS{
		"another's": {"b/capabilities.json": {Data: list}},
		"no list":   {"a/capabilities.json": {Data: []byte(`{}`)}},
		"not JSON":  {"a/capabilities.json": {Data: []byte(`{`)}},
	} {
		if _, err := Load(files); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestPlaces(t *testing.T) {
	doc := map[string]any{"a": map[string]any{"b": 1.0}, "l": []any{map[string]any{"k": "x"}, map[string]any{"k": "y"}}, "n": []any{"p", "q"}}
	for _, c := range []struct {
		place string
		value any
		want  string
	}{
		{"a.c", "v", `{"a":{"b":1,"c":"v"},"l":[{"k":"x"},{"k":"y"}],"n":["p","q"]}`},
		{"a.b", nil, `{"a":{"c":"v"},"l":[{"k":"x"},{"k":"y"}],"n":["p","q"]}`},
		{"l[k=y].z.w", "v", `{"a":{"c":"v"},"l":[{"k":"x"},{"k":"y","z":{"w":"v"}}],"n":["p","q"]}`},
		{"l[k=new].v", "v", `{"a":{"c":"v"},"l":[{"k":"x"},{"k":"y","z":{"w":"v"}},{"k":"new","v":"v"}],"n":["p","q"]}`},
		{"l[].s", "all", `{"a":{"c":"v"},"l":[{"k":"x","s":"all"},{"k":"y","s":"all","z":{"w":"v"}},{"k":"new","s":"all","v":"v"}],"n":["p","q"]}`},
		{"none[].s", "all", `{"a":{"c":"v"},"l":[{"k":"x","s":"all"},{"k":"y","s":"all","z":{"w":"v"}},{"k":"new","s":"all","v":"v"}],"n":["p","q"]}`},
		{"none.s", nil, `{"a":{"c":"v"},"l":[{"k":"x","s":"all"},{"k":"y","s":"all","z":{"w":"v"}},{"k":"new","s":"all","v":"v"}],"n":["p","q"]}`},
	} {
		if err := Put(doc, c.place, c.value); err != nil {
			t.Fatal(err)
		}
		if got, _ := Text(doc); got != c.want {
			t.Errorf("%s:\n have %s\n want %s", c.place, got, c.want)
		}
	}
	for _, bad := range []string{"", ".", "a.", "a..b", "a[", "a[=x]", "a b", "[0]"} {
		if err := Put(map[string]any{}, bad, 1); err == nil {
			t.Errorf("%q was taken for a place", bad)
		}
	}
}
