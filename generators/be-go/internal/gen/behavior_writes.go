package gen

import (
	"slices"
	"strings"

	"tmfoda/internal/effect"
	"tmfoda/internal/ir"
)

// Writes are what an action may change, by the segment of the address of each resource: the attributes (of the
// top level) of records that are there, and the resources it may add records to. The test of every action
// (02-daftar-kemampuan.md, T10) holds the action to it.
func (c *Component) Writes(d *Doing) (changes map[string][]string, makes []string) {
	if d.Step != nil {
		return c.stepWrites(d)
	}
	changes = map[string][]string{}
	add := func(r *Resource, at string) {
		if r == nil || at == "" {
			return
		}
		if i := strings.IndexAny(at, ".["); i >= 0 {
			at = at[:i]
		}
		if !slices.Contains(changes[r.Segment], at) {
			changes[r.Segment] = append(changes[r.Segment], at)
		}
	}
	made := func(r *Resource) {
		if r != nil && !slices.Contains(makes, r.Segment) {
			makes = append(makes, r.Segment)
		}
	}
	moved := func(r *Resource) {
		if k := c.kindOf(r); k != nil {
			add(r, k.Status)
		}
	}
	own := c.resourceNamed(d.Resource)
	if d.Creates {
		made(own)
	} else {
		if d.To != "" {
			moved(own)
		}
		for _, q := range d.Ask {
			add(own, q.At)
		}
		for _, p := range d.Set {
			add(own, p.At)
		}
	}
	for _, e := range d.Effects {
		target := own
		if e.Resource != "" {
			target = c.resourceNamed(e.Resource)
		}
		if len(e.Fill) > 0 && !d.Creates { // what is filled in is of the record itself, or of its rows; a new one is made anyway
			if e.Each != "" {
				add(own, e.Each)
			} else {
				for _, p := range e.Fill {
					add(own, p.At)
				}
			}
		}
		switch e.Do {
		case "create":
			made(target)
			continue
		case "append": // what it sets is of the row it adds
			add(target, e.List)
			continue
		case "change":
			moved(target)
		}
		for _, p := range e.Set {
			add(target, p.At)
		}
		add(target, e.Field)
	}
	for segment := range changes { // when a record was changed last says nothing of what changed
		if k := c.kindOf(c.resourceAt(segment)); k != nil {
			add(c.resourceAt(segment), k.Touched)
		}
		slices.Sort(changes[segment])
	}
	for _, r := range c.Resources { // what a domain writes down about it
		if _, is := changes[r.Segment]; !is && !slices.Contains(makes, r.Segment) {
			continue
		}
		if r.History != nil {
			made(r.History.Res)
		}
		if r.Audited && c.Audit != nil {
			made(c.Audit.Res)
		}
	}
	slices.Sort(makes)
	return changes, makes
}

// tried makes sure the test of every action can carry each out (02-daftar-kemampuan.md, T10): one that asks for
// more than its record has to come with an example, unless it takes another back, which the test does with it.
func (w *behaving) tried(out *Behavior) {
	undoes := map[*Doing]bool{}
	for _, d := range out.Actions {
		if d.Inverse != nil {
			undoes[d.Inverse] = true
		}
	}
	for _, d := range out.Actions {
		if d.Spec == nil || d.Spec.Example != nil || undoes[d] {
			continue
		}
		if slices.ContainsFunc(d.Spec.Ask, func(q ir.BehaviorAsk) bool { return !q.Optional }) || d.Spec.Reason != nil && !d.Spec.Reason.Optional {
			w.wrong(d.Res.Name+"."+d.Name, "give it an example (example: { input: … }): it asks for what the test of every action cannot make up")
		}
	}
}

// StatusOf is where the status of the record an action is done to is kept: its table and column, and the
// attribute; empty when the action makes its record, or the record has none.
func (c *Component) StatusOf(d *Doing) (table, column, wire string) {
	if d.Step != nil {
		return c.stepStatus(d)
	}
	own := c.resourceNamed(d.Resource)
	k := c.kindOf(own)
	if d.Creates || k == nil || k.Status == "" || strings.ContainsAny(k.Status, ".[") {
		return "", "", ""
	}
	f := own.Root.WireField(k.Status)
	if f == nil || f.Column == "" {
		return "", "", ""
	}
	return own.Root.Table, f.Column, k.Status
}

// FailedAs is how a record an action makes is kept when the action is refused, for a client that expects a
// record (failed): its status, and the attribute that has it. Empty when the action has no such record.
func (c *Component) FailedAs(d *Doing) (to, at string) {
	if !d.Creates || d.Failed == nil {
		return "", ""
	}
	if k := c.kindOf(c.resourceNamed(d.Resource)); k != nil && k.Status != "" && !strings.ContainsAny(k.Status, ".[") {
		return d.Failed.To, k.Status
	}
	return "", ""
}

// SegmentOf is the resource of the record an action is done to, or that it makes.
func (c *Component) SegmentOf(d *Doing) string {
	if r := c.resourceNamed(d.Resource); r != nil {
		return r.Segment
	}
	return ""
}

// SegmentNamed is the segment of the address of a resource; "" when the component has none of that name.
func (c *Component) SegmentNamed(name string) string {
	if r := c.resourceNamed(name); r != nil {
		return r.Segment
	}
	return ""
}

func (c *Component) resourceNamed(name string) *Resource {
	for _, r := range c.Resources {
		if r.Name == name {
			return r
		}
	}
	return nil
}

func (c *Component) resourceAt(segment string) *Resource {
	for _, r := range c.Resources {
		if r.Segment == segment {
			return r
		}
	}
	return nil
}

// kindOf is how the engine knows the records of a resource.
func (c *Component) kindOf(r *Resource) *effect.Resource {
	if r == nil || c.Behavior == nil {
		return nil
	}
	for _, k := range c.Behavior.Resources {
		if k.Name == r.Name {
			return k
		}
	}
	return nil
}
