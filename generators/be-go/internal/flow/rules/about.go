package rules

// Words is a text in the languages of the application.
type Words map[string]string

func words(id, en string) Words { return Words{"id": id, "en": en} }

// In is the text in a language.
func (w Words) In(language string) string {
	if t := w[language]; t != "" {
		return t
	}
	return w["en"]
}

// WordsFor are texts that no flow says.
func WordsFor(what string) Words {
	return map[string]Words{"done": words("Sudah dikerjakan", "Done")}[what]
}

// About describes a type of step as data, so the canvas can draw one it has never heard of.
type About struct {
	Type  string
	Icon  string
	Group string // do, decide, wait, end
	Title Words
	Hint  Words
	Says  Words // {part} is what is filled in there
	Parts []Part
	Exits []AboutExit
}

// Part is something to fill in.
type Part struct {
	At       string
	Kind     string // text, value, rows, when, branches, outcomes, who, span, event, action, find, flow, choice, switch
	Title    Words
	Required bool
	Options  []AboutOption
}

// AboutOption is one value of a choice.
type AboutOption struct {
	Value string
	Title Words
}

// AboutExit is a way out: the main one is drawn straight.
type AboutExit struct {
	At     string
	Main   bool
	Many   bool // one for each branch, answer or refusal
	Inside bool // into the step: it comes back at join
}

// inTurn is the order in which the types are offered.
var inTurn = []string{"action", "find", "decision", "approval", "wait", "waitEvent", "parallel", "each", "flow", "undo", "end"}

// Describe is every type of step in a language, for GET /catalog.
func Describe(language string) []map[string]any {
	names := inTurn
	for _, name := range sortedKeys(kinds) {
		if !contains(names, name) {
			names = append(names, name)
		}
	}
	out := make([]map[string]any, 0, len(names))
	for _, name := range names {
		out = append(out, kinds[name].about.in(language))
	}
	return out
}

func (a About) in(language string) map[string]any {
	parts := make([]map[string]any, len(a.Parts))
	for i, p := range a.Parts {
		one := map[string]any{"at": p.At, "kind": p.Kind, "title": p.Title.In(language)}
		if p.Required {
			one["required"] = true
		}
		if len(p.Options) > 0 {
			options := make([]map[string]any, len(p.Options))
			for j, o := range p.Options {
				options[j] = map[string]any{"value": o.Value, "title": o.Title.In(language)}
			}
			one["options"] = options
		}
		parts[i] = one
	}
	exits := make([]map[string]any, len(a.Exits))
	for i, e := range a.Exits {
		one := map[string]any{"at": e.At}
		for key, is := range map[string]bool{"main": e.Main, "many": e.Many, "inside": e.Inside} {
			if is {
				one[key] = true
			}
		}
		exits[i] = one
	}
	return map[string]any{"type": a.Type, "title": a.Title.In(language), "hint": a.Hint.In(language), "icon": a.Icon, "group": a.Group,
		"parts": parts, "exits": exits, "says": a.Says.In(language)}
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}
