// Package rights works out what people can be allowed to do with the components of an application:
// the rows that the matrix of roles gets for every component but the one that keeps the people, what
// identity.grants in solution.yaml gives of them at first, and what makes little sense without
// something else. All of it follows from what the components ask a right for and from the lists of
// what they can do, so nobody writes it down.
package rights

import (
	"bytes"
	"cmp"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
)

// Component is what people use a part of the application for.
type Component struct {
	ID, Title   string
	Collections []Collection
	Actions     []Action
}

// Collection is one kind of record.
type Collection struct {
	Name     string // the middle part of a permission, the segment of its address
	Resource string // as solution.yaml and the flows call it
	Title    string
	Actions  []string // everything its routes ask a right for: list, read, create, … and the names of actions
	Labels   map[string]string
}

// Action is something that can be done beyond keeping records.
type Action struct {
	Name       string // in full: order.productOrder.cancel
	Resource   string // whose button it is
	Title      string
	Permission string
	Hidden     bool       // it only takes another one back
	Asks       [][]string // the kinds of records it has to be told, each as those it can be: party.individual
}

// Feature is a row of the matrix.
type Feature struct {
	ID        string // <component>-<resource>
	Component string
	Resource  string
	Name      string
	Group     string // the component, as people call it
	Columns   []Column
	Buttons   []Button
	Needs     []Need
}

// Column is what a column of the row gives: actions of the collection of the row.
type Column struct {
	Name, Collection string
	Actions          []string
}

// Button is one action that is allowed by itself.
type Button struct {
	Collection, Action string // of its permission
	Label              string
}

// button is the name the matrix keeps it by: "order:cancelProductOrder.create".
func (f Feature) button(b Button) string { return f.Component + ":" + b.Collection + "." + b.Action }

// Need says that a right makes little sense for somebody who cannot look at something else.
type Need struct {
	For string   // a column, or the name of a button
	Any []string // features: one of them has to be readable
}

// Grant is what a role may do at first in other components: <component> or <component>.<resource>, and
// actions one by one (identity.grants in solution.yaml).
type Grant struct {
	Read   []string `json:"read"`
	Create []string `json:"create"`
	Update []string `json:"update"`
	Delete []string `json:"delete"`
	All    []string `json:"all"`
	Do     []string `json:"do"`
}

// Gift is what a role gets of a feature, once: when the feature is new.
type Gift struct {
	Role, Feature    string
	Columns, Buttons []string
}

// Reference says that records of one kind name records of others.
type Reference struct {
	From string   // order.productOrder
	To   []string // party.individual, party.organization
}

// columns are those every matrix can have, with the actions each of them stands for.
var columns = []Column{
	{Name: "create", Actions: []string{"create"}}, {Name: "read", Actions: []string{"list", "read"}},
	{Name: "update", Actions: []string{"update"}}, {Name: "delete", Actions: []string{"delete"}},
}

func columnOf(action string) string {
	for _, c := range columns {
		if slices.Contains(c.Actions, action) {
			return c.Name
		}
	}
	return ""
}

// Describe adds what the list of a component says (capabilities/v1): what people call its records, and its
// actions in the order they were written in.
func (c *Component) Describe(list []byte) error {
	type field struct {
		To, Of   json.RawMessage
		Required bool
	}
	var said struct {
		Resources map[string]struct{ Title string } `json:"resources"`
		Actions   json.RawMessage                   `json:"actions"`
	}
	if err := json.Unmarshal(list, &said); err != nil {
		return fmt.Errorf("%s: %w", c.ID, err)
	}
	for i := range c.Collections {
		if t := said.Resources[c.Collections[i].Resource].Title; t != "" {
			c.Collections[i].Title = t
		}
	}
	names, actions, err := inOrder(said.Actions)
	if err != nil {
		return fmt.Errorf("%s: %w", c.ID, err)
	}
	for _, name := range names {
		var a struct {
			Title, Resource, Permission string
			Hidden                      bool
			Input                       json.RawMessage
		}
		if err := json.Unmarshal(actions[name], &a); err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		out := Action{Name: name, Resource: a.Resource, Title: a.Title, Permission: a.Permission, Hidden: a.Hidden}
		var asked func(raw json.RawMessage) error
		asked = func(raw json.RawMessage) error {
			names, fields, err := inOrder(raw)
			if err != nil {
				return err
			}
			for _, n := range names {
				var f field
				if err := json.Unmarshal(fields[n], &f); err != nil {
					return err
				}
				if !f.Required {
					continue
				}
				if to := texts(f.To); len(to) > 0 {
					out.Asks = append(out.Asks, to)
				}
				if err := asked(f.Of); err != nil {
					return err
				}
			}
			return nil
		}
		if err := asked(a.Input); err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		c.Actions = append(c.Actions, out)
	}
	return nil
}

// texts reads none, one or several names.
func texts(raw json.RawMessage) []string {
	var one string
	if json.Unmarshal(raw, &one) == nil && one != "" {
		return []string{one}
	}
	var many []string
	_ = json.Unmarshal(raw, &many)
	return many
}

// inOrder reads an object and the names in it as they were written.
func inOrder(raw json.RawMessage) (names []string, values map[string]json.RawMessage, err error) {
	if len(raw) == 0 {
		return nil, nil, nil
	}
	if err := json.Unmarshal(raw, &values); err != nil {
		return nil, nil, err
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	if _, err := dec.Token(); err != nil {
		return nil, nil, err
	}
	for dec.More() {
		name, err := dec.Token()
		if err != nil {
			return nil, nil, err
		}
		var value json.RawMessage
		if err := dec.Decode(&value); err != nil {
			return nil, nil, err
		}
		if text, ok := name.(string); ok {
			names = append(names, text)
		}
	}
	return names, values, nil
}

// Features are the rows of the matrix for the component, one for each of its collections. A right is in one
// place only, so that whoever takes it away there has taken it away: an action has a button, also when what it
// asks for is to create a record of another collection, and that collection has no column for it then. offered
// are the columns the matrix has; missing are the rights nobody can be given because it lacks one.
func (c Component) Features(offered []string) (out []Feature, missing []string) {
	at := map[string]int{}
	for i, x := range c.Collections {
		out = append(out, Feature{ID: c.ID + "-" + x.Resource, Component: c.ID, Resource: x.Resource, Name: cmp.Or(x.Title, x.Resource), Group: cmp.Or(c.Title, c.ID)})
		at[x.Resource] = i
	}
	placed := map[string][2]int{} // by permission: the row and its button
	for _, hidden := range []bool{false, true} {
		for _, a := range c.Actions {
			i, there := at[a.Resource]
			_, rest, _ := strings.Cut(a.Permission, ":")
			collection, action, ok := strings.Cut(rest, ":")
			if !there || !ok || a.Hidden != hidden || columnOf(action) != "" && collection == c.Collections[i].Name {
				continue // the last one is what a column of its own row is for
			}
			if spot, there := placed[a.Permission]; there {
				if b := &out[spot[0]].Buttons[spot[1]]; !hidden && b.Label != a.Title {
					b.Label += " / " + a.Title // one right for both
				}
				continue
			}
			placed[a.Permission] = [2]int{i, len(out[i].Buttons)}
			out[i].Buttons = append(out[i].Buttons, Button{Collection: collection, Action: action, Label: a.Title})
		}
	}
	for i, x := range c.Collections {
		hasButton := func(action string) bool { _, there := placed[c.ID+":"+x.Name+":"+action]; return there }
		for _, column := range columns {
			actions := slices.DeleteFunc(slices.Clone(column.Actions), func(a string) bool { return !slices.Contains(x.Actions, a) || hasButton(a) })
			if len(actions) == 0 {
				continue
			}
			if !slices.Contains(offered, column.Name) {
				for _, a := range actions {
					missing = append(missing, c.ID+":"+x.Name+":"+a)
				}
				continue
			}
			out[i].Columns = append(out[i].Columns, Column{Name: column.Name, Collection: x.Name, Actions: actions})
		}
		for _, a := range x.Actions { // what no list tells
			if columnOf(a) == "" && !hasButton(a) {
				out[i].Buttons = append(out[i].Buttons, Button{Collection: x.Name, Action: a, Label: cmp.Or(x.Labels[a], a)})
			}
		}
	}
	return out, missing
}

// Gives are the permissions of a row, by its columns and buttons.
func (f Feature) Gives() map[string][]string {
	out := map[string][]string{}
	for _, c := range f.Columns {
		for _, a := range c.Actions {
			out[c.Name] = append(out[c.Name], f.Component+":"+c.Collection+":"+a)
		}
	}
	for _, b := range f.Buttons {
		out[f.button(b)] = []string{f.Component + ":" + b.Collection + ":" + b.Action}
	}
	return out
}

// place finds the column or the button that gives a permission.
func place(features []Feature, permission string) (feature, column, button string) {
	for _, f := range features {
		for name, gives := range f.Gives() {
			if !slices.Contains(gives, permission) {
				continue
			}
			if slices.ContainsFunc(f.Columns, func(c Column) bool { return c.Name == name }) {
				return f.ID, name, ""
			}
			return f.ID, "", name
		}
	}
	return "", "", ""
}

// Needs says of every feature what it makes little sense without: to create a record without being able to look
// for those it names, or to press a button without those it asks for. readable finds the features by which the
// records of a kind can be seen.
func Needs(components []Component, features []Feature, references []Reference, readable func(resource string) []string) {
	add := func(f *Feature, what string, to []string) {
		var any []string
		for _, t := range to {
			any = append(any, readable(t)...)
		}
		slices.Sort(any)
		any = slices.Compact(any)
		if len(any) == 0 || slices.Contains(any, f.ID) { // whoever may do something with it sees it
			return
		}
		if !slices.ContainsFunc(f.Needs, func(n Need) bool { return n.For == what && slices.Equal(n.Any, any) }) {
			f.Needs = append(f.Needs, Need{For: what, Any: any})
		}
	}
	for i := range features {
		f := &features[i]
		if !slices.ContainsFunc(f.Columns, func(c Column) bool { return c.Name == "create" }) {
			continue
		}
		for _, r := range references {
			if r.From == f.Component+"."+f.Resource {
				add(f, "create", r.To)
			}
		}
	}
	for _, c := range components {
		for _, a := range c.Actions {
			feature, column, button := place(features, a.Permission)
			i := slices.IndexFunc(features, func(f Feature) bool { return f.ID == feature })
			if i < 0 || a.Hidden {
				continue
			}
			for _, to := range a.Asks {
				add(&features[i], cmp.Or(column, button), to)
			}
		}
	}
}

// Gifts are what identity.grants gives, by role and in the order of the features. all stands for the four
// columns, as it does in a domain definition; an action is always named by itself. people is the component that
// keeps the people, whose own rights are in its examples.
func Gifts(components []Component, features []Feature, grants map[string]Grant, people string) ([]Gift, error) {
	var out []Gift
	for _, role := range slices.Sorted(maps.Keys(grants)) {
		grant := grants[role]
		given := map[string]*Gift{}
		of := func(feature string) *Gift {
			if given[feature] == nil {
				given[feature] = &Gift{Role: role, Feature: feature}
			}
			return given[feature]
		}
		bad := func(what, text, format string, a ...any) error {
			return fmt.Errorf("identity.grants.%s.%s: %s: %s", role, what, text, fmt.Sprintf(format, a...))
		}
		for _, x := range []struct {
			what    string
			columns []string
			pages   []string
		}{{"create", []string{"create"}, grant.Create}, {"read", []string{"read"}, grant.Read}, {"update", []string{"update"}, grant.Update}, {"delete", []string{"delete"}, grant.Delete},
			{"all", []string{"create", "read", "update", "delete"}, grant.All}} {
			for _, text := range x.pages {
				component, resource, _ := strings.Cut(text, ".")
				if component == people {
					return nil, bad(x.what, text, "the rights over the people themselves are in the examples of %s", people)
				}
				known, found := false, false
				for _, f := range features {
					if f.Component != component || resource != "" && f.Resource != resource {
						continue
					}
					known = true
					for _, c := range f.Columns {
						if !slices.Contains(x.columns, c.Name) {
							continue
						}
						found = true
						if g := of(f.ID); !slices.Contains(g.Columns, c.Name) {
							g.Columns = append(g.Columns, c.Name)
						}
					}
				}
				if !known {
					return nil, bad(x.what, text, "there is nothing like that")
				}
				if !found {
					return nil, bad(x.what, text, "it has no such right")
				}
			}
		}
		for _, text := range grant.Do {
			var permission string
			for _, c := range components {
				for _, a := range c.Actions {
					if a.Name == text {
						permission = a.Permission
					}
				}
			}
			if component, _, _ := strings.Cut(text, "."); component == people {
				return nil, bad("do", text, "the rights over the people themselves are in the examples of %s", people)
			}
			feature, column, button := place(features, permission)
			if feature == "" {
				return nil, bad("do", text, "there is no such action")
			}
			g := of(feature)
			if column != "" && !slices.Contains(g.Columns, column) {
				g.Columns = append(g.Columns, column)
			}
			if button != "" && !slices.Contains(g.Buttons, button) {
				g.Buttons = append(g.Buttons, button)
			}
		}
		for _, f := range features {
			if g := given[f.ID]; g != nil && len(g.Columns)+len(g.Buttons) > 0 {
				slices.Sort(g.Columns)
				out = append(out, *g)
			}
		}
	}
	return out, nil
}
