// mock.mjs — what `npm run dev:mock` of a portal answers with (template/parts/portal/mock/portal.ts): the records of
// every component from the examples of the application, the steps they can take, and one matrix of rights over all
// of it, as the component people sign in to keeps it.
import { tsLiteral } from '../tsLiteral.mjs';
import { attributesOf, shapeOf } from './component.mjs';
import { identifierAt, keyOf, ofSpec, slugOf, topOf } from './names.mjs';

const pascal = (name) => name.charAt(0).toUpperCase() + name.slice(1);
/** Attributes a service gives the time a record is made. */
const MADE = /^(creationDate|createdDate|billDate|date|lastUpdate)$/;

/** What the mock has to know of a component of a TMF spec, from its capabilities: kept in the spec of the portal. */
export function componentMock(caps, ir) {
  const id = caps.component;
  const pathOf = (key) => caps.resources[key.split('.')[1]]?.path;
  const collections = Object.entries(caps.resources).map(([name, r]) => {
    const own = ir?.resources.find((x) => x.pathSegment === name);
    const fields = attributesOf(r.fields);
    const [title] = [r.nameField ?? []].flat();
    const named = fields.find((f) => f.name === identifierAt(title ?? ''));
    return {
      name,
      path: r.path,
      // a list of capabilities does not say which status a new record gets: the first one a step starts from
      ...((from) => (from ? { first: from } : {}))(r.states?.moves.find((m) => m.from !== null)?.from),
      ...(r.states ? { status: fields.find((f) => f.name === identifierAt(r.states.field))?.at ?? r.states.field } : {}),
      made: [...new Set([...fields.map((f) => f.at), ...(own?.fields ?? []).map((f) => f.name)].filter((at) => MADE.test(at)))],
      ...(named && (named.at === 'id' || /(No|Number|number)$/.test(named.name)) ? { number: named.at } : {}),
      required: (own?.createShape?.required ?? []).filter((k) => k !== '@type' && k !== 'id'),
      update: (own?.updateShape?.properties ?? []).filter((k) => k !== 'id' && k !== 'href'),
      operations: { update: !!own?.operations?.update, delete: !!own?.operations?.delete },
    };
  });
  const steps = Object.entries(caps.actions).filter(([, a]) => !a.hidden).map(([full, a]) => {
    const name = full.split('.')[2];
    const input = attributesOf(a.input);
    const makes = a.kind === 'create' && a.output?.record?.to ? pathOf(a.output.record.to) : undefined;
    const record = input.find((x) => x.type === 'reference' && x.targets.length === 1 && x.targets[0].startsWith(`${id}.`) && (x.required || a.call.path.includes(`{${x.name}}`)));
    const about = record && caps.resources[record.targets[0].split('.')[1]];
    const moves = (about?.states?.moves ?? []).filter((m) => m.action === full && m.from !== null);
    return {
      name,
      title: a.title,
      path: a.call.path,
      ...(record && !a.call.path.includes(`{${record.name}}`) ? { record: record.at } : {}),
      ...(makes ? { makes: { collection: makes, ...(a.to ? { to: a.to } : {}) } } : {}),
      ...(record && moves.length ? { changes: { collection: about.path, from: moves.map((m) => m.from), to: moves[0].to } } : {}),
      ...(a.call.fixed ? { fixed: a.call.fixed } : {}),
      permission: a.permission,
    };
  });
  return { collections, steps };
}

// ── rights ──

const COLUMNS = ['create', 'read', 'update', 'delete'];
const OPERATION = { list: 'list', read: 'retrieve', create: 'create', update: 'update', delete: 'delete' };

/** Every place of the menu that is about another component, as a feature of the matrix: what its columns and buttons give. */
function featuresOf(spec) {
  const { app } = spec;
  const out = [];
  for (const [id, c] of Object.entries(app.components)) {
    if (id === app.identity?.component) continue;
    if (id === app.flow?.component) {
      const en = app.meta.uiLang === 'en';
      out.push(
        { id: `${id}-flow`, component: id, name: en ? 'Flows' : 'Alur', module: c.title, columns: { read: [`${id}:flow`], update: [`${id}:flow`] }, buttons: [[`${id}:flow`, 'publish', en ? 'Publish flows' : 'Terbitkan alur']], operations: { [`${id}:flow`]: ['read', 'update'] } },
        { id: `${id}-run`, component: id, name: en ? 'Processes' : 'Proses', module: c.title, columns: { read: [`${id}:run`] }, buttons: [[`${id}:run`, 'start', en ? 'Start processes' : 'Mulai proses'], [`${id}:run`, 'handle', en ? 'Handle processes' : 'Tangani proses']], operations: { [`${id}:run`]: ['read'] } },
      );
      continue;
    }
    if (!ofSpec(c)) continue; // of a domain definition: its own features come with it
    const parts = Object.keys(c.pages).filter((name) => c.pages[name].part);
    Object.entries(c.pages).filter(([, page]) => !page.part).forEach(([name, page], i) => {
      const { form, list } = page.config;
      const collection = `${id}:${name}`;
      const inside = i === 0 ? parts.map((p) => `${id}:${p}`) : [];
      // what makes a record that has a form is the right to create; one that is only part of a page has none
      const buttons = (c.mock?.steps ?? []).map((s) => ({ s, right: s.permission.split(':') })).filter(({ s }) => !s.makes || s.changes || !form || parts.some((p) => c.pages[p].path === s.makes.collection || p === s.makes.collection.slice(1))).filter(({ s }) => (s.changes ? c.mock.collections.find((x) => x.path === s.changes.collection)?.name === name : i === 0));
      out.push({
        id: `${id}-${name}`, component: id, name: list.title, module: c.title,
        columns: { read: [collection, ...inside], ...(form && list.card.primaryAction ? { create: [collection] } : {}), ...(form?.edit ? { update: [collection] } : {}), ...(list.delete ? { delete: [collection] } : {}) },
        buttons: buttons.map(({ s, right }) => [`${right[0]}:${right[1]}`, right[2], s.title]),
        operations: Object.fromEntries([collection, ...inside].map((x) => [x, ['list', 'read', 'create', 'update', 'delete']])),
      });
    });
  }
  // an action whose right is to create: the one for the form of its page
  return out;
}

/** What a page of the matrix is odd without: whoever can make a record has to be able to look for those its form asks for. */
function needsOf(spec, features) {
  const { components } = spec.app;
  const readers = (page) => features.filter((f) => f.columns.read?.includes(page.replace('.', ':'))).map((f) => f.id);
  const lookupsIn = (v) => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (k === 'lookup' && typeof x === 'string' ? [x] : lookupsIn(x))) : []);
  return Object.fromEntries(features.filter((f) => f.columns.create && ofSpec(components[f.component])).map((f) => {
    const { pages, lookups } = components[f.component];
    const needs = [...new Set(lookupsIn(pages[f.id.slice(f.component.length + 1)].config.form))]
      .map((name) => [...new Set((lookups[name]?.to ?? []).flatMap((to) => readers(to.includes('.') ? to : keyOf(f.component, to))))].sort())
      .filter((any) => any.length && !any.includes(f.id)).map((any) => ({ for: 'create', any }));
    return [f.id, needs];
  }).filter(([, needs]) => needs.length));
}

/** `identity.grants` → what each role may do: `read: [order, flow.run]`, `do: [order.productOrder.cancel]`. */
function given(grants = {}, feature, actionOf) {
  const said = (list = []) => [list].flat().some((entry) => { const [component, name] = entry.split('.'); return component === feature.component && (!name || `${component}-${name}` === feature.id); });
  return {
    rights: Object.fromEntries(Object.keys(feature.columns).map((c) => [c, said(grants.all) || said(grants[c])])),
    // `all` is the four columns; an action is named by itself
    buttons: feature.buttons.filter(([collection, action]) => (grants.do ?? []).some((full) => actionOf(full) === `${collection}.${action}`)).map(([collection, action]) => `${collection}.${action}`),
  };
}

/** The component people sign in to, with the features of all the others in its matrix. */
function peopleMock(spec, block) {
  const { mock } = block;
  if (!mock?.domain) return mock;
  const definition = structuredClone(mock.domain);
  const { access } = definition;
  const features = featuresOf(spec);
  const pathOf = (name) => { const r = definition.resources.find((x) => x.name === name); return `/${r.path ?? r.name.charAt(0).toLowerCase() + r.name.slice(1)}`; };
  const { matrix } = access;
  const store = (name) => mock.resources.find((r) => r.path === pathOf(name));
  const featureResource = definition.resources.find((r) => r.name === matrix.resource).references.find((r) => r.name === matrix.feature).resource;
  const collections = new Map();
  for (const f of features) {
    for (const [name, operations] of Object.entries(f.operations)) collections.set(name, { operations, actions: collections.get(name)?.actions ?? [] });
    for (const [name, action, label] of f.buttons) {
      const c = collections.get(name) ?? collections.set(name, { operations: [], actions: [] }).get(name);
      // creating by a button of another record is named after that button
      if (!c.actions.some((a) => a.name === action)) c.actions.push({ name: action, label });
    }
  }
  for (const [name, { operations, actions }] of collections) definition.resources.push({ name, path: name, fields: [], operations: operations.map((o) => OPERATION[o]), actions });
  for (const f of features) access.features[f.id] = { ...f.columns, ...(f.buttons.length ? { buttons: f.buttons.map(([collection, action]) => `${collection}.${action}`) } : {}) };

  const actionOf = (full) => {
    const [component, , name] = full.split('.');
    if (component === spec.app.flow?.component) return `${component}:${full.split('.')[1]}.${name}`;
    const step = spec.app.components[component]?.mock?.steps?.find((s) => s.name === name);
    const right = step?.permission.split(':');
    return right && `${right[0]}:${right[1]}.${right[2]}`;
  };
  const add = (resource, items) => { const s = store(resource); s.items = [...s.items, ...items.map((v) => ({ ...v, href: `${block.api.basePath}${s.path}/${v.id}` }))]; };
  add(featureResource, features.map((f) => ({ id: f.id, name: f.name, [matrix.group ?? 'module']: f.module })));
  const { grants = {} } = spec.app.identity ?? {};
  // as the services: a role that holds everything the application keeps itself from losing (`keep`) is given what is new
  const holds = (role) => (access.keep ?? []).length > 0 && access.keep.every((id) => store(matrix.resource).items.some((row) => row[matrix.role]?.id === role.id && row[matrix.feature]?.id === id
    && Object.entries(access.features[id]).every(([c, some]) => c === 'buttons' || !some.length || (c === 'all' ? COLUMNS : [c]).every((x) => !matrix.columns[x] || row[matrix.columns[x]]))));
  const whole = (f) => ({ rights: Object.fromEntries(Object.keys(f.columns).map((c) => [c, true])), buttons: f.buttons.map(([collection, action]) => `${collection}.${action}`) });
  const holders = new Set(store(access.role.resource).items.filter(holds).map((role) => role.id));
  for (const role of store(access.role.resource).items) {
    add(matrix.resource, features.map((f) => ({ f, ...(holders.has(role.id) ? whole(f) : given(grants[role.id], f, actionOf)) })).filter(({ rights, buttons }) => Object.values(rights).some(Boolean) || buttons.length).map(({ f, rights, buttons }) => ({
      id: `rp-${role.id}-${f.id}`, [matrix.role]: { id: role.id }, [matrix.feature]: { id: f.id },
      ...Object.fromEntries(COLUMNS.filter((c) => matrix.columns[c]).map((c) => [matrix.columns[c], !!rights[c]])),
      ...(buttons.length ? { [matrix.buttons.list]: buttons.map((b) => ({ [matrix.buttons.action]: b })) } : {}),
    })));
  }
  return { ...mock, domain: definition };
}

// ── the file ──

/** @returns [path, content][] of mock/ that depends on the application. */
export function mockFiles(spec, { examples = {} } = {}) {
  const { app } = spec;
  const domain = Object.entries(app.components).filter(([, c]) => c.pages && !ofSpec(c));
  const tmf = Object.entries(app.components).filter(([, c]) => ofSpec(c) && c.mock);
  const collections = tmf.map(([id, c]) => ({
    id, title: c.title, base: c.api.basePath,
    collections: c.mock.collections.filter((x) => c.records[x.name]).map(({ name, update: _update, operations: _operations, ...x }) => ({ page: keyOf(id, name), ...x, type: pascal(name) })),
    steps: c.mock.steps.map(({ title: _title, ...s }) => s),
  }));
  const plain = tmf.map(([id, c]) => ({
    name: id, backend: 'go', apiBase: c.api.basePath, latencyMs: 120, lookups: {},
    resources: c.mock.collections.filter((x) => c.records[x.name]).map((x) => ({
      path: x.path, label: pascal(x.name), rules: x.required.map((field) => ({ field, kind: 'required', message: `${field} is required` })), update: x.update,
      lists: [...new Set(Object.values(c.records[x.name].shape).filter((a) => a.kind === 'list').map((a) => topOf(a.at)))], patch: x.operations.update, timestamps: false, page: keyOf(id, x.name),
    })),
  }));
  const signedInTo = app.identity?.component;
  const domains = domain.map(([id, c]) => {
    const { backend, latencyMs, lookups, resources, domain: definition } = id === signedInTo ? peopleMock(spec, c) : c.mock;
    return { name: id, backend, apiBase: c.api.basePath, latencyMs: Math.min(latencyMs, 120), lookups, resources, domain: definition };
  });
  const wanted = Object.fromEntries(Object.entries(examples).filter(([key]) => tmf.some(([id, c]) => key.startsWith(`${id}.`) && c.records[key.slice(id.length + 1)])));
  const lit = (value, before) => tsLiteral(value, 0, before.length);
  return [['mock/seed.ts', `// Data of \`npm run dev:mock\`: the records of every component, in the names of the pages, and the steps they can take.
// Moments are counted from today (\`-3d 09:12\`), so the examples never grow old.
import { RECORDS } from '../src/app/records.ts';
import type { MockSpec } from './mockApi.ts';
import { recordOf } from './portal.ts';
import type { MockCollection, MockComponent, PortalMock } from './portal.ts';

const UNITS = { currency: '${app.meta.currency}', unit: '${app.meta.unit}' };

/** The records, by page. */
const EXAMPLES: Record<string, Record<string, unknown>[]> = ${lit(wanted, 'const EXAMPLES: Record<string, Record<string, unknown>[]> = ')};

type Described = Omit<MockComponent, 'collections'> & { collections: Omit<MockCollection, 'shape' | 'fixed' | 'items'>[] };
const TMF: Described[] = ${lit(collections, 'const TMF: Described[] = ')};

const tmf: MockComponent[] = TMF.map((component) => ({
  ...component,
  collections: component.collections.map((c) => {
    const collection: MockCollection = { ...c, shape: RECORDS[c.page].shape!, fixed: RECORDS[c.page].fixed, items: [] };
    collection.items = (EXAMPLES[c.page] ?? []).map((example) => recordOf(collection, component.base, example, UNITS));
    return collection;
  }),
}));

/** The same records for the part that lists, reads and changes them: both have one copy. */
const itemsOf = (page: string) => tmf.flatMap((c) => c.collections).find((c) => c.page === page)!.items;
const PLAIN = ${lit(plain, 'const PLAIN = ')};

const DOMAINS: MockSpec[] = ${lit(domains, 'const DOMAINS: MockSpec[] = ')};

export const MOCK: PortalMock = {
  name: '${app.meta.name}',
  units: UNITS,
${signedInTo ? `  people: { id: '${signedInTo}', base: '${app.components[signedInTo].api.basePath}' },\n` : ''}${app.flow ? `  flow: { id: '${app.flow.component}', base: '${app.components[app.flow.component].api.basePath}', title: ${JSON.stringify(app.components[app.flow.component].title)} },\n` : ''}  needs: ${lit(signedInTo ? needsOf(spec, featuresOf(spec)) : {}, '  needs: ')},
  tmf,
  components: [
    ...PLAIN.map((c): MockSpec => ({ ...c, backend: 'go', lookups: {}, resources: c.resources.map(({ page, ...r }) => ({ ...r, rules: r.rules.map((rule) => ({ ...rule, kind: 'required' as const })), items: itemsOf(page), live: true })) })),
    ...DOMAINS.map((c): MockSpec => ({ ...c, resources: c.resources.map((r) => ({ ...r, live: true })) })),
  ],
};
`]];
}
export { shapeOf, slugOf };
