package effect

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"tmfoda/internal/capability"
	"tmfoda/internal/when"
)

// The kinds of record of the tests: goods on shelves, bookings of them, orders, and bills.
var kinds = map[string]*Resource{
	"Shelf":   {Name: "Shelf", Status: "state", Touched: "lastUpdate", Known: "name", Href: "/api/shelf"},
	"Booking": {Name: "Booking", Status: "state", Initial: []Put{{At: "state", Value: Value{Is: "asked"}}, {At: "madeAt", Value: Value{Kind: Now}}}, Managed: []string{"state", "madeAt"}},
	"Order": {Name: "Order", Status: "state", Known: "id", Initial: []Put{{At: "state", Value: Value{Kind: From, Path: "wanted", Or: &Value{Is: "new"}}},
		{At: "line[].state", Value: Value{Is: "new"}}}, Numbers: []Number{{At: "id", Pattern: "ORD-{000}"}}},
	"Bill": {Name: "Bill", Status: "state", Touched: "lastUpdate", Known: "no", Numbers: []Number{{At: "no", Pattern: "INV-{000}"}}},
	"Item": {Name: "Item", Deletes: true},
}

func num(s string) json.Number { return json.Number(s) }
func is(v any) Value           { return Value{Is: v} }
func from(path string) Value   { return Value{Kind: From, Path: path} }

var book = &Action{Name: "book", Resource: "Booking", Creates: true, To: "held",
	Failed: &Failed{To: "refused", Set: []Put{{"item[].state", is("refused")}}},
	Effects: []Effect{{Do: Subtract, Each: "item", Resource: "Shelf", None: "nothing-there", Refuse: "too-few", Field: "level", Amount: from("item.wanted"), Min: "0",
		Where: []Put{{"goods.product.id", from("item.product.id")}, {"id", Value{Kind: Same, Path: "item.shelf.id"}}, {"state", is("open")}},
		Fill:  []Put{{"taken", from("record")}, {"held", from("item.wanted")}, {"state", is("held")}}}}}

var release = &Action{Name: "release", Resource: "Booking", From: []string{"held"}, To: "done", Set: []Put{{"validFor.endDateTime", Value{Kind: Now}}, {"item[].state", is("done")}},
	Effects: []Effect{{Do: Add, Each: "item", Resource: "Shelf", Record: "item.taken", None: "shelf-gone", Field: "level", Amount: from("item.held"), Fill: []Put{{"held.amount", is(num("0"))}}}}}

var hold = &Action{Name: "hold", Resource: "Order", From: []string{"new", "going"}, To: "held", Undo: true, Set: []Put{{"line[].state", is("held")}},
	Ask: []Ask{{Name: "reason"}, {Name: "priority", At: "priority"}},
	Effects: []Effect{{Do: Append, List: "note", When: map[string]any{"field": "ask.reason", "filled": true},
		Set: []Put{{"text", from("ask.reason")}, {"author", Value{Kind: Me}}, {"date", Value{Kind: Now}}}}}}

var approve = &Action{Name: "approve", Resource: "Order", From: []string{"new", "held"}, To: "going", Undo: true, Set: []Put{{"line[].state", is("going")}}}

var cancel = &Action{Name: "cancel", Resource: "Item", Creates: true, Effects: []Effect{{Do: Change, Resource: "Order", Record: "order", None: "no-order", From: []string{"new", "held", "going"},
	Refuse: "too-late", To: "cancelled", Set: []Put{{"cancelledAt", Value{Kind: Now}}, {"reason", from("reason")}, {"line[].state", is("cancelled")}}}}}

var issue = &Action{Name: "issue", Resource: "Bill", Creates: true, Address: true, To: "new", Set: []Put{{"left", from("amount")}, {"kind", is("bill")}, {"lastUpdate", Value{Kind: Now}}},
	Effects: []Effect{{Do: Create, Resource: "Item", Set: []Put{{"name", from("ask.subject")}, {"bill", Value{Kind: From, Path: "this", With: map[string]any{"@type": "BillRef"}}}, {"amount", from("amount")}}}}}

var withdraw = &Action{Name: "withdraw", Resource: "Bill", From: []string{"new"}, To: "settled", Set: []Put{{"left.value", is(num("0"))}, {"lastUpdate", Value{Kind: Now}}},
	Effects: []Effect{
		{Do: Create, Resource: "Bill", As: "credit", Set: []Put{{"kind", is("credit")}, {"state", is("settled")}, {"party", from("party")}, {"amount", from("left")}}},
		{Do: Append, List: "payment", Set: []Put{{"amount", from("left")}, {"by", from("credit")}}}}}

// world keeps records in memory, and what the actions have done.
type world struct {
	t    *testing.T
	rows map[Key]Doc
	n    int
	logs [][]Entry
}

func doc(t *testing.T, text string) Doc {
	t.Helper()
	dec := json.NewDecoder(strings.NewReader(text))
	dec.UseNumber()
	var out Doc
	if err := dec.Decode(&out); err != nil {
		t.Fatalf("%s: %v", text, err)
	}
	return out
}

func show(v any) string {
	s, _ := capability.Text(v)
	return s
}

func newWorld(t *testing.T) *world {
	w := &world{t: t, rows: map[Key]Doc{}}
	for k, text := range map[Key]string{
		{"Shelf", "s1"}: `{"id":"s1","name":"East","state":"open","level":{"amount":3,"units":"pcs"},"goods":{"product":{"id":"p1"}}}`,
		{"Shelf", "s2"}: `{"id":"s2","name":"West","state":"open","level":{"amount":1,"units":"pcs"},"goods":{"product":{"id":"p2"}}}`,
		{"Shelf", "s3"}: `{"id":"s3","name":"Far","state":"open","level":{"amount":9,"units":"pcs"},"goods":{"product":{"id":"p1"}}}`,
		{"Shelf", "s4"}: `{"id":"s4","name":"Shut","state":"shut","level":{"amount":99,"units":"pcs"},"goods":{"product":{"id":"p3"}}}`,
		{"Order", "o1"}: `{"id":"o1","state":"new","line":[{"id":"1","state":"new"},{"id":"2","state":"new"}]}`,
		{"Bill", "b1"}:  `{"id":"b1","no":"INV-1","state":"new","party":[{"id":"c"}],"left":{"unit":"IDR","value":500}}`,
	} {
		w.rows[k] = doc(t, text)
	}
	return w
}

func (w *world) work(a *Action, id string, record Doc, ask map[string]any) *Work {
	return &Work{Action: a, Resources: kinds, ID: id, Record: record, Ask: ask, Me: Person{ID: "u1", Name: "Ani"}, Now: time.Date(2026, 12, 27, 1, 2, 3, 0, time.UTC),
		Get: func(k Key) (Doc, error) { return w.rows[k], nil },
		Find: func(resource string, where map[string]any) ([]Doc, error) {
			var out []Doc
			for k, row := range w.rows {
				fits := k.Resource == resource
				for place, v := range where {
					fits = fits && slices.ContainsFunc(when.Resolve(row, place), func(x any) bool { return show(x) == show(v) })
				}
				if fits {
					out = append(out, row)
				}
			}
			slices.SortFunc(out, func(a, b Doc) int { return strings.Compare(a["id"].(string), b["id"].(string)) })
			return out, nil
		},
		NewID: func(resource string, _ Doc) (string, error) {
			w.n++
			return fmt.Sprintf("%s-%d", strings.ToLower(resource), w.n), nil
		},
	}
}

// keep writes what a result says, the way the database would.
func (w *world) keep(k Key, r *Result) {
	w.rows[k] = doc(w.t, show(r.Record))
	w.rows[k]["id"] = k.ID
	for _, o := range r.Others {
		w.rows[o.Key] = doc(w.t, show(o.Is))
	}
	for _, m := range r.Made {
		w.rows[m.Key] = doc(w.t, show(m.Doc))
	}
	w.logs = append(w.logs, Finish(r.Log, kinds, func(k Key) Doc { return w.rows[k] }))
}

func (w *world) do(a *Action, id, record string, ask map[string]any) (Doc, error) {
	w.t.Helper()
	was := w.rows[Key{a.Resource, id}]
	if a.Creates {
		was = doc(w.t, record)
	}
	work := w.work(a, id, was, ask)
	if a.Creates {
		if err := work.Clean(); err != nil {
			w.t.Fatal(err)
		}
	}
	before := show(w.all())
	r, err := work.Do()
	if show(w.all()) != before {
		w.t.Fatalf("%s has written into the records it was given", a.Name)
	}
	if err != nil {
		return nil, err
	}
	w.keep(Key{a.Resource, id}, r)
	return w.rows[Key{a.Resource, id}], nil
}

func (w *world) back(i int) error {
	b, err := TakeBack(w.logs[i], kinds, func(k Key) (Doc, error) { return w.rows[k], nil })
	if err != nil {
		return err
	}
	for _, c := range b.Changed {
		w.rows[c.Key] = doc(w.t, show(c.Is))
	}
	for _, k := range b.Gone {
		delete(w.rows, k)
	}
	return nil
}

func (w *world) all() map[string]any {
	out := map[string]any{}
	for k, row := range w.rows {
		out[k.Resource+" "+k.ID] = row
	}
	return out
}

func (w *world) at(resource, id, place string) string {
	return show(when.Read(w.rows[Key{resource, id}], place))
}

func (w *world) want(resource, id string, want map[string]string) {
	w.t.Helper()
	for place, v := range want {
		if got := w.at(resource, id, place); got != v {
			w.t.Errorf("%s %s: %s = %s, want %s", resource, id, place, got, v)
		}
	}
}

func (w *world) refused(err error, code string) {
	w.t.Helper()
	var r *Refusal
	if !errors.As(err, &r) || r.Code != code {
		w.t.Errorf("want a refusal %s, got %v", code, err)
	}
}

func TestBookAndRelease(t *testing.T) {
	w := newWorld(t)
	before := show(w.all())
	b, err := w.do(book, "k1", `{"state":"mine","item":[{"id":"1","product":{"id":"p1"},"wanted":{"amount":2},"held":{"amount":7}},{"id":"2","product":{"id":"p2"},"wanted":{"amount":1}}]}`, nil)
	if err != nil {
		t.Fatal(err)
	}
	if b["state"] != "held" || b["madeAt"] != "2026-12-27T01:02:03Z" {
		t.Errorf("booking = %s", show(b))
	}
	w.want("Booking", "k1", map[string]string{"item[0].held": `{"amount":2}`, "item[0].taken": `{"@referredType":"Shelf","href":"/api/shelf/s1","id":"s1","name":"East"}`, "item[1].state": `"held"`})
	w.want("Shelf", "s1", map[string]string{"level": `{"amount":1,"units":"pcs"}`})
	w.want("Shelf", "s2", map[string]string{"level.amount": "0"})

	if _, err := w.do(release, "k1", "", nil); err != nil {
		t.Fatal(err)
	}
	w.want("Booking", "k1", map[string]string{"state": `"done"`, "item[0].held.amount": "0", "validFor.endDateTime": `"2026-12-27T01:02:03Z"`})
	delete(w.rows, Key{"Booking", "k1"})
	if after := show(w.all()); after != before {
		t.Errorf("the shelves are not as they were:\n%s\n%s", before, after)
	}
}

func TestRefusals(t *testing.T) {
	w := newWorld(t)
	before := show(w.all())
	item := func(rows string) string { return `{"item":[` + rows + `]}` }
	for code, record := range map[string]string{
		"nothing-there": item(`{"product":{"id":"p1"},"wanted":{"amount":1}},{"product":{"id":"p9"},"wanted":{"amount":1}}`),
		"too-few":       item(`{"product":{"id":"p1"},"wanted":{"amount":3}},{"product":{"id":"p2"},"wanted":{"amount":2}}`),
		"unit":          item(`{"product":{"id":"p1"},"wanted":{"amount":1,"units":"kg"}}`),
		"amount":        item(`{"product":{"id":"p1"},"wanted":{"amount":-1}}`),
	} {
		_, err := w.do(book, "k", record, nil)
		w.refused(err, code)
	}
	// a request of the kit of TM Forum names no product, so nothing fits; and one shelf that is shut
	_, err := w.do(book, "k", item(`{"wanted":{"amount":1}}`), nil)
	w.refused(err, "nothing-there")
	_, err = w.do(book, "k", item(`{"product":{"id":"p3"},"wanted":{"amount":1}}`), nil)
	w.refused(err, "nothing-there")
	_, err = w.do(release, "k", "", nil)
	w.refused(err, RefuseStatus)
	if after := show(w.all()); after != before {
		t.Errorf("a refusal has changed something:\n%s", after)
	}
	// who wants a record in any case gets one that says so
	f, err := w.work(book, "k", doc(t, item(`{"wanted":{"amount":1}}`)), nil).Fail()
	if err != nil {
		t.Fatal(err)
	}
	if got := show(f.Record); got != `{"item":[{"state":"refused","wanted":{"amount":1}}],"madeAt":"2026-12-27T01:02:03Z","state":"refused"}` {
		t.Errorf("failed = %s", got)
	}
}

// What is read before anything is held may be half changed by somebody else: a guess refuses nothing. It says
// what the action uses, and when it runs into a no, everything it has read, so that all of that is held before
// the action is worked out for real.
func TestGuessRefusesNothing(t *testing.T) {
	w := newWorld(t)
	keys, err := w.work(book, "k", doc(t, `{"item":[{"product":{"id":"p2"},"wanted":{"amount":1}}]}`), nil).Guess()
	if err != nil || !slices.Equal(keys, []Key{{"Shelf", "s2"}}) {
		t.Errorf("enough: %v %v", keys, err)
	}
	too := doc(t, `{"item":[{"product":{"id":"p1"},"wanted":{"amount":1}},{"product":{"id":"p2"},"wanted":{"amount":2}}]}`) // s2 has one
	_, err = w.work(book, "k", too, nil).Do()
	w.refused(err, "too-few")
	keys, err = w.work(book, "k", too, nil).Guess()
	if err != nil || !slices.Contains(keys, Key{"Shelf", "s1"}) || !slices.Contains(keys, Key{"Shelf", "s2"}) {
		t.Errorf("too few: %v %v", keys, err)
	}
	if keys, err = w.work(release, "k", nil, nil).Guess(); err != nil || len(keys) != 0 {
		t.Errorf("a record that is not there: %v %v", keys, err)
	}
}

// The first record that has enough is taken, and two rows for the same goods count one after the other.
func TestTheFirstThatHasEnough(t *testing.T) {
	w := newWorld(t)
	_, err := w.do(book, "k", `{"item":[{"product":{"id":"p1"},"wanted":{"amount":2}},{"product":{"id":"p1"},"wanted":{"amount":2}},{"product":{"id":"p1"},"wanted":{"amount":1}}]}`, nil)
	if err != nil {
		t.Fatal(err)
	}
	w.want("Shelf", "s1", map[string]string{"level.amount": "0"})
	w.want("Shelf", "s3", map[string]string{"level.amount": "7"})
	w.want("Booking", "k", map[string]string{"item[1].taken.id": `"s3"`, "item[2].taken.id": `"s1"`})
	_, err = w.do(book, "k2", `{"item":[{"product":{"id":"p1"},"wanted":{"amount":1},"shelf":{"id":"s1"}}]}`, nil)
	w.refused(err, "too-few") // the one that was named has nothing left
}

func TestTakeBack(t *testing.T) {
	w := newWorld(t)
	before := show(w.all())
	if _, err := w.do(hold, "o1", "", map[string]any{"reason": "No goods", "priority": "1"}); err != nil {
		t.Fatal(err)
	}
	w.want("Order", "o1", map[string]string{"state": `"held"`, "line[1].state": `"held"`, "priority": `"1"`, "note": `[{"author":"Ani","date":"2026-12-27T01:02:03Z","text":"No goods"}]`})
	if err := w.back(0); err != nil {
		t.Fatal(err)
	}
	if after := show(w.all()); after != before {
		// an empty list is the same as none
		if after = strings.Replace(after, `"note":[],`, "", 1); after != before {
			t.Errorf("not as it was:\n%s\n%s", before, after)
		}
	}
	// two of them: the last one first
	w = newWorld(t)
	for _, a := range []*Action{approve, hold} {
		if _, err := w.do(a, "o1", "", nil); err != nil {
			t.Fatal(err)
		}
	}
	if w.at("Order", "o1", "note") != "null" {
		t.Error("nobody has said why, so there is nothing to note")
	}
	w.refused(w.back(0), RefuseChanged)
	if err := errors.Join(w.back(1), w.back(0)); err != nil {
		t.Fatal(err)
	}
	if after := show(w.all()); after != before {
		t.Errorf("not as it was:\n%s\n%s", before, after)
	}
}

// What was counted on in the meantime stays counted.
func TestTakeBackNumbers(t *testing.T) {
	take := &Action{Name: "take", Resource: "Order", Undo: true, Effects: []Effect{{Do: Subtract, Resource: "Shelf", Where: []Put{{"id", is("s1")}}, Field: "level", Amount: is(num("2.3")), Min: "0", Max: "3"}}}
	w := newWorld(t)
	for range 1 {
		if _, err := w.do(take, "o1", "", nil); err != nil {
			t.Fatal(err)
		}
	}
	w.want("Shelf", "s1", map[string]string{"level.amount": "0.7"})
	w.rows[Key{"Shelf", "s1"}]["level"].(map[string]any)["amount"] = num("0.2")
	if err := w.back(0); err != nil {
		t.Fatal(err)
	}
	w.want("Shelf", "s1", map[string]string{"level.amount": "2.5"})
	w.refused(w.back(0), RefuseLimit) // nothing keeps this log from being used twice but the engine
}

func TestCancel(t *testing.T) {
	w := newWorld(t)
	if _, err := w.do(cancel, "c1", `{"order":{"id":"o1"},"reason":"Changed my mind"}`, nil); err != nil {
		t.Fatal(err)
	}
	w.want("Order", "o1", map[string]string{"state": `"cancelled"`, "line[0].state": `"cancelled"`, "reason": `"Changed my mind"`, "cancelledAt": `"2026-12-27T01:02:03Z"`})
	_, err := w.do(cancel, "c2", `{"order":{"id":"o1"}}`, nil)
	w.refused(err, "too-late")
	_, err = w.do(cancel, "c3", `{"order":{"id":"o9"}}`, nil)
	w.refused(err, "no-order")
	_, err = w.do(cancel, "c4", `{}`, nil)
	w.refused(err, "no-order")
}

func TestRecordsThatAreMade(t *testing.T) {
	w := newWorld(t)
	b, err := w.do(issue, "b2", `{"party":[{"id":"c"}],"amount":{"unit":"IDR","value":12000000}}`, map[string]any{"subject": "Order 7"})
	if err != nil {
		t.Fatal(err)
	}
	if show(b["left"]) != `{"unit":"IDR","value":12000000}` {
		t.Errorf("bill = %s", show(b))
	}
	w.want("Item", "item-1", map[string]string{"name": `"Order 7"`, "bill": `{"@referredType":"Bill","@type":"BillRef","id":"b2"}`, "amount.value": "12000000"})

	if _, err := w.do(withdraw, "b1", "", nil); err != nil {
		t.Fatal(err)
	}
	w.want("Bill", "b1", map[string]string{"state": `"settled"`, "left": `{"unit":"IDR","value":0}`, "payment[0].amount": `{"unit":"IDR","value":500}`, "payment[0].by": `{"@referredType":"Bill","id":"bill-2"}`})
	w.want("Bill", "bill-2", map[string]string{"kind": `"credit"`, "amount": `{"unit":"IDR","value":500}`, "party": `[{"id":"c"}]`})
	// what a record refers to is there first
	r, err := w.work(issue, "b3", doc(t, `{"amount":{"value":1}}`), nil).Do()
	if err != nil || len(r.Made) != 1 || !r.Made[0].After {
		t.Errorf("made = %+v %v", r, err)
	}
	// and a record that was made can be taken away again, unless somebody has changed it
	if err := w.back(0); err != nil {
		t.Errorf("take back a new record: %v", err)
	}
	if w.rows[Key{"Item", "item-1"}] != nil {
		t.Error("the record that was made is still there")
	}
	w.rows[Key{"Bill", "bill-2"}]["kind"] = "other"
	w.refused(w.back(1), RefuseChanged)
}

func TestFirstValues(t *testing.T) {
	place := &Action{Name: "place", Resource: "Order", Creates: true}
	w := newWorld(t)
	for record, state := range map[string]string{`{"line":[{"id":"1"},{"id":"2","state":"going"}]}`: `"new"`, `{"wanted":"draft"}`: `"draft"`, `{"state":"going"}`: `"going"`} {
		o, err := w.do(place, "o", record, nil)
		if err != nil {
			t.Fatal(err)
		}
		if show(o["state"]) != state {
			t.Errorf("%s: state = %s", record, show(o["state"]))
		}
	}
	o, _ := w.do(place, "o", `{"line":[{"id":"1"},{"id":"2","state":"going"}]}`, nil)
	if got := show(o["line"]); got != `[{"id":"1","state":"new"},{"id":"2","state":"going"}]` {
		t.Errorf("rows = %s", got)
	}
}

func TestDiffers(t *testing.T) {
	a, b := doc(t, `{"id":"1","a":1,"b":[],"c":{"x":1,"y":2},"href":"x"}`), doc(t, `{"id":"1","a":1,"c":{"y":2,"x":3},"d":"n"}`)
	if got := Differs(a, b); !slices.Equal(got, []string{"c", "d"}) {
		t.Errorf("differs = %v", got)
	}
	if !bytes.Equal([]byte(sum(a)), []byte(sum(clone(a)))) || sum(a) == sum(b) {
		t.Error("the short text of a record")
	}
}
