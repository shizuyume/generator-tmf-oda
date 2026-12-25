package forms

import (
	"encoding/json"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// The same cases are tested in the portal (src/fill/engine.ts); the file comes from
// shared/forms/vectors.json of the generator.

type sample struct {
	Answers map[string]any `json:"answers"`
	Files   map[string]int `json:"files"`
}

type vectors struct {
	Forms map[string]struct {
		Definition Definition `json:"definition"`
		Sample     sample     `json:"sample"`
	} `json:"forms"`
	Visibility []struct {
		Name, Form      string
		Answers         map[string]any
		Shown, Required []string
	} `json:"visibility"`
	Answers []struct {
		Name, Form string
		Change     sample
		Answers    map[string]any
		Files      map[string]int
		Errors     []Problem
	} `json:"answers"`
	Definitions []struct {
		Name, Form string
		Definition *Definition
		Attributes json.RawMessage
		Errors     []Problem
	} `json:"definitions"`
}

func load(t testing.TB) vectors {
	t.Helper()
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v vectors
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

// answers turns the lists of JSON into those of Answers.
func answers(given map[string]any) Answers {
	out := Answers{}
	for k, v := range given {
		out[k] = v
		if list, ok := v.([]any); ok {
			texts := []string{}
			for _, x := range list {
				if s, ok := x.(string); ok {
					texts = append(texts, s)
				}
			}
			if len(texts) == len(list) {
				out[k] = texts
			}
		}
	}
	return out
}

func merged[V any](base, change map[string]V) map[string]V {
	out := map[string]V{}
	for _, m := range []map[string]V{base, change} {
		for k, v := range m {
			out[k] = v
		}
	}
	return out
}

func same(t *testing.T, got, want []Problem) {
	t.Helper()
	if len(got)+len(want) > 0 && !reflect.DeepEqual(got, want) {
		t.Errorf("got  %v\nwant %v", got, want)
	}
}

func TestVectors(t *testing.T) {
	v := load(t)
	for _, c := range v.Visibility {
		t.Run("shown/"+c.Name, func(t *testing.T) {
			d := v.Forms[c.Form].Definition
			on := d.Evaluate(answers(c.Answers))
			var shown, required []string
			for _, f := range d.InOrder() {
				if on.Fields[f.Code] {
					shown = append(shown, f.Code)
				}
				if on.Required[f.Code] {
					required = append(required, f.Code)
				}
			}
			if !slices.Equal(shown, c.Shown) || !slices.Equal(required, c.Required) {
				t.Errorf("shown %v, required %v\nwanted %v and %v", shown, required, c.Shown, c.Required)
			}
		})
	}
	for _, c := range v.Answers {
		t.Run("answers/"+c.Name, func(t *testing.T) {
			f := v.Forms[c.Form]
			given, files := c.Answers, c.Files
			if given == nil {
				given = merged(f.Sample.Answers, c.Change.Answers)
			}
			if files == nil {
				files = merged(f.Sample.Files, c.Change.Files)
			}
			same(t, f.Definition.Check(answers(given), files), c.Errors)
		})
	}
	for _, c := range v.Definitions {
		t.Run("definition/"+c.Name, func(t *testing.T) {
			d := c.Definition
			if d == nil {
				form := v.Forms[c.Form].Definition
				d = &form
			}
			same(t, d.Publishable(attributes(t, c.Attributes)...), c.Errors)
		})
	}
}

// attributes keeps the order in which they are written.
func attributes(t *testing.T, raw json.RawMessage) []Attribute {
	if len(raw) == 0 {
		return nil
	}
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	if _, err := dec.Token(); err != nil {
		t.Fatal(err)
	}
	var out []Attribute
	for dec.More() {
		name, _ := dec.Token()
		var value any
		if err := dec.Decode(&value); err != nil {
			t.Fatal(err)
		}
		out = append(out, Attribute{Name: name.(string), Value: value})
	}
	return out
}

// Two codes that only differ in case would share the row of their answer, and the form could
// never be sent.
func TestCodesAlike(t *testing.T) {
	for _, code := range []string{"Foto", " foto ", "foto"} {
		d := Definition{Sections: []Section{{Code: "s", Name: "S"}}, Fields: []Field{
			{Code: "foto", SectionCode: "s", Type: "short_text", Label: "A"}, {Code: code, SectionCode: "s", Type: "short_text", Label: "B"}}}
		same(t, d.Publishable(), []Problem{{Path: "field." + code, Code: "VP-00"}})
	}
}

// A form does not go out with words that are still to be written. What somebody answers is
// another matter.
func TestUnwritten(t *testing.T) {
	form := func(section, label, option string) *Definition {
		return &Definition{Sections: []Section{{Code: "s", Name: section}},
			Fields:  []Field{{Code: "a", SectionCode: "s", Type: "short_text", Label: label, Required: true}, {Code: "b", SectionCode: "s", Type: "single_select", Label: "B"}},
			Options: []Option{{FieldCode: "b", Value: "x", Label: "X"}, {FieldCode: "b", Value: "y", Label: option}}}
	}
	for _, blank := range []string{"…", " … ", "……", "… …", " "} {
		same(t, form(blank, blank, blank).Publishable(), []Problem{{Path: "section.s", Code: "VP-03"}, {Path: "field.a", Code: "VP-04"}, {Path: "field.b", Code: "VP-05"}})
	}
	written := form("Lainnya …", "… dan sebabnya", "Lain…")
	same(t, written.Publishable(), nil)
	same(t, written.Check(Answers{"a": "…"}, nil), nil)
}

func TestProgress(t *testing.T) {
	for name, f := range load(t).Forms {
		_, total := f.Definition.Progress(nil, nil)
		if done, _ := f.Definition.Progress(nil, nil); done != 0 || total == 0 {
			t.Errorf("%s: nothing is filled in, but %d of %d", name, done, total)
		}
		if len(f.Sample.Answers) == 0 {
			continue
		}
		if wrong := f.Definition.Check(answers(f.Sample.Answers), f.Sample.Files); len(wrong) > 0 {
			t.Errorf("%s: the sample cannot be sent: %v", name, wrong)
		}
		if done, total := f.Definition.Progress(answers(f.Sample.Answers), f.Sample.Files); done < 5 || done > total {
			t.Errorf("%s: the sample has %d of %d", name, done, total)
		}
	}
}

func TestMessages(t *testing.T) {
	v := load(t)
	for _, c := range v.Answers {
		for _, p := range c.Errors {
			if m := p.Message(); m == "is not accepted" || strings.HasSuffix(m, " ") {
				t.Errorf("%v has no words", p)
			}
		}
	}
	for _, c := range v.Definitions {
		for _, p := range c.Errors {
			if p.Message() == "is not accepted" {
				t.Errorf("%v has no words", p)
			}
		}
	}
}

func BenchmarkCheck(b *testing.B) {
	f := load(b).Forms["types"]
	a := answers(f.Sample.Answers)
	for b.Loop() {
		f.Definition.Check(a, f.Sample.Files)
	}
}
