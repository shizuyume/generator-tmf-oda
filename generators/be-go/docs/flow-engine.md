# Orchestrator: for whoever maintains it

What a flow means and what the API answers is the contract, `docs/solution-engine/kontrak/flow-api.md` and
`generators/shared/flow/flow.schema.json`. This page is about the code.

| Where | What |
|---|---|
| `internal/when` | paths, conditions and values. Also used by actions with effects and by simple actions of the BFF. JavaScript: `generators/shared/flow/rules.mjs` |
| `internal/flow/rules` | everything that decides: reading and checking a flow, the next step, taking back, retries, looking ahead, trying out. No database, clock or network |
| `internal/flow` | the generator's side: YAML, `tmfoda flow check`, the built-in component `orchestrator` |
| `templates/files/platform/flow` | the engine: tables, workers, events, people, versions, API |
| `templates/files/builtin/orchestrator` | the component: its migrations, and what it was generated with |

`internal/when` and `internal/flow/rules` are copied word for word into the services. After a change:

```bash
go test ./internal/when ./internal/flow -update   # writes the copies
go test ./internal/when ./internal/flow/...       # FLOW_FULL=1 looks at many more orders and flows
node generators/shared/tools/flow-check.mjs --random 60000     # JavaScript and Go have to agree
SOLUTION_TEST_DATABASE_URL=postgres://…_test bash scripts/flow-scenario.sh <dir> [names]
```

## How a process goes on

One transaction holds the row of the process (`Engine.change`): it reads everything, lets the rules decide, and
writes what changed. So a step and what follows from it are always stored together. Nothing is called inside a
transaction.

A step that is due is taken with a lease of 60 seconds. Its `turn` goes up, and only the last turn may write. A
call has three parts: the request is stored with its key, sent, and the answer is recorded. A process that dies in
between leaves the request behind, and whoever takes the step next sends the same text with the same key. That is
safe because the components answer a key once: a yes stays a yes, a no stays a no.

| Setting | Where |
|---|---|
| Lease, patience, pauses between tries | `rules/call.go` |
| Steps, visits, rows | `rules/machine.go` |
| Processes under way, depth of flows that begin each other | `platform/flow/begin.go` |
| Calls per second to a component | `platform/flow/call.go` |
| How long things are kept | `platform/flow/keep.go` |

## A new type of step

1. `internal/flow/rules/kind_<type>.go`: register it with its ways out, checks, expressions, what happens on
   arrival, and how it is described to the canvas (`About`). Nothing else asks for the type.
2. `flow.schema.json`: one definition. Copy it with `go test ./internal/flow -update`.
3. `check_test.go`, `run_test.go`, and the author of random flows in `random_test.go`.
4. A scenario in `scenarios/flow/`, when it calls or waits in a new way.

The canvas draws it from `GET /catalog` without any code.

## A new operator

One entry each in `internal/when/when.go` and `rules.mjs`, in the schema, and cases in `vectors.json`: one that
holds and one that does not. `flow-check.mjs` refuses an operator without them.
