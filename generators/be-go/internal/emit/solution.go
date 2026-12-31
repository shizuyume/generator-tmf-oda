package emit

import (
	"cmp"
	"encoding/json"
	"fmt"
	"io/fs"
	"maps"
	"path"
	"slices"
	"strings"

	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/plan"
	"tmfoda/internal/profile"
	"tmfoda/internal/write"
)

// SolutionOptions configure the generation of a solution: one Go module and one program with all
// of its components. Which of them a process serves is said when it starts, so the code is the
// same for one service and for many.
type SolutionOptions struct {
	Dir      string // of the module
	Module   string
	Port     int
	Broker   string
	Solution ir.Solution // its References are those of all components
	Title    string      // what people call it
	Flows    []Flow
	Identity Identity
	// Bff are the combined views and simple actions as generators/shared/bff has checked them; empty = none.
	Bff       []byte
	Templates fs.FS
	DryRun    bool
	Force     bool
	Version   string
}

// Input is one component of a solution.
type Input struct {
	Place   Place
	Title   string // what people call it
	Profile profile.Profile
	// Unique: resource (camel case) → attributes no two live records may share.
	Unique map[string][]string
	// Doc is what the component is generated from; nil for a built-in one.
	Doc     *ir.Document
	Builtin string
	// Adopt is the folder of the service on its own whose data it goes on with, the first time (adopt.go); empty = none.
	Adopt string
}

// SolutionResult says what was written, or would be.
type SolutionResult struct {
	write.Result
	// Parked and Restored are files of people that moved out of the way, or back.
	Parked   []string
	Restored []string
	// Components are those of the solution, in its order; Gone are those that were taken out.
	Components []ComponentResult
	Gone       []string
	Warnings   []string
	// Capabilities are the lists of what the components can do, by id.
	Capabilities map[string]json.RawMessage
}

// ComponentResult is what became of one component.
type ComponentResult struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	BasePath string `json:"basePath"`
	Exchange string `json:"exchange"`
	Tables   int    `json:"tables"`
	New      bool   `json:"new"`
	// Adopted: its tables and migrations come from a service that was there before.
	Adopted bool `json:"adopted,omitempty"`
	// Migration is the migration that was written because the tables changed; Manual are the steps
	// in it that only a person can write.
	Migration string   `json:"migration,omitempty"`
	Manual    []string `json:"manual,omitempty"`
}

// Describe makes the list of what a component can do, api/<id>/capabilities.json; nil while there
// is nothing that makes it.
var Describe func(doc *ir.Document, c *gen.Component) ([]byte, error)

// BeforeWriting are checks of a whole solution that can stop it before anything is written. before
// is what the last run left (empty the first time), dir where it is, and after what this one gives.
var BeforeWriting []func(dir string, before, after *write.Manifest, capabilities map[string]json.RawMessage) error

// solution is one run.
type solution struct {
	o            SolutionOptions
	before       *write.Manifest
	after        *write.Manifest
	in           []Input
	comps        []write.Component // in the order of the solution
	built        map[string]*gen.Component
	adopted      map[string]*adopted
	files        []write.File
	capabilities map[string]json.RawMessage
	people       *Rights
	res          *SolutionResult
}

// RunSolution generates all components of a solution. Either all of it is written or, when a
// generated file was edited by hand, nothing (Result.Conflicts).
func RunSolution(o SolutionOptions, in []Input) (*SolutionResult, error) {
	before, err := write.ReadManifest(o.Dir)
	if err != nil {
		return nil, err
	}
	if before.Solution == "" && len(before.Components) > 0 {
		return nil, fmt.Errorf("%s holds a service on its own; a solution needs a folder of its own", o.Dir)
	}
	after, err := before.Clone()
	if err != nil {
		return nil, err
	}
	after.GeneratorVersion, after.Solution, after.Components = o.Version, o.Solution.Name, map[string]write.Component{}
	s := &solution{o: o, before: before, after: after, in: in, built: map[string]*gen.Component{}, adopted: map[string]*adopted{},
		capabilities: map[string]json.RawMessage{}, res: &SolutionResult{}}
	for _, step := range []func() error{s.build, s.buildBuiltins, s.leave, s.collisions, s.rights, s.shared, s.takeOver} {
		if err := step(); err != nil {
			return nil, err
		}
	}
	return s.res, s.write()
}

// known finds what the manifest says about a component: one that was taken out comes back with
// what is known of its tables, which are still in the database.
func (s *solution) known(id string) (write.Component, bool) {
	if c, ok := s.before.Components[id]; ok {
		return c, true
	}
	c, ok := s.before.Parked[id]
	delete(s.after.Parked, id)
	return c, ok
}

// own are the references of one component.
func (s *solution) own(id string) *ir.Solution {
	out := s.o.Solution
	out.References = nil
	for _, r := range s.o.Solution.References {
		if r.Component == id {
			out.References = append(out.References, r)
		}
	}
	return &out
}

// build turns the documents into components, with a migration where the tables changed.
func (s *solution) build() error {
	for _, in := range s.in {
		id := in.Place.Component
		if in.Doc == nil {
			continue
		}
		if err := in.Place.Name(in.Doc); err != nil {
			return err
		}
		in.Doc.Solution = s.own(id)
		comp, err := gen.Build(in.Doc)
		if err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
		if err := comp.ApplyUnique(in.Unique); err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
		if comp.Security != nil {
			comp.Parts = append(comp.Parts, partRights)
		}
		s.built[id] = comp
		prev, there, err := s.prior(in)
		if err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
		if there && (prev.Builtin != "" || prev.TMFNumber != comp.TMF) {
			return fmt.Errorf("%s was made from TMF%s%s and is made from TMF%s now: the tables that start with its id are those of the first; give the new component an id of its own",
				id, prev.TMFNumber, prev.Builtin, comp.TMF)
		}
		entry := write.Component{TMFNumber: comp.TMF, SpecTitle: comp.Title, SpecVersion: comp.SpecVersion, BasePath: comp.BasePath,
			Package: comp.Package, Exchange: comp.Exchange, Definition: in.Doc.IR.Meta.Dialect == ir.DialectDomain,
			Schema: Schema(comp), Unique: Uniques(comp), LookUps: LookUps(comp), Migrations: max(prev.Migrations, 1), Parts: comp.Parts,
			Title: in.Title, Profile: in.Profile.Name, Relations: Relations(comp)}
		for _, r := range comp.Resources {
			entry.Resources = append(entry.Resources, r.Name)
		}
		result := ComponentResult{ID: id, Title: in.Title, BasePath: comp.BasePath, Exchange: comp.Exchange, Tables: len(entry.Schema), New: !there, Adopted: s.adopted[id] != nil}
		for _, w := range comp.Warnings {
			s.res.Warnings = append(s.res.Warnings, id+": "+w)
		}
		if there {
			s.follow(prev, &entry, comp, &result)
		}
		if Describe != nil {
			list, err := Describe(in.Doc, comp)
			if err != nil {
				return fmt.Errorf("%s: %w", id, err)
			}
			if list != nil {
				s.capabilities[id] = list
			}
		}
		s.add(entry, result)
	}
	return nil
}

// follow writes a migration when the tables are no longer what they were. Tables of a resource
// that is gone stay, with their indexes, and come back with it.
func (s *solution) follow(prev write.Component, entry *write.Component, comp *gen.Component, result *ComponentResult) {
	had := maps.Clone(prev.Schema)
	maps.Copy(had, prev.Kept)
	up, down, notes := Before{Schema: had, Unique: prev.Unique, LookUps: prev.LookUps, Relations: prev.Relations, Kept: true}.Diff(comp)
	for _, n := range notes {
		s.res.Warnings = append(s.res.Warnings, comp.Package+": "+n)
	}
	for table, columns := range had {
		if _, ok := entry.Schema[table]; ok {
			continue
		}
		if entry.Kept == nil {
			entry.Kept = map[string]map[string]string{}
		}
		entry.Kept[table] = columns
		keepList(entry.Unique, prev.Unique, table)
		keepList(entry.LookUps, prev.LookUps, table)
		for at, to := range prev.Relations {
			if strings.HasPrefix(at, table+".") {
				entry.Relations[at] = to
			}
		}
	}
	if up == "" {
		return
	}
	entry.Migrations = prev.Migrations + 1
	base := fmt.Sprintf("migrations/%s/%04d_update", comp.Package, entry.Migrations)
	s.files = append(s.files, write.File{Path: base + ".up.sql", Content: []byte(up), Owner: write.User},
		write.File{Path: base + ".down.sql", Content: []byte(down), Owner: write.User})
	result.Migration = base + ".up.sql"
	for _, line := range strings.Split(up, "\n") {
		if step, ok := strings.CutPrefix(line, "-- MANUAL: "); ok {
			result.Manual = append(result.Manual, step)
		}
	}
}

func keepList(now, prev map[string][]string, table string) {
	if list := prev[table]; len(list) > 0 && now != nil {
		now[table] = list
	}
}

// add records a component that is ready.
func (s *solution) add(entry write.Component, result ComponentResult) {
	s.after.Components[entry.Package] = entry
	s.res.Components = append(s.res.Components, result)
}

// order puts what was recorded in the order of the solution.
func (s *solution) order() {
	at := map[string]int{}
	for i, in := range s.in {
		at[in.Place.Component] = i
	}
	slices.SortFunc(s.res.Components, func(a, b ComponentResult) int { return at[a.ID] - at[b.ID] })
	s.comps = nil
	for _, in := range s.in {
		if c, ok := s.after.Components[in.Place.Component]; ok {
			s.comps = append(s.comps, c)
		}
	}
}

// buildBuiltins renders the built-in components. They come last, because they are told what the
// others can do.
func (s *solution) buildBuiltins() error {
	for _, in := range s.in {
		if in.Doc != nil {
			continue
		}
		id := in.Place.Component
		b, err := lookupBuiltin(in.Builtin, id)
		if err != nil {
			return err
		}
		prev, there := s.known(id)
		if there && prev.Builtin != in.Builtin {
			return fmt.Errorf("%s was not the built-in component %s before: the tables that start with its id belong to something else", id, in.Builtin)
		}
		basePath, exchange := strings.Trim(in.Place.BasePath, "/"), in.Place.Exchange
		if basePath == "" {
			basePath = strings.Trim(b.BasePath, "/")
		}
		s.add(write.Component{Package: id, Title: in.Title, SpecTitle: in.Title, BasePath: basePath, Exchange: exchange, Builtin: in.Builtin,
			Definition: true, Resources: []string{}, Parts: b.Parts, Profile: in.Profile.Name, Schema: map[string]map[string]string{}},
			ComponentResult{ID: id, Title: in.Title, BasePath: basePath, Exchange: exchange, New: !there})
	}
	s.order()
	flows := numbered(s.after, s.o.Flows)
	for i, in := range s.in {
		if in.Doc != nil {
			continue
		}
		if err := s.renderBuiltin(in, &s.res.Components[i], flows); err != nil {
			return fmt.Errorf("%s: %w", in.Place.Component, err)
		}
	}
	s.order()
	return nil
}

func (s *solution) renderBuiltin(in Input, result *ComponentResult, flows []Flow) error {
	id := in.Place.Component
	b := builtins[in.Builtin]
	input := BuiltinInput{ID: id, Title: in.Title, Solution: s.o.Solution, Components: s.comps, Capabilities: map[string][]byte{}, Flows: flows}
	for other, list := range s.capabilities {
		input.Capabilities[other] = list
	}
	if b.Check != nil {
		if err := b.Check(input); err != nil {
			return err
		}
	}
	data := s.data(in.Profile)
	data.B = &BuiltinData{BuiltinInput: input, BasePath: result.BasePath, Tables: in.Place.Tables, Exchange: in.Place.Exchange}
	if b.Data != nil {
		var err error
		if data.B.Data, err = b.Data(input); err != nil {
			return err
		}
	}
	items, err := builtinItems(in.Builtin, id, s.o.Templates)
	if err != nil {
		return err
	}
	files, err := renderItems(s.o.Templates, s.o.Module, items, data, nil)
	if err != nil {
		return err
	}
	if b.Files != nil {
		more, err := b.Files(input)
		if err != nil {
			return err
		}
		for _, f := range more {
			f.Path = "internal/" + id + "/" + f.Path
			files = append(files, f)
		}
	}
	entry := s.after.Components[id]
	entry.Schema, entry.Migrations = tablesOf(files, id)
	s.after.Components[id] = entry
	result.Tables = len(entry.Schema)
	s.files = append(s.files, files...)
	return nil
}

// leave parks what is known of components that were taken out. Their tables and migrations stay.
func (s *solution) leave() error {
	for _, id := range keys(s.before.Components) {
		if _, ok := s.after.Components[id]; ok {
			continue
		}
		if s.after.Parked == nil {
			s.after.Parked = map[string]write.Component{}
		}
		s.after.Parked[id] = s.before.Components[id]
		s.res.Gone = append(s.res.Gone, id)
	}
	return nil
}

// collisions refuses two components that would share something they cannot share.
func (s *solution) collisions() error {
	table, address, signIn := map[string]string{}, map[string]string{}, ""
	for _, c := range s.comps {
		for t := range c.Schema {
			if other := table[t]; other != "" {
				return fmt.Errorf("table %q is generated by both %s and %s", t, other, c.Package)
			}
			table[t] = c.Package
		}
		if other := address[c.BasePath]; other != "" {
			return fmt.Errorf("%s and %s both answer at /%s; give one of them another basePath", other, c.Package, c.BasePath)
		}
		address[c.BasePath] = c.Package
		if c.Has(gen.PartAccess) {
			if signIn != "" {
				return fmt.Errorf("%s and %s both have access.login: an application has one place where people sign in", signIn, c.Package)
			}
			signIn = c.Package
		}
	}
	return nil
}

// data is what the templates get, but for what they are about.
func (s *solution) data(p profile.Profile) Data {
	sol := &Solution{Solution: s.o.Solution, Title: s.o.Title, SSO: s.o.Identity.SSO, Offers: map[string][]string{}, Lists: keys(s.capabilities)}
	if sol.Title == "" {
		sol.Title = s.o.Solution.Name
	}
	for id, list := range s.capabilities {
		sol.Offers[id] = offers(list)
	}
	for i, in := range s.in {
		if i < len(s.comps) {
			sol.Shapes = append(sol.Shapes, Shape{Path: "/" + s.comps[i].BasePath, TMF: in.Profile.Has("tmfErrorShape")})
		}
	}
	sol.Collections, sol.Rules = s.refs()
	sol.Doings, sol.People = s.doings(), s.people
	return Data{Module: s.o.Module, Service: s.o.Solution.Name, Port: s.o.Port, Broker: s.o.Broker,
		Caps: p.Capabilities, Components: s.comps, Solution: sol}
}

// doings are the actions of every component that has a behavior, in the order of the solution.
func (s *solution) doings() []DoingPlan {
	var out []DoingPlan
	for _, in := range s.in {
		comp := s.built[in.Place.Component]
		if comp == nil || comp.Behavior == nil {
			continue
		}
		for _, d := range comp.Behavior.Actions {
			if d.Spec == nil { // not in the list either
				continue
			}
			changes, makes := comp.Writes(d)
			p := DoingPlan{Component: comp.Package, Name: d.Full, Segment: comp.SegmentOf(d), Makes: makes, From: d.From, Untried: d.Untried}
			p.Table, p.Column, p.Status = comp.StatusOf(d)
			p.Failed, p.FailedAt = comp.FailedAs(d)
			for _, segment := range slices.Sorted(maps.Keys(changes)) {
				p.Writes = append(p.Writes, Writes{Segment: segment, Attrs: changes[segment]})
			}
			for _, e := range d.Effects {
				if e.Do == "subtract" && e.Min != "" {
					p.Takes = append(p.Takes, Take{Segment: cmp.Or(comp.SegmentNamed(e.Resource), p.Segment), Field: e.Field, Min: e.Min})
				}
			}
			out = append(out, p)
		}
	}
	return out
}

// refs are the addresses of the records of every component, and the references that are checked with their
// owners: by the names the components have in the program and the segments of their addresses.
func (s *solution) refs() ([]RefCollection, []RefRule) {
	var all []RefCollection
	for _, in := range s.in {
		if comp := s.built[in.Place.Component]; comp != nil {
			for _, r := range comp.Resources {
				all = append(all, RefCollection{Component: comp.Package, Segment: r.Segment, List: r.Ops.List})
			}
		}
	}
	at := func(component, resource string) (string, string, bool) {
		comp := s.built[component]
		if comp == nil {
			return "", "", false
		}
		for _, r := range comp.Resources {
			if r.Camel() == resource {
				return comp.Package, r.Segment, true
			}
		}
		return "", "", false
	}
	var rules []RefRule
	for _, ref := range s.o.Solution.References {
		comp, segment, ok := at(ref.Component, ref.Resource)
		if !ok {
			continue
		}
		rule := RefRule{Component: comp, Segment: segment, Path: ref.Path}
		for _, t := range ref.To {
			if owner, of, ok := at(t.Component, t.Resource); ok {
				rule.To = append(rule.To, RefTarget{Component: owner, Segment: of, Type: t.Type})
			}
		}
		if len(rule.To) > 0 {
			rules = append(rules, rule)
		}
	}
	return all, rules
}

// offers are the permissions of the actions and queries in a capability list, each of them once.
func offers(list []byte) []string {
	type offer struct{ Permission string }
	var said struct{ Actions, Queries map[string]offer }
	if json.Unmarshal(list, &said) != nil {
		return nil
	}
	var out []string
	for _, offered := range []map[string]offer{said.Actions, said.Queries} {
		for _, o := range offered {
			if o.Permission != "" {
				out = append(out, o.Permission)
			}
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}

// shared renders everything but the built-in components: they are done.
func (s *solution) shared() error {
	svc := plan.Service{Name: s.o.Solution.Name, Solution: true, Profile: profile.Profile{Name: "solution", Layout: profile.LayoutFeature}}
	all := map[string]bool{} // what any of the profiles can do
	for _, in := range s.in {
		for k, on := range in.Profile.Capabilities {
			all[k] = all[k] || on
		}
	}
	for _, c := range s.comps {
		svc.Components = append(svc.Components, c.Package)
		svc.Parts = append(svc.Parts, c.Parts...)
	}
	if s.o.Identity.SSO != nil {
		svc.Parts = append(svc.Parts, partOIDC)
	}
	bff := s.o.Bff
	if len(bff) == 0 {
		bff = []byte("{\"views\":[],\"actions\":[]}\n")
	}
	s.files = append(s.files, write.File{Path: "internal/app/bff.json", Content: bff})
	items, err := plan.ServiceItems(svc, s.o.Templates)
	if err != nil {
		return err
	}
	data := s.data(profile.Profile{Capabilities: all})
	files, err := renderItems(s.o.Templates, s.o.Module, plan.Sorted(items), data, nil)
	if err != nil {
		return err
	}
	s.files = append(s.files, files...)
	for _, in := range s.in {
		id := in.Place.Component
		comp := s.built[id]
		if comp == nil {
			continue
		}
		svc.Own, svc.Steps, svc.Records = comp.Parts, comp.Steps(), comp.InActions()
		items, err := plan.ComponentItems(svc, in.Doc)
		if err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
		data := s.data(in.Profile)
		data.C = comp
		files, err := renderItems(s.o.Templates, s.o.Module, plan.Sorted(items), data, in.Doc)
		if err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
		s.files = append(s.files, files...)
		for _, f := range in.Doc.CTK {
			s.files = append(s.files, write.File{Path: "ctk/" + id + "/" + f.Path, Content: []byte(f.Text)})
		}
		if list := s.capabilities[id]; list != nil {
			s.files = append(s.files, write.File{Path: "api/" + id + "/capabilities.json", Content: list})
		}
	}
	return nil
}

// write tries everything first, and only then writes it.
func (s *solution) write() error {
	s.res.Capabilities = s.capabilities
	for _, check := range BeforeWriting {
		if err := check(s.o.Dir, s.before, s.after, s.capabilities); err != nil {
			return err
		}
	}
	park, restore, err := moves(s.o.Dir, s.before, s.files)
	if err != nil {
		return err
	}
	var prune []string
	for _, c := range s.comps {
		prune = append(prune, plan.PruneOf(c.Package)...)
	}
	for _, id := range s.res.Gone {
		prune = append(prune, plan.PruneOf(id)...)
	}
	try, err := s.after.Clone()
	if err != nil {
		return err
	}
	w := write.Writer{Root: s.o.Dir, DryRun: true, Force: s.o.Force}
	if s.res.Result, err = w.Apply(try, s.files, prune); err != nil {
		return err
	}
	for _, mv := range park {
		s.res.Parked = append(s.res.Parked, mv.From)
	}
	for _, mv := range restore {
		s.res.Restored = append(s.res.Restored, mv.To)
		s.res.Written = slices.DeleteFunc(s.res.Written, func(p string) bool { return p == mv.To })
	}
	if s.o.DryRun || len(s.res.Conflicts) > 0 {
		return nil
	}
	if err := carryOut(s.o.Dir, restore); err != nil {
		return err
	}
	w.DryRun = false
	if _, err = w.Apply(s.after, s.files, prune); err != nil {
		return err
	}
	if err := carryOut(s.o.Dir, park); err != nil {
		return err
	}
	for _, p := range append(prune, parkedDir) {
		if path.Ext(p) == "" {
			removeEmpty(s.o.Dir, p)
		}
	}
	return w.SaveManifest(s.after)
}
