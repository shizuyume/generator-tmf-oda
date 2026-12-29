package rules

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
	"time"

	"tmfoda/internal/when"
)

// States of a process.
const (
	Held      = "held"      // put aside: the flow is paused, or there are too many processes
	Running   = "running"   // a step is being done
	Waiting   = "waiting"   // for somebody, a time or an event
	Attention = "attention" // somebody has to look at it
	Undoing   = "undoing"   // what was done is being taken back
	Completed = "completed"
	Undone    = "undone"
	Cancelled = "cancelled"
)

// States of a step in a process (a visit).
const (
	Ready    = "ready"   // to be done as soon as somebody has time
	Working  = "working" // its request is saved and may have been sent
	WaitsFor = "waiting"
	Done     = "done"
	Refused  = "refused" // went the way of a refusal, or of an answer that did not come
	Stuck    = "stuck"
	Skipped  = "skipped"
	Stopped  = "stopped" // the process left it before it was done
	// TakenBack is a step whose effect was taken back.
	TakenBack = "undone"
)

// Kinds of visit.
const (
	kindDo   = "do"
	kindUndo = "undo"
)

// Run is one process.
type Run struct {
	ID        string
	Number    int64
	Status    string
	StartedAt time.Time
	// Start is what began it: the record of the event, or the answers of somebody, and `by`.
	Start  map[string]any
	Visits []*Visit
	Undo   *Leaving // set while the process leaves what it was doing
	Ended  *Ended
	Left   []Left // what was done and stays, although the rest was taken back
	Seq    int    // the last number given to a visit, or to the end of one

	// Log and Children are what a decision adds: lines of the history, and other flows to begin.
	Log      []Entry `json:"-"`
	Children []Child `json:"-"`
}

// Visit is one time that a process came to a step.
type Visit struct {
	Seq   int    // in the order they began
	End   int    // in the order they ended; 0 = not yet
	Step  string // the id of the step
	Place string // "" or, inside of a branch or row, <step>#<index>, joined with /
	Nth   int    // the nth visit to this step at this place
	Kind  string // do, or undo: it takes back the visit Of
	Of    int
	State string

	StartedAt time.Time
	EndedAt   *time.Time
	Due       *time.Time // when somebody has to look at it again; nil = never by itself

	Call     *Call          // of a step that calls a component
	Output   map[string]any // what steps.<id> is
	Input    map[string]any // what the action was given
	Back     *Back          // how it can be taken back
	Exit     string         // the way it went out
	Problem  *Attn          // why it is stuck
	Wait     *Wait          // what it waits for
	Rows     *Rows          // of parallel and each
	Handled  *Handled       // by whom, when somebody skipped it
	RunBelow string         // of a flow step: the process it began
}

// Call is what is known of calling a component.
type Call struct {
	Action    string // or the query
	Request   []byte // what is sent, as text: the same every time
	Turn      int    // which worker has it; an answer to an older turn is thrown away
	Round     int    // a new round has a new key
	Attempts  int
	FirstAt   *time.Time
	LastAt    *time.Time
	Unsure    bool   // it may have been done
	Component string // who is called
}

// Back is how a step is taken back.
type Back struct {
	State  string         `json:"state"` // possible, never, manual, none, working, done, failed
	Action string         `json:"action,omitempty"`
	Input  map[string]any `json:"input,omitempty"`
	Title  string         `json:"title,omitempty"`
	By     *Who           `json:"by,omitempty"`
	Text   string         `json:"text,omitempty"`
	Why    string         `json:"why,omitempty"`
	Run    string         `json:"run,omitempty"` // the process of another flow
	At     *time.Time     `json:"at,omitempty"`
}

// Attn is why somebody has to look at a step: a code of flow-api.md, 8.
type Attn struct {
	Code   string         `json:"code"`
	Params map[string]any `json:"params,omitempty"`
	Since  time.Time      `json:"since"`
}

// Wait is what a step waits for.
type Wait struct {
	Kind     string     `json:"kind"` // person, time, event, flow
	Until    *time.Time `json:"until,omitempty"`
	Reminded int        `json:"reminded,omitempty"`
	Late     bool       `json:"late,omitempty"`
	// Look: what it waits for may have happened before it was here, so the engine looks once more.
	Look bool `json:"look,omitempty"`
	// Told: the process of another flow knows that it has to take back what it did.
	Told bool `json:"told,omitempty"`
	// Who decides in place of whom the flow says, since somebody handed it over.
	Who *Who `json:"who,omitempty"`
}

// Rows is how far a step is that has others inside.
type Rows struct {
	Items []any `json:"items,omitempty"` // of each
	Total int   `json:"total"`
	Begun int   `json:"begun"`
	Done  []int `json:"done,omitempty"`
}

// Handled says who dealt with a step.
type Handled struct {
	By     map[string]any `json:"by,omitempty"`
	Reason string         `json:"reason,omitempty"`
	At     time.Time      `json:"at"`
}

// Leaving is a process on its way out of what it was doing.
type Leaving struct {
	Undo   bool           `json:"undo"`           // take back what was done
	Next   string         `json:"next,omitempty"` // where it goes on; empty = it ends
	Visit  int            `json:"visit,omitempty"`
	Why    string         `json:"why"` // step, stop, cancel, refused, failed, …
	Title  string         `json:"title,omitempty"`
	By     map[string]any `json:"by,omitempty"`
	Reason string         `json:"reason,omitempty"`
}

// Ended is how a process ended.
type Ended struct {
	As     string         `json:"as"` // completed, stopped, undone, cancelled
	Title  string         `json:"title,omitempty"`
	By     map[string]any `json:"by,omitempty"`
	Reason string         `json:"reason,omitempty"`
	Left   []Left         `json:"left,omitempty"`
	At     time.Time      `json:"at"`
}

// Left is something that was not taken back.
type Left struct {
	Step  string `json:"step"`
	Title string `json:"title"`
	Why   string `json:"why,omitempty"`
}

// Entry is a line of the history. It has names and codes, never the content of a record.
type Entry struct {
	Code   string
	Step   string
	Title  string
	Who    map[string]any
	Params map[string]any
}

// Child is another flow that a step begins.
type Child struct {
	Visit *Visit
	Flow  string
	Input map[string]any
}

// Active is a visit that is not over.
func (v *Visit) Active() bool { return v.End == 0 }

// Key is what a component recognises a call by. It stays the same for every attempt of a round.
func (r *Run) Key(v *Visit) string {
	return fmt.Sprintf("flow-%s-%d-%d", r.ID, v.Seq, v.Call.Round)
}

// Visit is the visit with this number, or nil.
func (r *Run) Visit(seq int) *Visit {
	if i, ok := slices.BinarySearchFunc(r.Visits, seq, func(v *Visit, n int) int { return cmp.Compare(v.Seq, n) }); ok {
		return r.Visits[i]
	}
	return nil
}

// active are the visits that are not over, in the order they began.
func (r *Run) active() []*Visit {
	var out []*Visit
	for _, v := range r.Visits {
		if v.Active() {
			out = append(out, v)
		}
	}
	return out
}

func (r *Run) next() int { r.Seq++; return r.Seq }

// status is what the visits add up to.
func (r *Run) status() string {
	switch {
	case r.Ended != nil:
		switch r.Ended.As {
		case "completed", "stopped":
			return Completed
		}
		return r.Ended.As
	case r.Status == Held:
		return Held
	}
	busy, stuck := false, false
	for _, v := range r.active() {
		stuck = stuck || v.State == Stuck
		busy = busy || v.State == Ready || v.State == Working
	}
	switch {
	case stuck:
		return Attention
	case r.Undo != nil:
		return Undoing
	case busy:
		return Running
	}
	return Waiting
}

// Data is what expressions at a place are looked up in.
func (r *Run) Data(place string, now time.Time) map[string]any {
	steps := map[string]any{}
	for _, v := range r.Visits { // the last one counts
		if v.Kind == kindDo && v.Output != nil && (v.State == Done || v.State == Skipped || v.State == TakenBack || v.State == Refused) && seen(v.Place, place) {
			steps[v.Step] = v.Output
		}
	}
	data := map[string]any{
		"start": r.Start,
		"steps": steps,
		"now":   now.UTC().Format(when.Instant),
		"run":   map[string]any{"number": r.Number, "startedAt": r.StartedAt.UTC().Format(when.Instant)},
	}
	if item, ok := r.item(place); ok {
		data["item"] = item
	}
	return data
}

// seen says whether what was done at one place is there for another: around it, and in branches that
// came together again. The rows of a list do not see each other.
func seen(from, at string) bool {
	return from == at || from == "" || strings.HasPrefix(at, from+"/") || at == "" || strings.HasPrefix(from, at+"/")
}

// item is the row that the innermost list around a place is at.
func (r *Run) item(place string) (any, bool) {
	for place != "" {
		outer, last := cutLast(place)
		id, index := cutPlace(last)
		for _, v := range slices.Backward(r.Visits) {
			if v.Step == id && v.Place == outer && v.Rows != nil {
				if v.Rows.Items != nil && index < len(v.Rows.Items) {
					return v.Rows.Items[index], true
				}
				break
			}
		}
		place = outer
	}
	return nil, false
}

func cutLast(place string) (outer, last string) {
	if i := strings.LastIndex(place, "/"); i >= 0 {
		return place[:i], place[i+1:]
	}
	return "", place
}

func cutPlace(part string) (step string, index int) {
	step, n, _ := strings.Cut(part, "#")
	_, _ = fmt.Sscanf(n, "%d", &index)
	return step, index
}

func inside(place, step string, index int) string {
	part := fmt.Sprintf("%s#%d", step, index)
	if place == "" {
		return part
	}
	return place + "/" + part
}
