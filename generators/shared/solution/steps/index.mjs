import * as backend from './backend.mjs';
import * as deploy from './deploy.mjs';
import * as portal from './portal.mjs';

/**
 * What is generated from a solution, in an order that `after` allows. A step is a module with
 *
 *   name                     of the step; what it makes is in the folder of that name (a path with ../ is beside it)
 *   after                    names of the steps it needs something of
 *   dryRun(model, given)     → { written, unchanged, removed, conflicts, … }   writes nothing; problems: what is
 *                            wrong with a file of the application, [{ file, line, what, fix }], stops everything
 *   write(model, given)      writes what dryRun announced; → what to remember in solution.lock.json, as given.known
 *   start?(model, given)     before the processes of `run` start, e.g. to build something; given has out, work (.run/),
 *                            app (what the person called it), once (runs a command) and asked (whether to stop)
 *   processes?(model)        → [{ name, args, port, after, database, env }]    besides the services (processes.mjs)
 *
 * given has out (the folder of the solution), known (what write returned the last time), force, acceptBreaking (write
 * what the components can do even where it breaks what they could do before), capabilities (api/<id>/capabilities.json
 * by component, also in a dry run), results (what dryRun returned, by step), and steps (all of them, in order).
 */
export const STEPS = [backend, portal, deploy];
