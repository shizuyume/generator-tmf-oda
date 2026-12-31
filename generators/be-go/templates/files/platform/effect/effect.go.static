// Package effect works out what an action does: to its record, to others, and what it makes. It
// works on records as the API answers with them, so one engine is enough for every API, whatever
// the tables look like. Nothing is written here: the result says what has to be (engine.go in the
// services does that, in one transaction).
//
// These files are copied to templates/files/platform/effect (copy_test.go). What an action is comes
// from a behavior file or a domain definition; internal/gen has checked every name in it.
package effect

import (
	"fmt"
)

// Doc is a record in its JSON representation. Numbers are json.Number.
type Doc = map[string]any

// Resource is what the engine has to know about a kind of record.
type Resource struct {
	Name    string
	Status  string   // where it says how far the record is; "" = nowhere
	Initial []Put    // first values, where a new record has none
	Managed []string // places only the service writes: what others say about them does not count
	Numbers []Number
	Touched string // where it says when it was changed last; that alone is no change
	Known   string // the text a record is known by, for whoever refers to it; "" = none
	Href    string // the address of its records, without the id
	Deletes bool   // a record can be deleted, so what an action has made can be taken away again
	// Links are the references whose name and address are read from the record they are to, whenever they are read:
	// only which record it is counts, when something is taken back.
	Links []string
}

// Number is an attribute that gets the next number of a series, where a new record has none.
type Number struct{ At, Pattern string }

// Kinds of a Value.
const (
	Is    = ""      // Text: what is written
	Now   = "now"   // the time
	Me    = "me"    // who acts
	Null  = "null"  // nothing
	From  = "from"  // what is at Path, or else Or
	Same  = "same"  // in Where: what is at Path; no condition when nothing is there
	Count = "count" // the number of the row, from 1
)

// Value is what is written, or looked for. A path starts at the record itself, as it was before,
// or at one of ask, item (a row of Each), record (the one the effect is about), this (the record
// itself, as a reference) and the names of records that effects have made (As).
type Value struct {
	Kind string
	Is   any
	Path string
	Or   *Value
	// With is what a reference needs beside its id where it is written.
	With map[string]any
	// Reference says that Me is written as a reference, not as a name.
	Reference bool
}

// Put is a value and where it goes: a.b, list[] (every row), list[0], list[key=value].
type Put struct {
	At string
	Value
}

// Action is something that can be done.
type Action struct {
	Name     string // the last part of its permission and of its address
	Full     string // <component>.<resource>.<action>
	Resource string // whose record it is about
	Creates  bool   // it happens when a record is made
	Address  bool   // Creates: at an address of its own, not at the POST of the spec
	Checked  bool   // Creates: what it asks for is checked at the POST too, because no spec says otherwise (a domain definition)
	From     []string
	To       string
	Ask      []Ask
	Set      []Put
	Failed   *Failed
	Effects  []Effect
	Refusals map[string]string // what the codes mean
	Undo     bool              // the service takes it back by itself
	On       *On               // Creates: it can be done to a record that is there
}

// On is the record an action that makes one is done to: cancelling makes a cancellation, of an
// order that can still be cancelled.
type On struct {
	Resource string
	From     []string // the status that record has to have; none = any
}

// Ask is something whoever acts says, or may.
type Ask struct {
	Name     string
	At       string // where it goes in the record; "" = nowhere: only effects use it, as ask.<name>
	Type     string // of one that goes nowhere: text, number, integer, boolean, datetime, money, quantity
	Required bool
	Min, Max string // decimal; "" = none
	Length   int    // of a text; 0 = any
	Of       []Ask  // of the rows of a list
}

// Failed is what a new record becomes when its action is refused and whoever asked wants a record
// in any case (a client of TM Forum).
type Failed struct {
	To  string
	Set []Put
}

// What an effect does. Each has a method of run in a file of its own.
const (
	Change   = "change"
	Add      = "add"
	Subtract = "subtract"
	Create   = "create"
	Append   = "append"
)

// Effect is what an action does beside changing its own record.
type Effect struct {
	Do       string
	Each     string         // once for every row of this list of the record
	When     map[string]any // only if this holds (package when)
	Resource string         // the kind of record it is about, or makes; "" = the record itself
	Record   string         // a reference to that record
	Where    []Put          // or what it has: the first one, by id, that it can be done to
	None     string         // the refusal when there is no such record
	Refuse   string         // the refusal when it cannot be done to it
	From     []string       // the status it has to have
	To       string
	Set      []Put
	Field    string // the number, quantity or money that is counted
	Amount   Value
	Min, Max string // decimal; "" = none
	Fill     []Put  // of the row, or of the record itself, afterwards; record = the one it was done to
	As       string // what the record that is made is called from there on
	List     string // the list that gets a row
}

// Refusals the engine has of its own. An action may give them words of its own.
const (
	RefuseStatus  = "status"        // not in this state
	RefuseMissing = "missing"       // a record it needs is not there
	RefuseLimit   = "limit"         // it would go below or above what is allowed
	RefuseUnit    = "unit"          // two units that cannot be counted together
	RefuseAmount  = "amount"        // no amount, or less than nothing taken away
	RefuseChanged = "changed-since" // what is to be taken back has been changed in the meantime
	RefuseUnclear = "unclear"       // a condition nobody can judge
)

// Refusal is a no: the rules of the action are against it. Nothing has happened.
type Refusal struct {
	Code string
	What string // for the log: which record, which attribute
}

func (r *Refusal) Error() string {
	if r.What == "" {
		return "refused: " + r.Code
	}
	return "refused: " + r.Code + ": " + r.What
}

func refuse(code, fallback, format string, a ...any) *Refusal {
	if code == "" {
		code = fallback
	}
	return &Refusal{Code: code, What: fmt.Sprintf(format, a...)}
}

// Entry is one thing an action has done, so that it can be taken back.
type Entry struct {
	Resource string `json:"resource"`
	ID       string `json:"id"`
	At       string `json:"at,omitempty"`
	Was      any    `json:"was,omitempty"` // what was at At
	Is       any    `json:"is,omitempty"`  // what is there since
	By       string `json:"by,omitempty"`  // what was added to the number at At, which may have been counted on since
	Min      string `json:"min,omitempty"`
	Max      string `json:"max,omitempty"`
	Row      any    `json:"row,omitempty"`  // the row the list At got
	Made     string `json:"made,omitempty"` // the record itself was made: what it looked like
}

// Key names a record.
type Key struct{ Resource, ID string }

// Changed is a record before and after.
type Changed struct {
	Key
	Was, Is Doc
}

// Made is a record that has to be made.
type Made struct {
	Key
	Doc   Doc
	After bool // it refers to the record of the action, which has to be there first
}

// Result is what has to be written.
type Result struct {
	Record Doc       // the record of the action, as it is afterwards
	Others []Changed // other records, by resource and id
	Made   []Made    // in the order they refer to each other
	Log    []Entry
}

// Touches are the records that were there before and that the action changes or relies on.
func (r *Result) Touches() []Key {
	out := make([]Key, len(r.Others))
	for i, o := range r.Others {
		out[i] = o.Key
	}
	return out
}
