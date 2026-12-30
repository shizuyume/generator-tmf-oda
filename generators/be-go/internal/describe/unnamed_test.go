package describe

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/capability"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/names"
)

// withoutBehavior is the parts of the tests as their spec has them: nothing is said of what they do, and the
// names are those in dir.
func withoutBehavior(t *testing.T, dir string) Component {
	t.Helper()
	doc, err := ir.Load("../ir/testdata/parts.bridge.json")
	if err != nil {
		t.Fatal(err)
	}
	doc.IR.Meta.Component = "parts"
	model, err := gen.Build(doc)
	if err != nil {
		t.Fatal(err)
	}
	n, err := names.Load(dir, "tmf900")
	if err != nil {
		t.Fatal(err)
	}
	return Component{Doc: doc, Model: model, Names: n}
}

// namesWith are the names of the tests with one line of tmf900.yaml written otherwise.
func namesWith(t *testing.T, line, instead string) string {
	t.Helper()
	dir := t.TempDir()
	for _, name := range []string{"common.yaml", "tmf900.yaml"} {
		data, err := os.ReadFile(filepath.Join("testdata", "names", name))
		if err != nil {
			t.Fatal(err)
		}
		if name == "tmf900.yaml" {
			if !strings.Contains(string(data), line) {
				t.Fatalf("tmf900.yaml has no %q", line)
			}
			data = []byte(strings.Replace(string(data), line, instead, 1))
		}
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func strs(unnamed []Unnamed, needed bool) []string {
	var out []string
	for _, u := range unnamed {
		if u.Needed == needed {
			out = append(out, u.String())
		}
	}
	slices.Sort(out)
	return out
}

// What cannot be left out stops generate: a kind of record, a status and its values. Other values that
// have no name are made up, and told.
func TestUnnamed(t *testing.T) {
	_, unnamed, err := List(withoutBehavior(t, "testdata/names"))
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"CancelPartOrder.state", "CancelPartOrder.state = asked", "CancelPartOrder.state = done", "CancelPartOrder.state = refused",
		"PartBill.state", "PartBill.state = new", "PartBill.state = settled", "PartBillItem",
		"PartOrder.state", "PartOrder.state = cancelled", "PartOrder.state = draft", "PartOrder.state = going", "PartOrder.state = held", "PartOrder.state = new"}
	if got := strs(unnamed, true); !slices.Equal(got, want) {
		t.Errorf("a status without a name:\n have %q\n want %q", got, want)
	}
	if got := strs(unnamed, false); got != nil {
		t.Errorf("made up: %q", got)
	}

	// a value of an attribute that is not the status
	dir := namesWith(t, "plural: { id: Rak, en: Shelves } }", "fields: { shelfState: { id: Keadaan, en: State, values: { open: { id: Buka, en: Open } } } } }")
	_, unnamed, err = List(withoutBehavior(t, dir))
	if err != nil {
		t.Fatal(err)
	}
	if got := strs(unnamed, false); !slices.Equal(got, []string{"Shelf.shelfState = shut"}) {
		t.Errorf("a value of another attribute: %q", got)
	}

	// a status the behavior hides on purpose
	c := parts(t, "en")
	r := c.Doc.Behavior.Resource("PartBill")
	i := slices.IndexFunc(r.Fields, func(f ir.BehaviorField) bool { return f.Name == "state" })
	r.Fields[i].Hidden = true
	data, unnamed, err := List(c)
	if err != nil {
		t.Fatal(err)
	}
	l, err := capability.Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	if got := strs(unnamed, true); !slices.Equal(got, []string{"PartBillItem"}) || l.Resources["partBill"].States != nil {
		t.Errorf("a status that is hidden: %q", got)
	}
}

// With all, what is lacking is every attribute that is not shown, and its values: of a list the rows too.
func TestLackingAll(t *testing.T) {
	c := withoutBehavior(t, "testdata/names")
	some, err := Lacking(c, false)
	if err != nil {
		t.Fatal(err)
	}
	all, err := Lacking(c, true)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(all[:len(some)], some) {
		t.Error("what generate needs does not come first")
	}
	have := strs(all, false)
	for _, want := range []string{"Shelf.shelfState", "Shelf.shelfState = open", "PartOrder.partOrderItem.state", "PartOrder.partOrderItem.state = going", "Booking.bookingItem"} {
		if !slices.Contains(have, want) {
			t.Errorf("%s is not there", want)
		}
	}
	for _, u := range all {
		if s := u.String(); strings.Contains(s, "@") || strings.HasSuffix(s, ".href") || strings.HasSuffix(s, ".id") ||
			slices.Contains([]string{"PartOrder.category", "PartOrder.partOrderItem.product", "Shelf.name"}, s) {
			t.Errorf("%s is lacking", s)
		}
	}
}

func TestSkeleton(t *testing.T) {
	got := Skeleton("tmf900", []Unnamed{
		{Resource: "PartOrder", Place: "state", Needed: true},
		{Resource: "PartOrder", Place: "state", Value: "new", Needed: true},
		{Resource: "PartOrder", Place: "state", Value: "In study", Needed: true},
		{Resource: "PartOrder", Place: "category", Value: "true"},
		{Resource: "PartBillItem", Needed: true},
		{Resource: "PartBillItem", Place: "note"},
	})
	want := `# What specs/names/tmf900.yaml lacks (names/v1). Write both languages and put it into the file;
# generate stops until every name marked needed is there. What has no name is not shown.
apiVersion: names/v1
spec: tmf900
resources:
  PartOrder:
    fields:
      state:
        id: "" # needed
        en: ""
        values:
          new: { id: "", en: "" } # needed
          In study: { id: "", en: "" } # needed
      category:
        values:
          "true": { id: "", en: "" }
  PartBillItem:
    title: { id: "", en: "" } # needed
    fields:
      note: { id: "", en: "" }
`
	if got != want {
		t.Errorf("have\n%s\nwant\n%s", got, want)
	}
	if got := Skeleton("tmf900", nil); !strings.HasSuffix(got, "resources: {} # it lacks nothing\n") {
		t.Errorf("nothing lacking:\n%s", got)
	}
	// filled in, it is a file of names
	whole := Skeleton("tmf900", []Unnamed{{Resource: "Shelf", Needed: true}, {Resource: "Shelf", Place: "shelfState"}, {Resource: "Shelf", Place: "shelfState", Value: "open"}})
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "tmf900.yaml"), []byte(strings.ReplaceAll(whole, `""`, "X")), 0o644); err != nil {
		t.Fatal(err)
	}
	n, err := names.Load(dir, "tmf900")
	if err != nil || n.Resource("Shelf") == nil || n.Field("Shelf", "shelfState") == nil || n.Field("Shelf", "shelfState").Values[0].Is != "open" {
		t.Errorf("filled in: %v\n%s", err, whole)
	}
}

// A list that does not fit capabilities/v1, or names what is not in it, is told so.
func TestCheck(t *testing.T) {
	data, _, err := List(parts(t, "en"))
	if err != nil {
		t.Fatal(err)
	}
	if problems := Check(data); problems != nil {
		t.Fatalf("the list of parts: %q", problems)
	}
	for _, c := range []struct {
		what string
		edit func(l map[string]any)
		want string
	}{
		{"an action without a title", func(l map[string]any) { delete(member(l, "actions", "parts.shelf.book"), "title") }, "missing property 'title'"},
		{"an event that is not there", func(l map[string]any) { member(l, "actions", "parts.shelf.book")["emits"] = []any{"parts.shelf.gone"} },
			"action parts.shelf.book tells parts.shelf.gone, which is not in the list"},
		{"an action that takes back, and is not there", func(l map[string]any) {
			member(l, "actions", "parts.shelf.book")["undo"] = map[string]any{"action": "parts.shelf.unbook", "input": map[string]any{"record": "output.record"}}
		}, "action parts.shelf.book is taken back by parts.shelf.unbook, which is not in the list"},
		{"a search by what is no field", func(l map[string]any) { member(l, "queries", "parts.shelf.find")["filters"] = []any{"name", "colour"} },
			"search parts.shelf.find looks by colour, which is no field of shelf"},
		{"known by what is no field", func(l map[string]any) { member(l, "resources", "shelf")["nameField"] = "colour" },
			"resource shelf is known by colour, which is no field of it"},
		{"an event of a record that is not there", func(l map[string]any) { member(l, "events", "parts.shelf.created")["resource"] = "rack" },
			"event parts.shelf.created is about rack, which is not in the list"},
		{"a status moved by what is not there", func(l map[string]any) {
			member(member(l, "resources", "shelf"), "states")["moves"] = []any{map[string]any{"from": "open", "to": "shut", "action": "parts.shelf.open"}}
		}, "resource shelf changes its status by parts.shelf.open, which is not in the list"},
		{"retired for what is not there", func(l map[string]any) {
			member(l, "actions", "parts.shelf.book")["retired"] = map[string]any{"since": "2026-12-30", "instead": "parts.shelf.take"}
		}, "action parts.shelf.book is retired for parts.shelf.take, which is not in the list"},
		{"not JSON", nil, ""},
	} {
		text := []byte("{")
		if c.edit != nil {
			var l map[string]any
			if err := json.Unmarshal(data, &l); err != nil {
				t.Fatal(err)
			}
			c.edit(l)
			if text, err = json.Marshal(l); err != nil {
				t.Fatal(err)
			}
		}
		if problems := Check(text); !slices.ContainsFunc(problems, func(p string) bool { return strings.Contains(p, c.want) }) {
			t.Errorf("%s: %q", c.what, problems)
		}
	}
}

func member(l map[string]any, keys ...string) map[string]any {
	for _, k := range keys {
		l = l[k].(map[string]any)
	}
	return l
}
