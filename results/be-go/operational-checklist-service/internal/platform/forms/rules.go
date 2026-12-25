package forms

import (
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Answers are what has been filled in, by the code of the field: a string, or a
// []string for several choices. No entry and nil are both no answer.
type Answers map[string]any

// Problem is one thing that is wrong. Path names a field, or a part of the definition.
type Problem struct {
	Path   string            `json:"path"`
	Code   string            `json:"code"`
	Params map[string]string `json:"params,omitempty"`
}

// Kinds of field that are treated alike.
var (
	static  = []string{"instruction", "section_header", "static_information"}
	files   = []string{"photo_upload", "file_attachment", "digital_signature"}
	choices = []string{"single_select", "radio_button", "multi_select"}
	numbers = []string{"number", "decimal", "rating"}
	times   = []string{"date", "time", "date_time"}
	fixed   = map[string][]string{"yes_no": {"yes", "no"}, "pass_fail": {"pass", "fail"}, "checkbox": {"true", "false"}}
)

// TakesAnswer reports whether a field of this type asks for something.
func TakesAnswer(kind string) bool { return !slices.Contains(static, kind) }

// TakesFiles reports whether what it asks for is a file.
func TakesFiles(kind string) bool { return slices.Contains(files, kind) }

// operators are what can be asked of the answer to a field; none: it sets off no rule.
func operators(kind string) []string {
	switch {
	case kind == "checkbox":
		return []string{"checked", "unchecked"}
	case kind == "multi_select":
		return []string{"contains", "not_contains", "filled", "empty"}
	case slices.Contains(numbers, kind):
		return []string{"equals", "not_equals", "less_than", "greater_than", "in_range", "out_of_range", "filled", "empty"}
	case slices.Contains(times, kind):
		return []string{"before", "after", "equals", "filled", "empty"}
	case kind == "short_text" || kind == "long_text":
		return []string{"filled", "empty"}
	case TakesFiles(kind) || !TakesAnswer(kind):
		return nil
	}
	return []string{"equals", "not_equals", "filled", "empty"}
}

// --- values ----------------------------------------------------------------

// trim takes the space around a text away, a byte order mark too, as a browser does.
func trim(s string) string {
	return strings.TrimFunc(s, func(r rune) bool { return unicode.IsSpace(r) || r == '\uFEFF' })
}

// Empty reports whether there is nothing in an answer.
func Empty(v any) bool {
	switch x := v.(type) {
	case nil:
		return true
	case string:
		return trim(x) == ""
	case []string:
		return len(x) == 0
	}
	return false
}

var (
	whole  = regexp.MustCompile(`^-?[0-9]+$`)
	scale  = regexp.MustCompile(`^[0-9]+$`)
	number = regexp.MustCompile(`^-?[0-9]+(\.[0-9]+)?$`)
	hour   = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)
	day    = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}$`)
)

func isDay(s string) bool {
	_, err := time.Parse(time.DateOnly, s)
	return err == nil && day.MatchString(s)
}

// wellFormed reports whether a value is written the way an answer of this type is.
func wellFormed(kind string, v any) bool {
	if kind == "multi_select" {
		_, ok := v.([]string)
		return ok
	}
	s, ok := v.(string)
	if !ok {
		return false
	}
	switch s = trim(s); kind {
	case "number":
		return whole.MatchString(s)
	case "rating":
		return scale.MatchString(s)
	case "decimal":
		return number.MatchString(s)
	case "date":
		return isDay(s)
	case "time":
		return hour.MatchString(s)
	case "date_time":
		return len(s) > 11 && s[10] == 'T' && isDay(s[:10]) && hour.MatchString(s[11:])
	case "checkbox":
		return slices.Contains(fixed[kind], s)
	}
	return true
}

func toNumber(s string) float64 {
	f, err := strconv.ParseFloat(trim(s), 64)
	if err != nil && !math.IsInf(f, 0) {
		return math.NaN()
	}
	return f
}

// order is below, at or above 0; NaN, which is none of them, when a number is no number.
// Days and hours are in the order of their letters.
func order(kind, a, b string) float64 {
	if slices.Contains(numbers, kind) {
		return toNumber(a) - toNumber(b)
	}
	return float64(strings.Compare(trim(a), trim(b)))
}

func (d *Definition) options(f *Field) []string {
	if values, ok := fixed[f.Type]; ok {
		return values
	}
	var out []string
	for _, o := range d.Options {
		if o.FieldCode == f.Code {
			out = append(out, o.Value)
		}
	}
	return out
}

func (d *Definition) field(code string) *Field {
	for i := range d.Fields {
		if d.Fields[i].Code == code {
			return &d.Fields[i]
		}
	}
	return nil
}

func (d *Definition) conditions(rule string) []Condition {
	var out []Condition
	for _, c := range d.Conditions {
		if c.RuleCode == rule {
			out = append(out, c)
		}
	}
	return out
}

// --- what is on screen -----------------------------------------------------

// InOrder are the fields in the order of the form; those of no section are left out.
func (d *Definition) InOrder() []*Field {
	var out []*Field
	for _, s := range d.Sections {
		for i := range d.Fields {
			if d.Fields[i].SectionCode == s.Code {
				out = append(out, &d.Fields[i])
			}
		}
	}
	return out
}

// Shown is what is on screen for some answers, by code.
type Shown struct{ Fields, Required, Sections map[string]bool }

// Evaluate decides which fields are there, and which of them have to be answered. A
// trigger comes before what depends on it (Publishable sees to that).
func (d *Definition) Evaluate(a Answers) Shown {
	out := Shown{Fields: map[string]bool{}, Required: map[string]bool{}, Sections: map[string]bool{}}
	met := func(r Rule) bool {
		all := d.conditions(r.Code)
		held := 0
		for _, c := range all {
			if holds(c, d.field(c.TriggerFieldCode), a, out.Fields) {
				held++
			}
		}
		if r.Conjunction == "or" {
			return held > 0
		}
		return held > 0 && held == len(all)
	}
	visible := func(about func(Rule) bool) bool {
		asked, shown := false, false
		for _, r := range d.Rules {
			if !about(r) {
				continue
			}
			switch r.Action {
			case "hide":
				if met(r) {
					return false
				}
			case "show":
				asked = true
				shown = shown || met(r)
			}
		}
		return shown || !asked
	}
	for _, s := range d.Sections {
		if !visible(func(r Rule) bool { return r.TargetSectionCode == s.Code }) {
			continue
		}
		out.Sections[s.Code] = true
		for _, f := range d.Fields {
			if f.SectionCode != s.Code || !visible(func(r Rule) bool { return r.TargetFieldCode == f.Code }) {
				continue
			}
			out.Fields[f.Code] = true
			if TakesAnswer(f.Type) && (f.Required || slices.ContainsFunc(d.Rules, func(r Rule) bool {
				return r.Action == "require" && r.TargetFieldCode == f.Code && met(r)
			})) {
				out.Required[f.Code] = true
			}
		}
	}
	return out
}

// holds decides one condition. A hidden trigger has no answer, not even an empty one.
func holds(c Condition, trigger *Field, a Answers, shown map[string]bool) bool {
	if trigger == nil || !shown[trigger.Code] {
		return false
	}
	answer := a[trigger.Code]
	if trigger.Type == "checkbox" {
		if answer == "true" {
			return c.Operator == "checked"
		}
		return c.Operator == "unchecked"
	}
	switch {
	case Empty(answer):
		return c.Operator == "empty"
	case c.Operator == "filled":
		return true
	case c.Operator == "empty" || !wellFormed(trigger.Type, answer):
		return false
	}
	if chosen, ok := answer.([]string); ok {
		if slices.Contains(chosen, c.Value) {
			return c.Operator == "contains"
		}
		return c.Operator == "not_contains"
	}
	by := func(other string) float64 { return order(trigger.Type, answer.(string), other) }
	switch c.Operator {
	case "equals":
		return by(c.Value) == 0
	case "not_equals":
		return by(c.Value) != 0
	case "less_than", "before":
		return by(c.Value) < 0
	case "greater_than", "after":
		return by(c.Value) > 0
	case "in_range":
		return by(c.Value) >= 0 && by(c.ValueTo) <= 0
	case "out_of_range":
		return by(c.Value) < 0 || by(c.ValueTo) > 0
	}
	return false
}

// --- answers ---------------------------------------------------------------

func wrong(code string, params ...string) *Problem {
	p := &Problem{Code: code}
	for i := 0; i+1 < len(params); i += 2 {
		if p.Params == nil {
			p.Params = map[string]string{}
		}
		p.Params[params[i]] = params[i+1]
	}
	return p
}

// limits are the smallest and largest value; empty = none. The scale of a rating is 1
// to 5 unless it says otherwise.
func (f *Field) limits() (lo, hi string) {
	lo, hi = f.MinValue, f.MaxValue
	if f.Type == "rating" {
		if lo == "" {
			lo = "1"
		}
		if hi == "" {
			hi = "5"
		}
	}
	return lo, hi
}

// pattern is the format of a text, for all of it.
func pattern(format string) (*regexp.Regexp, error) { return regexp.Compile(`^(?:` + format + `)$`) }

// check finds what is wrong with an answer that is there.
func (d *Definition) check(f *Field, v any) *Problem {
	if !wellFormed(f.Type, v) {
		return wrong("type", "type", f.Type)
	}
	lo, hi := f.limits()
	// NaN is below and above nothing: a limit that is no number is none
	below := func(n int) bool { return lo != "" && float64(n) < toNumber(lo) }
	above := func(n int) bool { return hi != "" && float64(n) > toNumber(hi) }
	if fixed[f.Type] != nil || slices.Contains(choices, f.Type) {
		chosen, many := v.([]string)
		if !many {
			chosen = []string{v.(string)}
		}
		offered := d.options(f)
		if slices.ContainsFunc(chosen, func(c string) bool { return !slices.Contains(offered, c) }) {
			return wrong("option")
		}
		different := len(slices.Compact(slices.Sorted(slices.Values(chosen))))
		switch {
		case many && below(different):
			return wrong("choices-min", "min", lo)
		case many && above(different):
			return wrong("choices-max", "max", hi)
		}
		return nil
	}
	s := v.(string)
	if f.Type == "short_text" || f.Type == "long_text" {
		s = trim(s)
		n := utf8.RuneCountInString(s)
		switch {
		case below(n):
			return wrong("min-length", "min", lo)
		case above(n):
			return wrong("max-length", "max", hi)
		}
		if f.Format != "" && f.Type == "short_text" {
			if re, err := pattern(f.Format); err != nil || !re.MatchString(s) {
				return wrong("format")
			}
		}
		return nil
	}
	if lo != "" && order(f.Type, s, lo) < 0 {
		return wrong("min", "min", lo)
	}
	if hi != "" && order(f.Type, s, hi) > 0 {
		return wrong("max", "max", hi)
	}
	if f.Type == "decimal" && f.DecimalPlaces != nil {
		if _, digits, _ := strings.Cut(trim(s), "."); int64(len(digits)) > *f.DecimalPlaces {
			return wrong("decimals", "max", strconv.FormatInt(*f.DecimalPlaces, 10))
		}
	}
	return nil
}

// checkField finds what is wrong with one field that is on screen.
func (d *Definition) checkField(f *Field, v any, count int, required bool) *Problem {
	switch {
	case !TakesAnswer(f.Type):
		return nil
	case f.Type == "digital_signature":
		if required && count == 0 {
			return wrong("required")
		}
		return nil
	case TakesFiles(f.Type):
		need := int64(0)
		if f.MinFiles != nil {
			need = *f.MinFiles
		}
		if required {
			need = max(need, 1)
		}
		if (required || count > 0) && int64(count) < need {
			return wrong("files-min", "min", strconv.FormatInt(need, 10))
		}
		if f.MaxFiles != nil && *f.MaxFiles > 0 && int64(count) > *f.MaxFiles {
			return wrong("files-max", "max", strconv.FormatInt(*f.MaxFiles, 10))
		}
		return nil
	case Empty(v) || (f.Type == "checkbox" && v == "false"):
		if required {
			return wrong("required")
		}
		return nil
	}
	return d.check(f, v)
}

// Check finds everything that keeps the form from being sent, in the order of the form.
// count says how many files a field has.
func (d *Definition) Check(a Answers, count map[string]int) []Problem {
	on := d.Evaluate(a)
	out := []Problem{}
	for _, f := range d.InOrder() {
		if !on.Fields[f.Code] {
			continue
		}
		if p := d.checkField(f, a[f.Code], count[f.Code], on.Required[f.Code]); p != nil {
			p.Path = f.Code
			out = append(out, *p)
		}
	}
	return out
}

// Progress counts the fields on screen that ask for something, and those with an answer.
func (d *Definition) Progress(a Answers, count map[string]int) (done, total int) {
	on := d.Evaluate(a)
	for _, f := range d.InOrder() {
		if !on.Fields[f.Code] || !TakesAnswer(f.Type) {
			continue
		}
		total++
		if (TakesFiles(f.Type) && count[f.Code] > 0) || (!TakesFiles(f.Type) && !Empty(a[f.Code])) {
			done++
		}
	}
	return done, total
}

// Message says the problem in a sentence, after the name of the field.
func (p Problem) Message() string {
	switch p.Code {
	case "required", "VP-01":
		return "is required"
	case "type":
		return "is not a valid " + p.Params["type"]
	case "option":
		return "is not one of the options"
	case "min", "max":
		return "must be at " + map[string]string{"min": "least ", "max": "most "}[p.Code] + p.Params[p.Code]
	case "min-length":
		return "needs at least " + p.Params["min"] + " characters"
	case "max-length":
		return "may have at most " + p.Params["max"] + " characters"
	case "decimals":
		return "may have at most " + p.Params["max"] + " digits after the point"
	case "choices-min", "files-min":
		return "needs at least " + p.Params["min"]
	case "choices-max", "files-max":
		return "may have at most " + p.Params["max"]
	case "format":
		return "does not have the right format"
	case "VP-00":
		return "has a code that is empty or used twice, or names a section there is not"
	case "VP-02":
		return "needs a section and something to answer"
	case "VP-03":
		return "needs a name and a field"
	case "VP-04":
		return "needs a label, and an instruction its text"
	case "VP-05":
		return "needs two different options or more"
	case "VP-06":
		return "has a limit, a first value or a format that makes no sense"
	case "VP-07":
		return "needs the kinds of file it takes, and numbers of files that fit"
	case "VP-08":
		return "has a condition or a target that cannot work"
	case "VP-09":
		return "depends on a field that comes after it"
	}
	return "is not accepted"
}
