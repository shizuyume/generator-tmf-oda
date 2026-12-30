package effect

import "slices"

// What a step of a domain definition needs of the engine (docs/app-contract.md, 5). The code of its resource carries
// the step out, because only that knows its managed attributes, its history and its audit log; what the step has
// changed is kept here in the form of the engine, and taken back the same way.

// Changes are what a step has changed of its record: the attributes (of the top level) of its representation that
// are not the same afterwards, as entries of the log. quiet are those that change in any case, and need no taking
// back.
func Changes(resource, id string, was, is Doc, quiet ...string) []Entry {
	var out []Entry
	for _, at := range Differs(was, is) {
		if !slices.Contains(quiet, at) {
			out = append(out, Entry{Resource: resource, ID: id, At: at, Was: clone(was[at]), Is: clone(is[at])})
		}
	}
	return out
}

// Restore is what takes a log of Changes back from a record as it is now: each attribute with what it was. One that is
// no longer what the step left has been changed by somebody since, and is refused (changed-since). A reference stays
// the same while it is to the same record, whatever that record is called by now.
func Restore(log []Entry, now Doc) (Doc, error) {
	out := Doc{}
	for _, e := range slices.Backward(log) {
		if !sameRecord(now[e.At], e.Is) {
			return nil, refuse("", RefuseChanged, "%s of %s %s", e.At, e.Resource, e.ID)
		}
		out[e.At] = clone(e.Was)
	}
	return out, nil
}

// sameRecord compares two values as JSON, and two references by the id of what they are to.
func sameRecord(a, b any) bool {
	x, isRef := referred(a)
	y, alsoRef := referred(b)
	if isRef && alsoRef {
		return x == y
	}
	return alike(a, b)
}

// referred is the id of the record a value refers to: an object with an id, and an address or a type to go with it.
func referred(v any) (string, bool) {
	m, ok := v.(map[string]any)
	if !ok {
		return "", false
	}
	id, ok := m["id"].(string)
	_, href := m["href"]
	_, typed := m["@referredType"]
	return id, ok && (href || typed)
}
