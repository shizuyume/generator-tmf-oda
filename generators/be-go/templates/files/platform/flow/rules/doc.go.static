// Package rules decides what a process of a flow (flow/v1) does next: it reads and checks flows,
// follows their steps, takes back what was done, and foresees what an answer leads to.
//
// It has no database, no clock and no network. What it needs is given to it, and what it decides is in
// the Run it changes; the engine (platform/flow) stores that and does the calls. So every rule can be
// tested in memory, and trying a flow out runs the same code as the real thing.
//
// A type of step is one file, kind_<type>.go, registered in kinds. Nothing else asks for the type.
package rules
