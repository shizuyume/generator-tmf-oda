import type { Access, Action } from '../service/access';
import { COMPONENTS, RIGHTS } from './components';

// The one service people sign in to says what they may do everywhere: `components`, by component and collection
// (docs/solution-engine/kontrak/access.example.json). The pages ask by the path of a collection, which is one of a
// kind, whereas two components can both have a `category`.

type Everywhere = Access & { components?: Record<string, Record<string, Action[]>> };

/** `permissions` by path instead of by the name of a collection. */
export function acrossComponents(access: Access): Access {
  const { components, permissions = {}, ...who } = access as Everywhere;
  if (!components) return access;
  const byPath = Object.entries(components).flatMap(([id, collections]) => (COMPONENTS[id] ? Object.entries(collections).map(([name, actions]): [string, Action[]] => [
    `${COMPONENTS[id].basePath}/${name}`,
    // whoever may read the processes may list them: the engine knows one right for both
    actions.includes('read') && !actions.includes('list') && COMPONENTS[id].engine ? ['list', ...actions] : actions,
  ]) : []));
  const all = Object.fromEntries(byPath);
  const own = structuredClone(all);
  // a button is there when its request would be accepted, whatever the right for that is called
  for (const { path, action, needs, right } of RIGHTS) if (all[path]) own[path] = [...own[path].filter((a) => a !== action), ...(all[needs]?.includes(right) ? [action] : [])];
  return { ...who, permissions: { ...own, ...(byPath.length ? {} : permissions) } };
}
