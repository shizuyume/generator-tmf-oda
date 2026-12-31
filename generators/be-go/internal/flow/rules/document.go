package rules

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"maps"
	"slices"
)

// APIVersion is the format this package runs.
const APIVersion = "flow/v1"

// Targets that are no step.
const (
	ToUndo      = "undo"      // take everything back, then stop
	ToAttention = "attention" // wait for somebody
)

// Document is a flow as it is written in YAML or drawn on the canvas (flow.schema.json).
type Document struct {
	Name        string   `json:"name"`
	Title       string   `json:"title"`
	Description string   `json:"description"`
	Owner       *Who     `json:"owner"`
	Start       Start    `json:"start"`
	Stop        []Stop   `json:"stop"`
	Defaults    Defaults `json:"defaults"`
	Steps       []Step   `json:"steps"`

	byID map[string]*Step
}

// Start is what begins a process.
type Start struct {
	Event    string         `json:"event"`
	Manual   *Manual        `json:"manual"`
	Schedule *Schedule      `json:"schedule"`
	When     map[string]any `json:"when"`
	Next     string         `json:"next"`
	About    string         `json:"about"`
	Key      any            `json:"key"` // a path, or { text }
}

// Kind is event, manual, schedule, or empty while nothing starts the flow.
func (s Start) Kind() string {
	switch {
	case s.Event != "":
		return "event"
	case s.Manual != nil:
		return "manual"
	case s.Schedule != nil:
		return "schedule"
	}
	return ""
}

// Manual asks for what a process needs to begin.
type Manual struct {
	Ask []Ask `json:"ask"`
}

// Ask is one question. Beyond its name it has the form of an input in the list of capabilities.
type Ask struct {
	Name string `json:"name"`
	Field
	raw json.RawMessage
}

// MarshalJSON gives the question as it was written.
func (a Ask) MarshalJSON() ([]byte, error) { return a.raw, nil }

// UnmarshalJSON reads the name and the field, which has its own way of reading.
func (a *Ask) UnmarshalJSON(data []byte) error {
	var named struct{ Name string }
	if err := json.Unmarshal(data, &named); err != nil {
		return err
	}
	a.Name, a.raw = named.Name, slices.Clone(data)
	return json.Unmarshal(data, &a.Field)
}

// Schedule starts a process at a time of day.
type Schedule struct {
	Every string `json:"every"` // day, week, month
	On    []any  `json:"on,omitempty"`
	At    string `json:"at"`
}

// Stop ends a process wherever it is.
type Stop struct {
	Title string            `json:"title"`
	Event string            `json:"event"`
	Match map[string]string `json:"match"`
	When  map[string]any    `json:"when"`
	Next  string            `json:"next"`
}

// Defaults are what a step does when it does not say so itself.
type Defaults struct {
	Retry   *Retry `json:"retry"`
	Failed  string `json:"failed"`
	Refused string `json:"refused"`
}

// Retry is how long a call that gets no answer is repeated.
type Retry struct {
	For string `json:"for"`
}

// Who may decide: everybody with a role, a person, or one of several.
type Who struct {
	Role   string `json:"role,omitempty"`
	Person any    `json:"person,omitempty"` // an id, a reference, or { from }
	Any    []Who  `json:"any,omitempty"`
}

// Step is one step. Which of its fields count depends on its type.
type Step struct {
	ID    string `json:"id"`
	Type  string `json:"type"`
	Title string `json:"title"`
	Note  string `json:"note"`
	Next  string `json:"next"`

	Action  string            `json:"action"`
	Input   map[string]any    `json:"input"`
	Retry   *Retry            `json:"retry"`
	Failed  string            `json:"failed"`
	Refused map[string]string `json:"refused"`
	Undo    *Undo             `json:"undo"`

	Find  string         `json:"find"`
	Where map[string]any `json:"where"`
	Take  string         `json:"take"`
	None  string         `json:"none"`

	Branches  []Branch `json:"branches"`
	Otherwise *Branch  `json:"otherwise"`

	Who      *Who      `json:"who"`
	Except   *[]any    `json:"except"` // nil: who started it; empty: nobody
	Due      string    `json:"due"`
	Remind   []string  `json:"remind"`
	Show     []Show    `json:"show"`
	Outcomes []Outcome `json:"outcomes"`
	Overdue  *Overdue  `json:"overdue"`

	For   string         `json:"for"`
	Until map[string]any `json:"until"`

	Event string            `json:"event"`
	Match map[string]string `json:"match"`
	When  map[string]any    `json:"when"`
	Since string            `json:"since"`

	Join   string `json:"join"`
	Rows   string `json:"rows"`
	AtOnce int    `json:"atOnce"`
	Do     string `json:"do"`

	Flow    string `json:"flow"`
	Stopped string `json:"stopped"`

	As string `json:"as"`
}

// Called is what people call the step.
func (s *Step) Called() string {
	if s.Title != "" {
		return s.Title
	}
	return s.ID
}

// Branch is a way out of a decision, or a part that runs at the same time.
type Branch struct {
	Title string         `json:"title"`
	When  map[string]any `json:"when"`
	Next  string         `json:"next"`
}

// Outcome is an answer somebody can give.
type Outcome struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Note  string `json:"note"` // optional, required
	Next  string `json:"next"`
}

// Overdue is where a process goes when nobody answered in time.
type Overdue struct {
	Next string `json:"next"`
}

// Show is what somebody who decides sees: the value at a path, of a list only some columns.
type Show struct {
	Field string
	Of    []string
}

// UnmarshalJSON reads "path" and { field, of }.
func (s *Show) UnmarshalJSON(data []byte) error {
	if json.Unmarshal(data, &s.Field) == nil {
		return nil
	}
	var long struct {
		Field string   `json:"field"`
		Of    []string `json:"of"`
	}
	err := json.Unmarshal(data, &long)
	s.Field, s.Of = long.Field, long.Of
	return err
}

// Undo is what takes an action back, in place of what the list of capabilities says.
type Undo struct {
	None   bool // it stays as it is
	Action string
	Input  map[string]any
	By     *Who // somebody does it
	Text   string
}

// UnmarshalJSON reads "none", { action, input } and { by, text }.
func (u *Undo) UnmarshalJSON(data []byte) error {
	if string(data) == `"none"` {
		u.None = true
		return nil
	}
	var long struct {
		Action string         `json:"action"`
		Input  map[string]any `json:"input"`
		By     *Who           `json:"by"`
		Text   string         `json:"text"`
	}
	if err := decode(data, &long); err != nil {
		return err
	}
	u.Action, u.Input, u.By, u.Text = long.Action, long.Input, long.By, long.Text
	return nil
}

// Parse reads a flow. The problems are what does not have the shape of one; a flow that is not finished
// yet has the shape, and Check says what it lacks.
func Parse(data []byte) (*Document, []Problem) {
	if len(data) > maxText {
		return nil, []Problem{{Code: "shape", Level: LevelError, Params: map[string]any{"message": "is larger than 256 KB"}}}
	}
	var raw any
	if err := decode(data, &raw); err != nil {
		return nil, []Problem{{Code: "shape", Level: LevelError}}
	}
	if bad := shape(raw, schema(), ""); len(bad) > 0 {
		return nil, shapeProblems(raw, bad)
	}
	d := &Document{}
	if err := decode(data, d); err != nil {
		return nil, []Problem{{Code: "shape", Level: LevelError, Params: map[string]any{"message": err.Error()}}}
	}
	d.byID = make(map[string]*Step, len(d.Steps))
	for i := range d.Steps {
		s := &d.Steps[i]
		if d.byID[s.ID] == nil {
			d.byID[s.ID] = s
		}
	}
	return d, nil
}

// maxText is how large a flow can be, in bytes.
const maxText = 256 << 10

// Step is the step with this id, or nil.
func (d *Document) Step(id string) *Step { return d.byID[id] }

// Called is what people call the flow.
func (d *Document) Called() string {
	if d.Title != "" {
		return d.Title
	}
	return d.Name
}

// First is the step a process begins with.
func (d *Document) First() string {
	if d.Start.Next == "" && len(d.Steps) > 0 {
		return d.Steps[0].ID
	}
	return d.Start.Next
}

// Fingerprint is the same for two flows that do the same: how they are drawn does not count.
func Fingerprint(data []byte) (string, error) {
	var raw map[string]any
	if err := decode(data, &raw); err != nil {
		return "", err
	}
	does := maps.Clone(raw)
	delete(does, "view")
	text, err := json.Marshal(does) // the keys of a map are written in order
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(text)
	return hex.EncodeToString(sum[:]), nil
}
