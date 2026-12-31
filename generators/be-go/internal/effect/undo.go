package effect

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"slices"

	"tmfoda/internal/capability"
	"tmfoda/internal/when"
)

// Back is what has to be written to take an action back.
type Back struct {
	Changed []Changed
	Gone    []Key // records the action had made
}

// TakeBack works out how to take back what an action has done, from its log: the last thing first.
// Values have to be what the action has left, or somebody has changed them since; a number may
// have been counted on, because only what was added is taken away again. get gives a record as it
// is now, nil when it is not there any more.
func TakeBack(log []Entry, resources map[string]*Resource, get func(Key) (Doc, error)) (*Back, error) {
	was, is := map[Key]Doc{}, map[Key]Doc{}
	out := &Back{}
	for _, e := range slices.Backward(log) {
		k := Key{e.Resource, e.ID}
		if was[k] == nil {
			doc, err := get(k)
			if err != nil {
				return nil, err
			}
			if doc == nil {
				return nil, refuse("", RefuseMissing, "%s %s", k.Resource, k.ID)
			}
			was[k], is[k] = doc, clone(doc)
		}
		if e.Made != "" {
			if looks(was[k], resources[k.Resource]) != e.Made {
				return nil, refuse("", RefuseChanged, "%s %s", k.Resource, k.ID)
			}
			out.Gone = append(out.Gone, k)
			continue
		}
		if err := e.back(is[k], resources[k.Resource]); err != nil {
			return nil, err
		}
	}
	for k, doc := range is {
		if !slices.Contains(out.Gone, k) && len(Differs(was[k], doc)) > 0 {
			out.Changed = append(out.Changed, Changed{Key: k, Was: was[k], Is: doc})
		}
	}
	slices.SortFunc(out.Changed, func(a, b Changed) int { return compareKeys(a.Key, b.Key) })
	return out, nil
}

func compareKeys(a, b Key) int {
	if a.Resource != b.Resource {
		if a.Resource < b.Resource {
			return -1
		}
		return 1
	}
	if a.ID < b.ID {
		return -1
	}
	if a.ID > b.ID {
		return 1
	}
	return 0
}

// Of are the records a log is about, each once.
func Of(log []Entry) []Key {
	var out []Key
	for _, e := range log {
		if k := (Key{e.Resource, e.ID}); !slices.Contains(out, k) {
			out = append(out, k)
		}
	}
	slices.SortFunc(out, compareKeys)
	return out
}

// back takes one entry out of a record.
func (e Entry) back(doc Doc, res *Resource) error {
	is := when.Read(doc, e.At)
	switch {
	case e.By != "":
		by, ok := when.NumberOf(json.Number(e.By))
		if !ok {
			return fmt.Errorf("effect: %q is no number", e.By)
		}
		to, err := counted(is, negative(by), e.Min, e.Max, "")
		if err != nil {
			return err
		}
		return capability.Put(doc, e.At, json.Number(to.String()))
	case e.Row != nil:
		rows, _ := is.([]any)
		i := slices.IndexFunc(rows, func(row any) bool { return alike(row, e.Row) })
		if i < 0 {
			return refuse("", RefuseChanged, "%s of %s %s", e.At, e.Resource, e.ID)
		}
		return capability.Put(doc, e.At, slices.Delete(slices.Clone(rows), i, i+1))
	}
	same := alike
	if res != nil && slices.Contains(res.Links, e.At) {
		same = sameRecord
	}
	if !same(is, e.Is) {
		return refuse("", RefuseChanged, "%s of %s %s", e.At, e.Resource, e.ID)
	}
	return capability.Put(doc, e.At, clone(e.Was))
}

// sum is a short text for a long one.
func sum(v any) string {
	text, err := capability.Text(v)
	if err != nil {
		return "?"
	}
	h := sha256.Sum256([]byte(text))
	return hex.EncodeToString(h[:16])
}
