package jsonx

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestGetStates(t *testing.T) {
	o, err := ParseObject([]byte(`{"a":"x","b":null,"n":"oops","t":"2024-01-02T03:04:05Z","j":[1]}`))
	if err != nil {
		t.Fatal(err)
	}
	var errs Errs
	a := Get[string](o, "a", "", &errs)
	b := Get[string](o, "b", "", &errs)
	c := Get[string](o, "c", "", &errs)
	n := Get[int64](o, "n", "root", &errs)
	tm := Get[time.Time](o, "t", "", &errs)
	j := Get[json.RawMessage](o, "j", "", &errs)
	if !a.Has() || a.V != "x" || !b.Set || !b.Null || c.Set || n.Set || !tm.Has() || !j.Has() {
		t.Fatalf("states wrong: a=%+v b=%+v c=%+v n=%+v", a, b, c, n)
	}
	if msgs := errs.Messages(); len(msgs) != 1 || msgs[0] != "root.n must be an integer" {
		t.Fatalf("msgs = %v", msgs)
	}
	JSONKind(j, "j", false, &errs)
	if !strings.Contains(strings.Join(errs.Messages(), ";"), "j must be an object") {
		t.Fatal("JSONKind")
	}
}

func TestNestedAndValidators(t *testing.T) {
	o, _ := ParseObject([]byte(`{"items":[{"id":"1"},{"id":2},"x"],"ref":{"id":"r"},"s":"bad"}`))
	var errs Errs
	type item struct{ ID Field[string] }
	dec := func(o Obj, p string, e *Errs) item { return item{ID: Get[string](o, "id", p, e)} }
	items := GetArray(o, "items", "", &errs, dec)
	ref := GetObject(o, "ref", "", &errs, dec)
	s := Get[string](o, "s", "", &errs)
	OneOf(s, "s", []string{"a", "b"}, &errs)
	MinItems(items, "items", 5, &errs)
	Required(Get[string](o, "missing", "", &errs), "missing", &errs)
	if len(items.V) != 2 || ref.V.ID.V != "r" {
		t.Fatalf("items=%+v ref=%+v", items, ref)
	}
	got := strings.Join(errs.Messages(), "; ")
	for _, want := range []string{"items[1].id must be a string", "items[2] must be an object", "s must be one of: a, b", "items must contain at least 5", "missing is required"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in %q", want, got)
		}
	}
}

func TestParseObjectRejects(t *testing.T) {
	for _, in := range []string{"", "[]", "{", `{"a":1} {}`} {
		if _, err := ParseObject([]byte(in)); err == nil {
			t.Errorf("%q accepted", in)
		}
	}
}
