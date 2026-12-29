import * as builtin from './builtin.mjs';
import * as domain from './domain.mjs';
import * as openapi from './openapi.mjs';
import * as spec from './spec.mjs';

/**
 * Where components come from, by their key in solution.yaml. `load` finds out what a component has:
 *
 *   kind, file         what the Go generator is told
 *   title              what it is called by itself; a label, or null
 *   basePath           with the slash in front
 *   resources          name → { type, may, tree, own, actions }
 *     type             its @type
 *     may              what somebody can be allowed: read, create, update, delete
 *     tree()           its attributes (shared/ir/normal.mjs), to look references up in
 *     own              attributes that refer to resources of the same component → the resource
 *     actions          names that can be allowed one by one
 *   login              people sign in there; roles: ids of roles it has examples of
 *   notYet             why nothing can be generated from it now
 *
 * It throws a Refusal for a component that cannot be used.
 */
export const SOURCES = { spec, domain, builtin, openapi };

export const sourceOf = (component) => Object.keys(SOURCES).find((key) => component[key] !== undefined);
