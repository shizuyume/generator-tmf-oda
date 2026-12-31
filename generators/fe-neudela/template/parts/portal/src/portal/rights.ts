import type { Access, Action } from '../service/access';
import { COMPONENTS, FLOW, PEOPLE, RESOURCES, RIGHTS } from './components';

// The one service people sign in to says what they may do everywhere: `components`, by component and collection
// (docs/solution-engine/kontrak/access.example.json). The pages ask by the path of a collection, which is one of a
// kind, whereas two components can both have a `category`.

type Everywhere = Access & { components?: Record<string, Record<string, Action[]>> };

/** A service that only knows the rights over its own records says nothing about the others, and they refuse everything: none, then. */
const ofOneAlone = (permissions: Record<string, Action[]>): Everywhere['components'] => {
  const out: Record<string, Record<string, Action[]>> = { ...(FLOW ? { [FLOW]: { flow: [], run: [] } } : {}) };
  for (const key of Object.keys(RESOURCES)) {
    const [component, collection] = key.split('.');
    (out[component] ??= {})[collection] = [];
  }
  return { ...out, [PEOPLE!]: permissions };
};

/** What whoever is signed in may do, for what asks without being a component; undefined = nobody said. */
let now: Record<string, Action[]> | undefined;
/** Whether these records may be looked for at all: what may not is not asked for. */
export const mayList = (path: string): boolean => !now || !!now[path]?.includes('list');

/** `permissions` by path instead of by the name of a collection. */
export function acrossComponents(access: Access): Access {
  const { components = PEOPLE && access.permissions ? ofOneAlone(access.permissions) : undefined, permissions = {}, ...who } = access as Everywhere;
  if (!components) { now = undefined; return access; }
  const byPath = Object.entries(components).flatMap(([id, collections]) => (COMPONENTS[id] ? Object.entries(collections).map(([name, actions]): [string, Action[]] => [
    `${COMPONENTS[id].basePath}/${name}`,
    // whoever may read the processes may list them: the engine knows one right for both
    actions.includes('read') && !actions.includes('list') && COMPONENTS[id].engine ? ['list', ...actions] : actions,
  ]) : []));
  const all = Object.fromEntries(byPath);
  const own = structuredClone(all);
  // a button is there when its request would be accepted, whatever the right for that is called
  for (const { path, action, needs, right } of RIGHTS) if (all[path]) own[path] = [...own[path].filter((a) => a !== action), ...(all[needs]?.includes(right) ? [action] : [])];
  // whoever holds a role can be asked to decide something, and sees that without any right: they are not left at the door
  if (FLOW && who.roles?.length) own[`${COMPONENTS[FLOW].basePath}/task`] = ['list', 'read'];
  now = byPath.length ? own : undefined;
  return { ...who, permissions: { ...own, ...(byPath.length ? {} : permissions) } };
}
