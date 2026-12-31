// doors.mjs — mock/does.ts: the simple actions of the front door (bff/v1) that a page of this portal makes its records
// by, for `npm run dev:mock` (template/parts/portal/mock/doors.ts).
import { tsLiteral } from '../tsLiteral.mjs';
import { attributesOf, classOf, shapeOf } from './component.mjs';

/** The actions the portal offers, with the request each of them sends in the end. */
export function doorsOf(spec, { actions = [] } = {}, capabilities = {}) {
  const used = new Set(Object.values(spec.app.components).flatMap((c) => Object.values(c.records ?? {}).map((r) => r.create).filter((r) => r?.door).map((r) => r.path)));
  return actions.filter((a) => used.has(`/bff/do/${a.name}`)).map(({ name, ask, read, need, compute, write }) => {
    const [component] = write.action.split('.');
    const caps = capabilities[component];
    const action = caps.actions[write.action];
    return {
      name, ask, read, need, compute,
      write: {
        input: write.input,
        page: [action.output.record.to].flat()[0],
        request: { path: `${caps.basePath}${action.call.path}`, shape: shapeOf(attributesOf(action.input), classOf), ...(action.call.fixed ? { fixed: action.call.fixed } : {}) },
      },
    };
  });
}

/** mock/does.ts, or nothing when no page uses one. */
export function doesTs(spec, doors, capabilities) {
  const all = doorsOf(spec, doors, capabilities);
  return all.length ? `// Of \`npm run dev:mock\`: what the front door of the application does itself (mock/doors.ts).
import type { DoorSeed } from './doors.ts';

export const DOORS: DoorSeed[] = ${tsLiteral(all, 0, 'export const DOORS: DoorSeed[] = '.length)};
` : null;
}
