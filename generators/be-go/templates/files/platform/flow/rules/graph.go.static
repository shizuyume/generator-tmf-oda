package rules

import (
	"maps"
	"slices"
	"strings"
)

// graph is a flow as steps and the ways between them: where each step is, whether it is reached, and
// what is surely done before it.
type graph struct {
	doc   *Document
	place map[string]string   // of the steps that are reached: "" or <step>#<branch>, joined with /
	done  map[string][]string // of each step: the steps that are surely done before it; absent = not known
	found []Problem
}

type inner struct{ key, join string }

func newGraph(d *Document) *graph {
	g := &graph{doc: d, place: map[string]string{}}
	if d.Step(d.First()) == nil {
		return g
	}
	g.walk(d.First(), "", nil, nil, "start.next", map[string]bool{})
	g.aside()
	return g
}

func (g *graph) bad(s *Step, field, code string, params map[string]any) {
	p := Problem{Field: field, Code: code, Level: LevelError, Params: params}
	if s != nil {
		p.Step = s.ID
	}
	g.found = append(g.found, p)
}

// walk follows every way out of a step. arrived notes the branches that came to where they meet.
func (g *graph) walk(id, place string, joins []inner, from *Step, field string, arrived map[string]bool) {
	s := g.doc.Step(id)
	if s == nil { // undo, attention, or not there: links says so
		return
	}
	if n := len(joins); n > 0 && joins[n-1].join == id {
		arrived[joins[n-1].key] = true
		return
	}
	if kinds[s.Type].alone && s.Type != "end" {
		place, joins = "", nil
	}
	if at, seen := g.place[id]; seen {
		if at != place {
			g.bad(from, field, "outside-branch", map[string]any{"next": id})
		}
		return
	}
	if slices.ContainsFunc(joins, func(j inner) bool { return j.join == id }) {
		g.bad(from, field, "outside-branch", map[string]any{"next": id})
		return
	}
	g.place[id] = place
	if s.Type == "end" && place != "" {
		g.bad(s, "type", "end-in-branch", nil)
		return
	}
	exits := Exits(s)
	for _, e := range exits {
		if !e.Inside { // first, so that a branch that leads out of the step is what is wrong, not the way behind it
			g.walk(e.Target, place, joins, s, e.At, arrived)
		}
	}
	for _, e := range exits {
		if !e.Inside {
			continue
		}
		key := inside(place, id, e.Index)
		g.walk(e.Target, key, append(slices.Clone(joins), inner{key: key, join: s.Join}), s, e.At, arrived)
		if !arrived[key] && e.Target != "" && s.Join != "" {
			g.bad(s, e.At, "no-join", map[string]any{"join": s.Join})
		}
	}
}

// aside follows the ways that no step writes down: rules that stop the flow, and what is done by default.
func (g *graph) aside() {
	for i := range g.doc.Stop {
		g.walk(g.doc.Stop[i].Next, "", nil, nil, "stop", map[string]bool{})
	}
	for _, target := range []string{g.doc.Defaults.Failed, g.doc.Defaults.Refused} {
		g.walk(target, "", nil, nil, "defaults", map[string]bool{})
	}
}

// around is the step that a step is inside of, or nil.
func (g *graph) around(id string) *Step {
	place := g.place[id]
	if place == "" {
		return nil
	}
	_, last := cutLast(place)
	step, _ := cutPlace(last)
	return g.doc.Step(step)
}

// problems of the way a flow is connected; only for one whose links are all there.
func (g *graph) problems() []Problem {
	for i := range g.doc.Steps {
		if s := &g.doc.Steps[i]; g.reached(s.ID) {
			g.fromBranch(s)
		} else {
			g.bad(s, "id", "unreachable", nil)
		}
	}
	g.ends()
	g.loops()
	g.sureOf()
	return g.found
}

func (g *graph) reached(id string) bool { _, ok := g.place[id]; return ok }

// fromBranch: the default way of a refusal leads out of a branch, unless it takes everything back.
func (g *graph) fromBranch(s *Step) {
	if s.Type != "action" || g.place[s.ID] == "" {
		return
	}
	for field, target := range map[string]string{"refused": g.doc.Defaults.Refused, "failed": g.doc.Defaults.Failed} {
		own := s.Failed != ""
		if field == "refused" {
			own = s.Refused["other"] != ""
		}
		if to := g.doc.Step(target); !own && to != nil && !kinds[to.Type].alone && g.place[target] != g.place[s.ID] {
			g.bad(s, field, "outside-branch", map[string]any{"next": target})
		}
	}
}

// targets are all steps that a step leads to, and whether it leads out of the flow.
func (g *graph) targets(s *Step) (to []string, leaves bool) {
	leaves = s.Type == "end"
	for _, e := range Exits(s) {
		if g.doc.Step(e.Target) == nil {
			leaves = leaves || e.Target != ""
		} else {
			to = append(to, e.Target)
		}
	}
	return to, leaves
}

// ends: from every step the process has to be able to end.
func (g *graph) ends() {
	can := map[string]bool{}
	for grew := true; grew; {
		grew = false
		for i := range g.doc.Steps {
			s := &g.doc.Steps[i]
			to, leaves := g.targets(s)
			if !can[s.ID] && (leaves || slices.ContainsFunc(to, func(id string) bool { return can[id] })) {
				can[s.ID], grew = true, true
			}
		}
	}
	for i := range g.doc.Steps {
		if s := &g.doc.Steps[i]; g.reached(s.ID) && !can[s.ID] {
			g.bad(s, "next", "no-end", nil)
		}
	}
}

// loops: a loop is fine as long as something in it waits; without that it would spin.
func (g *graph) loops() {
	const on, off = 1, 2
	colour := map[string]int{}
	var visit func(id string, path []string)
	visit = func(id string, path []string) {
		s := g.doc.Step(id)
		if s == nil || kinds[s.Type].waits || colour[id] == off {
			return
		}
		if colour[id] == on {
			g.bad(s, "next", "loop", map[string]any{"steps": slices.Clone(path[slices.Index(path, id):])})
			return
		}
		colour[id] = on
		to, _ := g.targets(s)
		for _, next := range to {
			visit(next, append(path, id))
		}
		colour[id] = off
	}
	for i := range g.doc.Steps {
		if id := g.doc.Steps[i].ID; g.reached(id) {
			visit(id, nil)
		}
	}
}

// edge is a way into a step, with what is surely done behind it.
type edge struct {
	from  string // "" = from outside: nothing is sure
	gives bool
}

// sureOf finds for each step what is surely done before it: on every way that leads there. Branches that
// meet have all been gone through, so what any of them surely did counts.
func (g *graph) sureOf() {
	into := map[string][]edge{g.doc.First(): {{}}}
	joined := map[string][]*Step{}
	for i := range g.doc.Steps {
		s := &g.doc.Steps[i]
		for _, e := range Exits(s) {
			if e.At == "join" {
				joined[e.Target] = append(joined[e.Target], s)
			} else {
				into[e.Target] = append(into[e.Target], edge{from: s.ID, gives: e.Gives})
			}
		}
	}
	for _, target := range append(stopTargets(g.doc), g.doc.Defaults.Failed, g.doc.Defaults.Refused) {
		into[target] = append(into[target], edge{})
	}
	g.done = map[string][]string{}
	for range len(g.doc.Steps) + 1 {
		moved := false
		for i := range g.doc.Steps {
			id := g.doc.Steps[i].ID
			now, known := g.before(id, into[id], joined[id])
			if old, was := g.done[id]; known && (!was || len(old) != len(now)) {
				g.done[id], moved = now, true
			}
		}
		if !moved {
			return
		}
	}
}

func stopTargets(d *Document) []string {
	out := make([]string, len(d.Stop))
	for i := range d.Stop {
		out[i] = d.Stop[i].Next
	}
	return out
}

func (g *graph) before(id string, into []edge, holders []*Step) ([]string, bool) {
	var ways [][]string
	branches := map[string][][]string{} // of each branch that meets here: its ways
	for _, e := range into {
		done, known := g.after(e)
		if !known {
			continue
		}
		if key := g.branchTo(e.from, holders); key != "" {
			branches[key] = append(branches[key], done)
		} else {
			ways = append(ways, done)
		}
	}
	for _, h := range holders {
		all, known := g.done[h.ID]
		if !known {
			continue
		}
		all = slices.Clone(all)
		if h.Type == "parallel" { // of each there may be no row at all
			for _, key := range slices.Sorted(maps.Keys(branches)) {
				if strings.HasPrefix(key, g.within(h)) {
					all = append(all, common(branches[key])...)
				}
			}
		}
		slices.Sort(all)
		ways = append(ways, slices.Compact(all))
	}
	return common(ways), len(ways) > 0
}

// after is what is surely done behind a way.
func (g *graph) after(e edge) ([]string, bool) {
	if e.from == "" {
		return nil, true
	}
	done, known := g.done[e.from]
	if !known {
		return nil, false
	}
	if e.gives && !slices.Contains(done, e.from) {
		done = append(slices.Clone(done), e.from)
		slices.Sort(done)
	}
	return done, true
}

// branchTo is the branch that a step is in, when it ends where one of the holders has its branches meet.
func (g *graph) branchTo(from string, holders []*Step) string {
	place := g.place[from]
	for _, h := range holders {
		if rest, ok := strings.CutPrefix(place, g.within(h)); ok {
			number, _, _ := strings.Cut(rest, "/")
			return g.within(h) + number
		}
	}
	return ""
}

// within is how the places inside of a step begin, up to the number of the branch.
func (g *graph) within(h *Step) string {
	return strings.TrimSuffix(inside(g.place[h.ID], h.ID, 0), "0")
}

// common is what is in all of the lists.
func common(lists [][]string) []string {
	if len(lists) == 0 {
		return nil
	}
	return slices.DeleteFunc(slices.Clone(lists[0]), func(x string) bool {
		return slices.ContainsFunc(lists[1:], func(l []string) bool { return !slices.Contains(l, x) })
	})
}

// sure says whether a step has surely been done when another one runs.
func (g *graph) sure(at *Step, step string) bool {
	done, known := g.done[at.ID]
	return !known || slices.Contains(done, step) || at.Since == step
}

// behind are the steps that can come after a step.
func (g *graph) behind(s *Step) []*Step {
	seen := map[string]bool{}
	var out []*Step
	var visit func(s *Step)
	visit = func(s *Step) {
		to, _ := g.targets(s)
		if holder := g.around(s.ID); holder != nil {
			to = append(to, holder.Join)
		}
		for _, id := range to {
			if next := g.doc.Step(id); next != nil && !seen[id] {
				seen[id] = true
				out = append(out, next)
				visit(next)
			}
		}
	}
	visit(s)
	return out
}

// canFailAfter says whether what a step did may have to be taken back later.
func (c *checker) canFailAfter(s *Step) bool {
	behind := c.graph.behind(s)
	stops := slices.ContainsFunc(c.Doc.Stop, func(x Stop) bool { return x.Next == "" || x.Next == ToUndo || c.takesBack(x.Next) })
	return slices.ContainsFunc(behind, func(x *Step) bool {
		if x.Type == "undo" || stops && x.Type != "end" && x.Type != "decision" {
			return true
		}
		for _, e := range Exits(x) {
			if e.Target == ToUndo {
				return true
			}
		}
		if x.Type == "flow" && x.Stopped == "" {
			return true
		}
		a := c.Cat.Action(x.Action)
		return a != nil && slices.ContainsFunc(a.Refusals, func(r Refusal) bool {
			to := either(x.Refused[r.Code], x.Refused["other"], c.Doc.Defaults.Refused, ToUndo)
			return to == ToUndo || c.takesBack(to)
		})
	})
}

func (c *checker) takesBack(id string) bool {
	s := c.Doc.Step(id)
	return s != nil && s.Type == "undo"
}

// changedAfter names what changes the record of a step again, so that taking the step back would be
// refused: another step that stays, or whatever stops the flow.
func (c *checker) changedAfter(s *Step, a *Action) string {
	back := c.Cat.Action(a.Undo.Action)
	if back == nil || back.Refusal("changed-since") == nil || !c.canFailAfter(s) {
		return ""
	}
	for _, x := range c.graph.behind(s) {
		b := c.Cat.Action(x.Action)
		if b == nil || b.Resource != a.Resource || b.Kind != "change" || x.ID == s.ID {
			continue
		}
		stays := b.Undo.Never != ""
		if x.Undo != nil {
			stays = x.Undo.None || x.Undo.By != nil
		}
		if stays && c.canFailAfter(x) {
			return x.Called()
		}
	}
	for _, x := range c.Doc.Stop {
		if (x.Next == "" || x.Next == ToUndo) && (x.Event == a.Resource+".changed" || x.Event == a.Resource+".stateChanged") {
			return either(x.Title, x.Event)
		}
	}
	return ""
}
