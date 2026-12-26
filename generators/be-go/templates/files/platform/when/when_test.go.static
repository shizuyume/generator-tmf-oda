package when

import (
	"bufio"
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"
)

// decode reads JSON as the services do: numbers stay what was written.
func decode(t testing.TB, text string, into any) {
	t.Helper()
	d := json.NewDecoder(strings.NewReader(text))
	d.UseNumber()
	if err := d.Decode(into); err != nil {
		t.Fatal(err)
	}
}

type cases struct {
	Zone  string
	Data  map[string]any
	Cases []struct {
		Title string
		When  map[string]any
		Holds *bool
	}
	Paths []struct {
		Path  string
		Gives []any
	}
	Values []struct {
		Title   string
		Value   any
		Gives   any
		Unclear bool
	}
}

func load(t testing.TB) (c cases, s Scope) {
	t.Helper()
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	decode(t, string(data), &c)
	zone, err := time.LoadLocation(c.Zone)
	if err != nil {
		t.Fatal(err)
	}
	return c, Scope{Data: c.Data, Zone: zone}
}

func verdict(v *bool) Verdict {
	if v == nil {
		return Unclear
	}
	return of(*v)
}

// plainly is a value as JSON writes it, so 1.0 and 1 are the same.
func plainly(t testing.TB, v any) any {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// The same cases decide what the browser says: generators/shared/flow/vectors.json.
func TestSharedCases(t *testing.T) {
	c, s := load(t)
	for _, x := range c.Cases {
		if got := Holds(x.When, s); got != verdict(x.Holds) {
			t.Errorf("%s: %v, want %v", x.Title, got, verdict(x.Holds))
		}
	}
	for _, x := range c.Paths {
		if got := Resolve(s.Data, x.Path); len(got) != len(x.Gives) || len(got) > 0 && !reflect.DeepEqual(got, x.Gives) {
			t.Errorf("%s: %v, want %v", x.Path, got, x.Gives)
		}
	}
	for _, x := range c.Values {
		got, clear := Value(x.Value, s)
		if clear == x.Unclear || !reflect.DeepEqual(plainly(t, got), plainly(t, x.Gives)) {
			t.Errorf("%s: %v (clear: %v), want %v", x.Title, got, clear, x.Gives)
		}
	}
	if len(c.Cases) < 90 || len(c.Paths) < 20 || len(c.Values) < 30 {
		t.Fatalf("only %d, %d and %d cases", len(c.Cases), len(c.Paths), len(c.Values))
	}
}

// WHEN_RANDOM is a file tools/flow-check.mjs --random writes: conditions and values with what the
// browser's rules said about them.
func TestRandom(t *testing.T) {
	name := os.Getenv("WHEN_RANDOM")
	if name == "" {
		t.Skip("run node generators/shared/tools/flow-check.mjs --random")
	}
	f, err := os.Open(name)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	zone, _ := time.LoadLocation("Asia/Jakarta")
	in := bufio.NewScanner(f)
	in.Buffer(nil, 1<<20)
	n, wrong := 0, 0
	for ; in.Scan(); n++ {
		var x struct {
			Data    map[string]any
			When    map[string]any
			Holds   *bool
			Value   any
			Gives   any
			Unclear bool
		}
		decode(t, in.Text(), &x)
		s := Scope{Data: x.Data, Zone: zone}
		v, clear := Value(x.Value, s)
		if got := Holds(x.When, s); got != verdict(x.Holds) || clear == x.Unclear || !reflect.DeepEqual(plainly(t, v), plainly(t, x.Gives)) {
			if wrong++; wrong <= 10 {
				t.Errorf("holds %v, value %v (clear: %v): %s", got, v, clear, in.Text())
			}
		}
	}
	t.Logf("%d compared, %d different", n, wrong)
	if err := in.Err(); err != nil || n < 1000 {
		t.Fatalf("%d lines: %v", n, err)
	}
}

func TestNumber(t *testing.T) {
	of := func(v any) Number {
		n, ok := NumberOf(v)
		if !ok {
			t.Fatalf("%v is no number", v)
		}
		return n
	}
	price := map[string]any{"value": json.Number("19999.99"), "unit": "IDR"}
	if got, ok := of(price).Times(of(3)); !ok || got.String() != "59999.97" || !reflect.DeepEqual(got.JSON(), map[string]any{"value": json.Number("59999.97"), "unit": "IDR"}) {
		t.Errorf("3 × 19999.99 = %v %v", got.JSON(), ok)
	}
	if _, ok := of(price).Times(of(price)); ok {
		t.Error("money times money")
	}
	if got, ok := of(price).Minus(of("0.99")); !ok || got.String() != "19999" {
		t.Errorf("minus = %v", got)
	}
	if _, ok := of(price).Plus(of(map[string]any{"value": 1, "unit": "USD"})); ok {
		t.Error("two currencies added")
	}
	for text, want := range map[string]string{"-0": "0", "1e3": "1000", "-1.50e-3": "-0.0015", " 7 ": "7", "1000000000000000000000": "1000000000000000000000"} {
		if got := of(text).String(); got != want {
			t.Errorf("%q = %s, want %s", text, got, want)
		}
	}
	var zero Number
	if zero.String() != "0" || zero.JSON() != json.Number("0") {
		t.Errorf("zero = %v", zero)
	}
	for _, v := range []any{nil, true, "", "1,5", "0x10", "1e999", strings.Repeat("9", 90), map[string]any{}, map[string]any{"value": map[string]any{"value": 1}}} {
		if n, ok := NumberOf(v); ok {
			t.Errorf("%v is %v", v, n)
		}
	}
}

func TestInputsNamesWhatIsUnclear(t *testing.T) {
	_, s := load(t)
	in := map[string]any{"a": map[string]any{"from": "start.id"}, "b": map[string]any{"from": "start.mix.pay", "take": "sum"}}
	if out, unclear := Inputs(in, s); out != nil || unclear != "b" {
		t.Errorf("%v %q", out, unclear)
	}
	if s.With("extra", 1); s.Data["extra"] != nil {
		t.Error("With changed the scope it was called on")
	}
}

func TestSpan(t *testing.T) {
	for text, want := range map[string]time.Duration{"30m": 30 * time.Minute, "12h": 12 * time.Hour, "3d": 72 * time.Hour, "2w": 336 * time.Hour} {
		if got, ok := Span(text); !ok || got != want {
			t.Errorf("%s = %v", text, got)
		}
	}
	for _, text := range []string{"", "3", "d", "1y", "-1d", "99999999d"} {
		if got, ok := Span(text); ok {
			t.Errorf("%q = %v", text, got)
		}
	}
}
