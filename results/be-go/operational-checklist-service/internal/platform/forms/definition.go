package forms

import (
	"math"
	"regexp"
	"slices"
	"strings"
)

// Attribute is one of the record a definition belongs to that has to be filled in.
type Attribute struct {
	Name  string
	Value any
}

// Publishable finds what keeps a definition from being published: its attributes, the
// whole, its sections, fields and rules, at most one problem each.
func (d *Definition) Publishable(attributes ...Attribute) []Problem {
	out := []Problem{}
	add := func(path, code string) {
		if code != "" {
			out = append(out, Problem{Path: path, Code: code})
		}
	}
	for _, a := range attributes {
		if Empty(a.Value) {
			add(a.Name, "VP-01")
		}
	}
	if len(d.Sections) == 0 || !slices.ContainsFunc(d.Fields, func(f Field) bool { return TakesAnswer(f.Type) }) {
		add("", "VP-02")
	}
	for i, s := range d.Sections {
		code := ""
		switch {
		case Empty(s.Code) || slices.IndexFunc(d.Sections, func(x Section) bool { return x.Code == s.Code }) != i:
			code = "VP-00"
		case unwritten(s.Name) || !slices.ContainsFunc(d.Fields, func(f Field) bool { return f.SectionCode == s.Code }):
			code = "VP-03"
		}
		add("section."+s.Code, code)
	}
	for i := range d.Fields {
		add("field."+d.Fields[i].Code, d.fieldFault(i))
	}
	place := map[string]int{}
	for i, f := range d.InOrder() {
		place[f.Code] = i
	}
	for _, r := range d.Rules {
		add("rule."+r.Code, d.ruleFault(r, place))
	}
	return out
}

// lookaround and references back: a browser knows them, this service does not.
var foreign = regexp.MustCompile(`\(\?<?[=!]|\\[1-9]`)

func isPattern(s string) bool {
	_, err := pattern(s)
	return err == nil && !foreign.MatchString(s)
}

// unwritten reports whether a name or a label has no words yet: the screen that puts forms
// together keeps the place of those with "…".
func unwritten(s string) bool { return Empty(strings.ReplaceAll(s, "…", "")) }

// plain is a text without what makes no difference: case and extra spaces.
func plain(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), " ")) }

func (d *Definition) fieldFault(i int) string {
	f := &d.Fields[i]
	// A round has one answer for a code, and the database compares them like this. In the
	// address of a photo the code is one part of it.
	if Empty(f.Code) || strings.Contains(f.Code, "/") || slices.IndexFunc(d.Fields, func(x Field) bool { return plain(x.Code) == plain(f.Code) }) != i ||
		!slices.ContainsFunc(d.Sections, func(s Section) bool { return s.Code == f.SectionCode }) {
		return "VP-00"
	}
	if unwritten(f.Label) || ((f.Type == "instruction" || f.Type == "static_information") && Empty(f.Content)) {
		return "VP-04"
	}
	if slices.Contains(choices, f.Type) && !d.distinctOptions(f.Code) {
		return "VP-05"
	}
	if f.Type == "photo_upload" || f.Type == "file_attachment" {
		if !slices.ContainsFunc(d.Files, func(x FileType) bool { return x.FieldCode == f.Code }) ||
			(f.MinFiles != nil && f.MaxFiles != nil && *f.MinFiles > *f.MaxFiles) || (f.Required && f.MinFiles != nil && *f.MinFiles == 0) {
			return "VP-07"
		}
	}
	if TakesFiles(f.Type) || !TakesAnswer(f.Type) {
		return ""
	}
	// the limits of a text or of several choices are numbers of characters and of choices
	kind := f.Type
	if !slices.Contains(numbers, kind) && !slices.Contains(times, kind) {
		kind = "rating"
	}
	lo, hi := f.limits()
	if (lo != "" && !wellFormed(kind, lo)) || (hi != "" && !wellFormed(kind, hi)) || (lo != "" && hi != "" && order(kind, lo, hi) > 0) {
		return "VP-06"
	}
	if !Empty(f.Format) && !isPattern(f.Format) {
		return "VP-06"
	}
	if !Empty(f.DefaultValue) {
		var first any = f.DefaultValue
		if f.Type == "multi_select" {
			first = strings.Split(f.DefaultValue, ",")
		}
		if d.check(f, first) != nil {
			return "VP-06"
		}
	}
	return ""
}

// distinctOptions reports whether a field has two options or more, each with a value
// and a label of its own.
func (d *Definition) distinctOptions(code string) bool {
	values, labels := map[string]bool{}, map[string]bool{}
	n := 0
	for _, o := range d.Options {
		if o.FieldCode != code {
			continue
		}
		if Empty(o.Value) || unwritten(o.Label) {
			return false
		}
		n++
		values[o.Value], labels[plain(o.Label)] = true, true
	}
	return n >= 2 && len(values) == n && len(labels) == n
}

func (d *Definition) ruleFault(r Rule, place map[string]int) string {
	target := d.field(r.TargetFieldCode)
	section := slices.ContainsFunc(d.Sections, func(s Section) bool { return s.Code == r.TargetSectionCode })
	if (target != nil) == section { // one of them, not both and not neither
		return "VP-08"
	}
	if r.Action == "require" && (target == nil || !TakesAnswer(target.Type)) {
		return "VP-08"
	}
	own := d.conditions(r.Code)
	if len(own) == 0 {
		return "VP-08"
	}
	for _, c := range own {
		if !d.canHold(c) {
			return "VP-08"
		}
	}
	at := math.MaxInt
	if target != nil {
		at = -1 // a field of no section is nowhere, so nothing comes before it
		if p, ok := place[target.Code]; ok {
			at = p
		}
	} else {
		for _, f := range d.Fields {
			if p, ok := place[f.Code]; ok && f.SectionCode == r.TargetSectionCode {
				at = min(at, p)
			}
		}
	}
	for _, c := range own {
		if p, ok := place[c.TriggerFieldCode]; !ok || p >= at {
			return "VP-09"
		}
	}
	return ""
}

// canHold reports whether a condition asks something its trigger can answer.
func (d *Definition) canHold(c Condition) bool {
	trigger := d.field(c.TriggerFieldCode)
	if trigger == nil || !slices.Contains(operators(trigger.Type), c.Operator) {
		return false
	}
	if slices.Contains([]string{"checked", "unchecked", "filled", "empty"}, c.Operator) {
		return true
	}
	values := []string{c.Value}
	ranged := c.Operator == "in_range" || c.Operator == "out_of_range"
	if ranged {
		values = append(values, c.ValueTo)
	}
	choice := fixed[trigger.Type] != nil || slices.Contains(choices, trigger.Type)
	for _, v := range values {
		if Empty(v) || (!choice && !wellFormed(trigger.Type, v)) {
			return false
		}
	}
	if choice {
		return slices.Contains(d.options(trigger), c.Value)
	}
	return !ranged || order(trigger.Type, c.Value, c.ValueTo) <= 0
}
