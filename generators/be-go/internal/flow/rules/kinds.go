package rules

import "tmfoda/internal/when"

// kind is a type of step. Whatever depends on the type is asked here.
type kind struct {
	about About
	// exits are the ways out, in the order they are drawn.
	exits func(s *Step) []Exit
	// check finds what the step lacks, beyond what is the same for all.
	check func(c *checker, s *Step)
	// reads are the expressions in a step.
	reads func(s *Step) []read
	// enter is what happens when a process arrives.
	enter func(m *Machine, v *Visit, s *Step)
	// due is what happens when the time of a visit has come; nil when a worker calls a component then.
	due func(m *Machine, v *Visit, s *Step)
	// arrived is what happens when a part inside of the step has come to its end.
	arrived func(m *Machine, v *Visit, s *Step)
	// result is the type of what the step leaves behind.
	result func(t Typing, s *Step, rest []when.Step) (Typed, bool)
	// skip is where a process goes when somebody passes over the step with an output.
	skip func(s *Step, output map[string]any) (exit, target string)
	// waits: somebody, a time or an event has to come first, so a loop through it does not spin.
	waits bool
	// alone: a process is nowhere else when it is here, so it leaves the branch it was in.
	alone bool
}

var kinds = map[string]*kind{}

func register(name string, k *kind) {
	k.about.Type = name
	kinds[name] = k
}

// Exit is a way out of a step.
type Exit struct {
	At     string // where in the step it is written: next, otherwise.next, branches.0.next, refused.not-enough, …
	Target string
	// Gives: the result of the step is there behind it.
	Gives bool
	// Inside: it leads into a branch or a row; Index says which.
	Inside bool
	Index  int
	// Needed: a flow cannot be published while it leads nowhere.
	Needed bool
}

// Exits are the ways out of a step, those that lead nowhere too.
func Exits(s *Step) []Exit {
	k := kinds[s.Type]
	if k == nil {
		return nil
	}
	return k.exits(s)
}

// read is an expression in a step.
type read struct {
	at    string // where in the step
	value any    // { from }, { text }, … as an input is written
	when  map[string]any
	path  string
	event string // the event that is judged with it
}

func inputs(at string, in map[string]any) []read {
	out := make([]read, 0, len(in))
	for _, key := range sortedKeys(in) {
		out = append(out, read{at: at + "." + key, value: in[key]})
	}
	return out
}

// next is where most steps go on.
func next(s *Step) []Exit { return []Exit{{At: "next", Target: s.Next, Gives: true, Needed: true}} }

func skipToNext(s *Step, _ map[string]any) (string, string) { return "next", s.Next }

// optional adds a way out that is only there when it is written.
func optional(exits []Exit, at, target string) []Exit {
	if target == "" {
		return exits
	}
	return append(exits, Exit{At: at, Target: target})
}
