// flows.mjs — what `npm run dev:mock` of a portal answers for the orchestrator about flows (template/parts/flow/mock):
// the flows of the application, and what flows can be put together from, as GET /catalog of that component has it:
// the capabilities of every component, the roles there are, and how large a flow may be.
import fs from 'node:fs';
import path from 'node:path';
import { GENERATORS } from '../../../shared/paths.mjs';
import { tsLiteral } from '../tsLiteral.mjs';

/** What the orchestrator allows (docs/solution-engine/kontrak/flow-api.md, 3). */
const LIMITS = { steps: 100, rows: 200, retry: '30d', wait: '365d' };

/** What it says about the types of step, by language: written by `go test ./internal/flow -update`. */
const stepsOf = (lang) => { const all = JSON.parse(fs.readFileSync(path.join(GENERATORS, 'shared', 'flow', 'steps.json'), 'utf8')); return all[lang] ?? all.id; };

/** The roles of the component people sign in to, as its own examples have them. */
function rolesOf(spec) {
  const block = spec.app.components[spec.app.identity?.component];
  const definition = block?.mock?.domain;
  const name = definition?.access?.role?.resource;
  const resource = definition?.resources.find((r) => r.name === name);
  if (!resource) return [];
  const path = `/${resource.path ?? name.charAt(0).toLowerCase() + name.slice(1)}`;
  return (block.mock.resources.find((r) => r.path === path)?.items ?? []).map((r) => ({ id: String(r.id), title: r.name ?? r.title ?? String(r.id) }));
}

/** GET /catalog, without the names of the flows: those are known where the flows are kept. */
export function catalogOf(spec, capabilities) {
  const own = spec.app.flow?.component;
  const components = Object.values(capabilities).filter((c) => c.component !== own && [c.actions, c.events, c.queries].some((x) => Object.keys(x ?? {}).length));
  return { components, flows: [], roles: rolesOf(spec), steps: stepsOf(spec.app.meta?.uiLang), limits: LIMITS };
}

/** mock/flows.ts. `documents` = the flow files of the application, flow/v1. */
export function flowsTs(spec, { capabilities, documents = [] }) {
  const { app } = spec;
  const { component } = app.flow;
  const lit = (value, before) => tsLiteral(value, 0, before.length);
  return `// Of \`npm run dev:mock\`: the flows of the application, and what flows can be put together from (mock/flow.ts).
import type { FlowSeed } from './flow.ts';
import { momentOf } from './portal.ts';
import type { Catalog, FlowDocument } from '../src/flow/types.ts';

/** GET /catalog: from the capabilities of the components. */
const CATALOG = ${lit(catalogOf(spec, capabilities), 'const CATALOG = ')} as unknown as Catalog;

const DOCUMENTS = ${lit(documents, 'const DOCUMENTS = ')} as unknown as FlowDocument[];

export const FLOWS = {
  basePath: ${JSON.stringify(app.components[component].api.basePath)},
  component: ${JSON.stringify(component)},
${app.identity ? `  access: ${JSON.stringify(`${app.components[app.identity.component].api.basePath}/access`)},\n` : ''}  catalog: CATALOG,
  // they came with the application, some days ago
  flows: DOCUMENTS.map((document): FlowSeed => ({ document, versions: [{ document, publishedAt: momentOf('-12d 09:00')!, source: 'yaml' }] })),
};
`;
}
