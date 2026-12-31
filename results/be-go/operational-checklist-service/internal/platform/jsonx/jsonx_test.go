package jsonx

import (
	"encoding/json"
	"slices"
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

func TestLimits(t *testing.T) {
	o, err := ParseObject([]byte(`{"nul":"a\u0000b","fine":"a\\u0000b","json":{"x":"\u0000"},"long":"ééé","id":"a/b","many":[` + strings.Repeat("{},", MaxItems) + `{}]}`))
	if err != nil {
		t.Fatal(err)
	}
	var errs Errs
	Get[string](o, "nul", "", &errs)
	if f := Get[string](o, "fine", "", &errs); f.V != `a\u0000b` {
		t.Errorf("an escaped backslash is text: %q", f.V)
	}
	Get[json.RawMessage](o, "json", "", &errs)
	long := Get[string](o, "long", "", &errs)
	MaxLength(long, "long", 3, &errs)
	MaxLength(long, "long", 2, &errs)
	ID(Get[string](o, "id", "", &errs), "id", 100, &errs)
	GetArray(o, "many", "", &errs, func(Obj, string, *Errs) int { return 0 })
	want := []string{"nul must not contain null characters", "json must not contain null characters", "long must be at most 2 characters long",
		`id must not contain spaces or any of / \ ? # %`, "many must contain at most 1000 items"}
	if got := errs.Messages(); !slices.Equal(got, want) {
		t.Fatalf("got %q", got)
	}
	if p := errs.Problems()[2]; p.Path != "long" || p.Message != "must be at most 2 characters long" {
		t.Fatalf("%+v", p)
	}
}

func TestParseObjectRejects(t *testing.T) {
	for _, in := range []string{"", "[]", "{", `{"a":1} {}`, "{\"a\":\"\xff\"}"} {
		if _, err := ParseObject([]byte(in)); err == nil {
			t.Errorf("%q accepted", in)
		}
	}
}

// Every refusal says what it is about in a code too, for whoever speaks another language.
func TestCodes(t *testing.T) {
	var errs Errs
	text := func(s string) Field[string] { return Field[string]{Set: true, V: s} }
	Required(Field[string]{}, "a", &errs)
	NotBlank(text("  "), "b", &errs)
	MaxLength(text("abc"), "c", 2, &errs)
	OneOf(text("x"), "d", []string{"y"}, &errs)
	Shape(text("2027-02-30"), "e", "date", &errs)
	Shape(text("24:00"), "f", "time", &errs)
	MinItems(Field[[]int]{Set: true}, "g", 1, &errs)
	Get[int64](Obj{"h": []byte(`"1"`)}, "h", "", &errs)
	Shape(text("2027-02-28"), "ok", "date", &errs)
	Shape(text("06:00"), "ok", "time", &errs)
	Shape(Field[string]{Set: true, Null: true}, "ok", "time", &errs)
	got := ""
	for _, p := range errs.Problems() {
		got += p.Path + " " + p.Code + " " + p.Params["max"] + p.Params["min"] + p.Params["type"] + "|"
	}
	if want := "a required |b required |c max-length 2|d option |e type date|f type time|g items-min 1|h type |"; got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

func TestAssign(t *testing.T) {
	set := map[string]any{}
	Assign(set, "absent", Field[string]{})
	Assign(set, "null", Field[int64]{Set: true, Null: true})
	Assign(set, "empty", Field[string]{Set: true})
	Assign(set, "no", Field[bool]{Set: true})
	Assign(set, "raw", Field[json.RawMessage]{Set: true, V: json.RawMessage(`{"a":1}`)})
	if _, ok := set["absent"]; ok || len(set) != 4 {
		t.Fatalf("what was not sent must stay as it is: %v", set)
	}
	if v, ok := set["null"]; !ok || v != nil {
		t.Errorf("null = %v, %v", v, ok)
	}
	if set["empty"] != "" || set["no"] != false || set["raw"] != `{"a":1}` {
		t.Errorf("got %#v", set)
	}
}

func TestGive(t *testing.T) {
	set := map[string]any{}
	for column, f := range map[string]Field[string]{"absent": {}, "null": {Set: true, Null: true}, "blank": {Set: true, V: " "}} {
		if Give(set, column, f) {
			t.Errorf("%s is no value", column)
		}
	}
	if v, ok := set["blank"]; len(set) != 2 || !ok || v != nil {
		t.Errorf("blank clears, absent does nothing: %v", set)
	}
	if !Give(set, "text", Field[string]{Set: true, V: " a"}) || !Give(set, "zero", Field[int64]{Set: true}) || set["text"] != " a" || set["zero"] != int64(0) {
		t.Errorf("got %#v", set)
	}
}

func TestPtr(t *testing.T) {
	for _, none := range []Field[int64]{{}, {Set: true, Null: true}} {
		if none.Ptr() != nil || *none.Or(7) != 7 {
			t.Errorf("%+v has no value", none)
		}
	}
	if zero := (Field[int64]{Set: true}); zero.Ptr() == nil || *zero.Or(7) != 0 {
		t.Error("zero is a value")
	}
}
