// processes.mjs — what `npm run dev:mock` of a portal answers for the orchestrator about processes and tasks
// (template/parts/portal/mock/runs.ts): the flows of the application, and what the components call whatever those
// flows do: the actions with their refusals and what takes them back, the events, the attributes of the records a
// task shows. Only what the flows name is kept; a flow put together later falls back on the titles of its steps.
import { tsLiteral } from '../tsLiteral.mjs';
import { catalogOf } from './flows.mjs';

/** What somebody reads of an attribute: the rest is for the program that sends it. */
function fieldOf({ type, title, to, of, options, personal }) {
  return {
    type, title,
    ...(to === undefined ? {} : { to }),
    ...(of ? { of: fieldsOf(of) } : {}),
    ...(options ? { options: options.map(({ value, title: named }) => ({ value, title: named })) } : {}),
    ...(personal ? { personal: true } : {}),
  };
}
const fieldsOf = (fields = {}) => Object.fromEntries(Object.entries(fields).filter(([, f]) => !f.hidden).map(([name, f]) => [name, fieldOf(f)]));

/** Every action, event and resource a flow names, and the action that takes an action back. */
function namedIn(documents) {
  const actions = new Set();
  const events = new Set();
  for (const d of documents) {
    if (d.start?.event) events.add(d.start.event);
    for (const s of d.stop ?? []) events.add(s.event);
    for (const s of d.steps ?? []) {
      if (s.action) actions.add(s.action);
      if (s.event) events.add(s.event);
      if (s.undo?.action) actions.add(s.undo.action);
    }
  }
  return { actions, events };
}

/** The seed of the processes of an application: `documents` = its flow files, flow/v1. */
export function processSeed(spec, { capabilities, documents = [] }) {
  const { app } = spec;
  const own = app.flow.component;
  const components = Object.values(capabilities).filter((c) => c.component !== own);
  const action = (name) => components.map((c) => c.actions?.[name]).find(Boolean);
  const { actions: named, events: heard } = namedIn(documents);
  for (const name of [...named]) { const undo = action(name)?.undo?.action; if (undo) named.add(undo); }

  const resources = new Set();
  const actions = {};
  for (const name of [...named].sort()) {
    const a = action(name);
    if (!a) continue;
    const [component] = name.split('.');
    const resource = `${component}.${a.resource}`;
    resources.add(resource);
    if (a.output?.record?.to) resources.add(a.output.record.to);
    actions[name] = {
      title: a.title, component, resource, kind: a.kind,
      ...(a.to ? { to: a.to } : {}),
      idempotent: a.call?.idempotent !== false,
      input: fieldsOf(a.input), output: fieldsOf(a.output),
      refusals: (a.refusals ?? []).map(({ code, title }) => ({ code, title })),
      undo: a.undo?.never ? { never: a.undo.never } : a.undo?.action ? { action: a.undo.action, ...(a.undo.title ? { title: a.undo.title } : {}) } : null,
    };
  }
  const events = {};
  for (const name of [...heard].sort()) {
    const e = components.map((c) => c.events?.[name]).find(Boolean);
    if (!e) continue;
    const resource = e.resource.includes('.') ? e.resource : `${name.split('.')[0]}.${e.resource}`;
    resources.add(resource);
    events[name] = { title: e.title, resource };
  }
  for (const d of documents) if (d.start?.manual && d.start.about) for (const ask of d.start.manual.ask ?? []) if (ask.name === d.start.about.replace(/^start\./, '')) [ask.to].flat().filter(Boolean).forEach((r) => resources.add(r));

  const kept = {};
  for (const key of [...resources].sort()) {
    const [component, name] = key.split('.');
    const r = capabilities[component]?.resources?.[name];
    if (r) kept[key] = { title: r.title, nameField: [r.nameField ?? []].flat()[0] ?? null, fields: fieldsOf(r.fields) };
  }
  return {
    language: app.meta.uiLang,
    component: own,
    basePath: app.components[own].api.basePath,
    components: Object.fromEntries(Object.entries(app.components).map(([id, c]) => [id, c.title])),
    roles: catalogOf(spec, capabilities).roles,
    flows: documents,
    actions,
    events,
    resources: kept,
  };
}

/** The kinds of records the flows of an application are about: their pages have a line and a tab of processes. */
export function processedBy(spec, { capabilities, documents = [] } = {}) {
  const event = (name) => Object.values(capabilities ?? {}).map((c) => c.events?.[name]).find(Boolean);
  const out = new Set();
  for (const d of documents) {
    if (d.start?.event) {
      const e = event(d.start.event);
      if (e) out.add(e.resource.includes('.') ? e.resource : `${d.start.event.split('.')[0]}.${e.resource}`);
    }
    const asked = d.start?.manual?.ask?.find((a) => `start.${a.name}` === d.start.about);
    for (const to of [asked?.to ?? []].flat()) out.add(to);
  }
  return [...out].filter((key) => { const [id, name] = key.split('.'); return !!spec.app.components[id]?.pages?.[name]; }).sort();
}

/** mock/processes.ts */
export function processesTs(spec, flows) {
  return `// Of \`npm run dev:mock\`: what the processes of the application are made from (mock/runs.ts): its flows, and what the
// components call what those flows do.
import type { ProcessSeed } from './runs.ts';

export const PROCESSES: ProcessSeed = ${tsLiteral(processSeed(spec, flows), 0, 'export const PROCESSES: ProcessSeed = '.length)};
`;
}
