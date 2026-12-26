package ir

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
)

// Behavior is what a behavior file adds to a TMF spec: what its records are called, the first
// values the spec leaves open, and actions with what follows from them (docs/app-contract.md,
// 1.7). The shape of the data stays that of the spec; nil = the spec alone.
type Behavior struct {
	Spec      string             `json:"spec"`
	Title     Text               `json:"title"`
	Resources []BehaviorResource `json:"resources"`
}

// Resource finds what is said about a resource; nil = nothing.
func (b *Behavior) Resource(name string) *BehaviorResource {
	if b == nil {
		return nil
	}
	for i := range b.Resources {
		if b.Resources[i].Name == name {
			return &b.Resources[i]
		}
	}
	return nil
}

// Text is a text in one or more languages. One that is the same in all of them has the key "".
type Text map[string]string

// UnmarshalJSON reads a plain text, or one by language.
func (t *Text) UnmarshalJSON(data []byte) error {
	var one string
	if json.Unmarshal(data, &one) == nil {
		*t = Text{"": one}
		return nil
	}
	var by map[string]string
	if err := json.Unmarshal(data, &by); err != nil {
		return fmt.Errorf("a text, or one for each language: %w", err)
	}
	*t = by
	return nil
}

// In is the text in a language; "" when it was not written in it.
func (t Text) In(language string) string {
	if s := t[language]; s != "" {
		return s
	}
	return t[""]
}

// Languages are those the text is in, sorted; "" = any.
func (t Text) Languages() []string { return slices.Sorted(maps.Keys(t)) }

// BehaviorResource is what is said about one resource of the spec.
type BehaviorResource struct {
	Name     string            `json:"name"`
	Status   string            `json:"status"` // the attribute that says where a record stands
	Called   []string          `json:"called"` // what a record without a name is known by
	Fields   []BehaviorField   `json:"fields"`
	Actions  []BehaviorAction  `json:"actions"`
	Examples []json.RawMessage `json:"examples"`
}

// BehaviorField is what is said about an attribute, or a short name for one that lies deep.
type BehaviorField struct {
	Name       string          `json:"name"`
	At         string          `json:"at"`
	Label      Text            `json:"label"`
	Labels     map[string]Text `json:"labels"` // what its values are called
	Initial    *Value          `json:"initial"`
	Managed    bool            `json:"managed"`    // only the service writes it
	AutoNumber string          `json:"autoNumber"` // pattern of its numbers
	Personal   bool            `json:"personal"`
	Hidden     bool            `json:"hidden"` // left out of the list of capabilities
}

// Place is where the attribute is: its own name, unless that is a short one.
func (f BehaviorField) Place() string {
	if f.At != "" {
		return f.At
	}
	return f.Name
}

// What a Value is.
const (
	ValueIs     = ""       // Is, as it was written
	ValueNow    = "now"    // the time of the service
	ValueMe     = "me"     // whoever asks
	ValueNull   = "null"   // nothing
	ValueFrom   = "from"   // what is at From, or else Or
	ValueSame   = "same"   // of a condition: what is at From, and no condition when nothing is
	ValueNumber = "number" // the number of the row, from 1: "{n}"
)

// Value is what an action writes, or compares with.
type Value struct {
	Kind string
	Is   any // a text, a json.Number, true or false
	From string
	Or   *Value
}

// UnmarshalJSON reads now, me, null, "{n}", {from}, {from, or}, {same}, or a value as it is.
func (v *Value) UnmarshalJSON(data []byte) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	var raw any
	if err := dec.Decode(&raw); err != nil {
		return err
	}
	switch x := raw.(type) {
	case nil:
		*v = Value{Kind: ValueNull}
	case map[string]any:
		var o struct {
			From string `json:"from"`
			Same string `json:"same"`
			Or   *Value `json:"or"`
		}
		if err := json.Unmarshal(data, &o); err != nil {
			return err
		}
		*v = Value{Kind: ValueFrom, From: o.From, Or: o.Or}
		if o.Same != "" {
			*v = Value{Kind: ValueSame, From: o.Same}
		}
	case string:
		switch x {
		case ValueNow, ValueMe:
			*v = Value{Kind: x}
		case "{n}":
			*v = Value{Kind: ValueNumber}
		default:
			*v = Value{Is: x}
		}
	default:
		*v = Value{Is: x}
	}
	return nil
}

// BehaviorAction is something that can be done, and what comes of it.
type BehaviorAction struct {
	Name     string              `json:"name"`
	Kind     string              `json:"kind"`  // create: it happens when a record is made
	About    string              `json:"about"` // the resource people find it with
	Label    Text                `json:"label"`
	Hint     Text                `json:"hint"`
	Icon     string              `json:"icon"`
	Tone     string              `json:"tone"`
	Confirm  Text                `json:"confirm"`
	From     []string            `json:"from"`
	To       string              `json:"to"`
	Ask      []BehaviorAsk       `json:"ask"`
	Send     map[string]Value    `json:"send"` // what the spec needs and nobody is asked for
	Reason   *BehaviorReason     `json:"reason"`
	Set      map[string]Value    `json:"set"`
	Failed   *BehaviorFailed     `json:"failed"`
	Effects  []BehaviorEffect    `json:"effects"`
	Refusals map[string]Text     `json:"refusals"`
	Undo     *BehaviorUndo       `json:"undo"`
	Example  *BehaviorExample    `json:"example"`
	Retired  *BehaviorRetirement `json:"retired"`
}

// Creates reports whether the action happens when a record is made.
func (a BehaviorAction) Creates() bool { return a.Kind == "create" }

// BehaviorAsk is something whoever acts has to say, or may.
type BehaviorAsk struct {
	Name      string            `json:"name"`
	Label     Text              `json:"label"`
	Help      Text              `json:"help"`
	At        string            `json:"at"`   // where it goes in the request
	Type      string            `json:"type"` // of one that is no attribute: only effects use it
	Of        []BehaviorAsk     `json:"of"`   // of a list: what is asked for each row
	With      map[string]string `json:"with"` // of a reference: what is sent beside its id
	Optional  bool              `json:"optional"`
	Personal  bool              `json:"personal"`
	Min       *json.Number      `json:"min"`
	Max       *json.Number      `json:"max"`
	MaxLength int               `json:"maxLength"`
}

// Place is where the answer goes: its own name, unless that is a short one.
func (q BehaviorAsk) Place() string {
	if q.At != "" {
		return q.At
	}
	return q.Name
}

// BehaviorReason lets whoever acts say why.
type BehaviorReason struct {
	Label    Text `json:"label"`
	Optional bool `json:"optional"`
}

// BehaviorFailed is what becomes of a new record whose action was refused, for a caller who
// expects a record in any case.
type BehaviorFailed struct {
	To  string           `json:"to"`
	Set map[string]Value `json:"set"`
}

// UnmarshalJSON reads the status alone, or {to, set}.
func (f *BehaviorFailed) UnmarshalJSON(data []byte) error {
	if json.Unmarshal(data, &f.To) == nil {
		return nil
	}
	type plain BehaviorFailed
	return json.Unmarshal(data, (*plain)(f))
}

// BehaviorUndo says how to take an action back.
type BehaviorUndo struct {
	Action string // auto: the service puts back what it has changed; else the action that does it
	Never  Text   // why it cannot be taken back
}

// UndoAuto is an action the service takes back by itself.
const UndoAuto = "auto"

// UnmarshalJSON reads auto, an action, or {never}.
func (u *BehaviorUndo) UnmarshalJSON(data []byte) error {
	if json.Unmarshal(data, &u.Action) == nil {
		return nil
	}
	var o struct {
		Never Text `json:"never"`
	}
	if err := json.Unmarshal(data, &o); err != nil {
		return err
	}
	u.Never = o.Never
	return nil
}

// BehaviorExample is an action with what it needs, for tests and for trying a flow out.
type BehaviorExample struct {
	Record string                     `json:"record"` // the id of one of the examples of the resource
	Input  map[string]json.RawMessage `json:"input"`
}

// BehaviorRetirement: the action still works and is not offered any more.
type BehaviorRetirement struct {
	Since   string `json:"since"`
	Instead string `json:"instead"`
	Why     Text   `json:"why"`
}

// What an effect does. Each kind has a file in internal/gen and one in platform/effect.
const (
	EffectChange   = "change"
	EffectAdd      = "add"
	EffectSubtract = "subtract"
	EffectCreate   = "create"
	EffectAppend   = "append"
)

// BehaviorEffect is what an action does to another record, or to a list.
type BehaviorEffect struct {
	Do       string           `json:"do"`
	Each     string           `json:"each"` // once for every row of this list
	When     json.RawMessage  `json:"when"` // a condition as in a flow (kontrak/flow-api.md, 1)
	Record   *BehaviorTarget  `json:"record"`
	None     string           `json:"none"`   // the refusal when the record is not there
	Refuse   string           `json:"refuse"` // the refusal when it cannot be done
	From     []string         `json:"from"`
	To       string           `json:"to"`
	Set      map[string]Value `json:"set"`
	Field    string           `json:"field"`
	Amount   *Value           `json:"amount"`
	Min      *json.Number     `json:"min"`
	Max      *json.Number     `json:"max"`
	Fill     map[string]Value `json:"fill"` // of the row, or of the record that asks, afterwards
	Resource string           `json:"resource"`
	As       string           `json:"as"`
	List     string           `json:"list"`
}

// BehaviorTarget is the record an effect is about: what a reference leads to, or the first one
// that fits.
type BehaviorTarget struct {
	Ref   string
	Find  string
	Where map[string]Value
	None  string
}

// UnmarshalJSON reads a path, or {find, where, none}.
func (t *BehaviorTarget) UnmarshalJSON(data []byte) error {
	if json.Unmarshal(data, &t.Ref) == nil {
		return nil
	}
	var o struct {
		Find  string           `json:"find"`
		Where map[string]Value `json:"where"`
		None  string           `json:"none"`
	}
	if err := json.Unmarshal(data, &o); err != nil {
		return err
	}
	t.Find, t.Where, t.None = o.Find, o.Where, o.None
	return nil
}
