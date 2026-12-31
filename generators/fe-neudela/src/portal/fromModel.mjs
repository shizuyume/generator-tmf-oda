// fromModel.mjs — the model of an application (oda-solution-model/v1) and what its components can do
// (capabilities/v1) as a portal (neudela-fe/v2). The same model gives the same portal, byte for byte.
//
// A component of a TMF spec gets its pages from its capabilities (component.mjs); one of a domain definition
// gets the pages a portal of its own would have (emitSpec.mjs). What ties them together is made here: the tabs
// with what refers to a record, the menu, who signs in where.
import { pageIcon } from '../layout.mjs';
import { emitNeudelaSpec } from '../emitSpec.mjs';
import { yamlLiteral } from '../yamlLiteral.mjs';
import { inside } from '../attributes.mjs';
import { attributesOf, componentBlock } from './component.mjs';
import { componentMock } from './mock.mjs';
import { SCREENS, identifierAt, keyOf, slugOf } from './names.mjs';
import { PORTAL_WORDS } from './words.mjs';

/** What a quantity without a unit counts. */
const UNIT = 'pcs';

const symbolOf = (currency, lang) => new Intl.NumberFormat(lang === 'id' ? 'id-ID' : 'en-US', { style: 'currency', currency }).formatToParts(0).find((p) => p.type === 'currency').value;

/** What the resources of the APIs are about, where the first word of a name says something else. */
const ICONS = [[/bill(ing)?rate/i, 'ListChecks'], [/bill|invoice/i, 'ReceiptText'], [/organi[sz]ation/i, 'Building2'], [/individual|person$/i, 'UserRound'], [/reserve|reservation/i, 'PackageCheck'], [/stock|inventory/i, 'Warehouse'], [/^cancel/i, 'Ban']];
const iconOf = (name) => ICONS.find(([is]) => is.test(name))?.[1] ?? pageIcon(name);

/**
 * A form of a domain definition as people fill it in here: JSON that may be left out is left out, and `lost` hears of it.
 */
function forPeople(form, lost) {
  /** The part of what is sent that these fields are in, by the name of the field. */
  const within = (fields, payload = {}) => fields.flatMap((f) => {
    const [key, node] = Object.entries(payload).find(([, n]) => [n.from, n.object, n.array].includes(f.name)) ?? [];
    if (f.kind === 'json' && !f.required) {
      delete payload[key];
      lost(f.label ?? f.name);
      return [];
    }
    return [f.item?.fields ? { ...f, item: { ...f.item, fields: within(f.item.fields, node?.item) } } : f.fields ? { ...f, fields: within(f.fields, node?.item) } : f];
  });
  const { payload } = form;
  const fields = within(form.fields, payload);
  const names = new Set(fields.map((f) => f.name));
  return { ...form, fields, payload, ...(form.edit?.fields ? { edit: { ...form.edit, fields: form.edit.fields.filter((n) => names.has(n)), payload: form.edit.payload.filter((k) => k in payload) } } : {}) };
}

/**
 * The records of other components that a domain definition refers to (`external`): the pickers its app of its own cannot
 * fill, by the name such an app gives them. references are those of the model; pages says which records have a page.
 */
function borrowed(component, references, pages, lang) {
  const out = new Map();
  for (const r of component.ir.resources) {
    for (const x of r.flattenedRefs.filter((f) => f.external)) {
      const to = references.find((ref) => ref.component === component.id && ref.resource === r.pathSegment && ref.path === x.name)?.to ?? [];
      const known = to.filter((t) => pages(`${t.component}.${t.resource}`));
      if (known.length) out.set(x.targetRef, { to: known.map((t) => `${t.component}.${t.resource}`), types: known.map((t) => t.type), noun: known.map((t) => inside(pages(`${t.component}.${t.resource}`).title)).join(PORTAL_WORDS[lang].or) });
    }
  }
  return out;
}

/**
 * The pages of a domain definition that people look for something in: records with a name, but for those that say who may
 * do what, and what the service itself writes down about others.
 */
function soughtIn({ app: { definition: { access, audit, forms = [], resources } }, resources: all }) {
  const { login, role, grant, matrix, narrow, review } = access ?? {};
  const features = matrix && resources.find((r) => r.name === matrix.resource)?.references?.find((x) => x.name === matrix.feature)?.resource;
  const own = [login, role, grant, matrix, narrow, review?.period, review?.item, audit, ...resources.map((r) => r.history), ...forms.flatMap((f) => [f.round, f.answer, f.photo, f.signature, f.decision])];
  const skip = new Set([features, ...own.map((b) => b?.resource)]);
  return all.filter((r) => !skip.has(r.name) && r.operations.list && r.operations.retrieve && r.fields.some((f) => f.name === 'name')).map((r) => r.pathSegment);
}

/** The blocks of a component made from a domain definition: those of an app of its own, under the names of the portal. */
function domainBlock(component, caps, others) {
  const { spec, warnings } = emitNeudelaSpec(component.ir);
  const { app } = spec;
  const { home: _home, ...pages } = app.pages;
  const pageAt = Object.fromEntries(Object.entries(pages).map(([name, page]) => [app.services.find((s) => s.name === page.service).path, name]));
  const title = caps?.title ?? component.title;
  const unasked = [];
  /** A picked record says which kind it is: the kind of its own component, not a name made of the attribute. */
  const kinds = (payload) => {
    for (const node of Object.values(payload ?? {})) {
      const known = others.get(node.type);
      if ('lovRef' in node && known) Object.assign(node, { type: 'Ref', referredType: known.types[0] });
      if (node.item) kinds(node.item);
    }
  };
  for (const [name, { config }] of Object.entries(pages)) {
    const lost = (label) => unasked.push(`${component.id}.${name}: ${label} is JSON, which nobody fills in; it is only shown`);
    if (config.form) config.form = forPeople(config.form, lost);
    for (const a of config.actions ?? []) if (a.form) a.form = forPeople(a.form, lost);
    for (const form of [config.form, ...(config.actions ?? []).map((a) => a.form)]) kinds(form?.payload);
    // a record of another component is a way to its page, where it has one kind of them
    for (const block of config.detail?.overview?.main ?? []) {
      for (const fact of block.items ?? []) {
        const known = component.ir.resources.find((r) => r.pathSegment === name)?.flattenedRefs.find((f) => f.external && f.name === fact.path);
        const to = known && others.get(known.targetRef)?.to;
        if (to?.length === 1) [fact.page] = to;
      }
    }
  }
  return {
    warnings: [...warnings.filter((w) => !/^basePath /.test(w) && ![...others.keys()].some((ref) => w.startsWith(`${ref}: `))), ...unasked], // the entry of the app passes every address on
    block: {
      title,
      api: { basePath: caps?.basePath ?? component.basePath ?? app.api.basePath },
      pages: Object.fromEntries(Object.entries(pages).map(([name, { kind, comment, service, lookups, config }]) => [name, { kind, comment, service, lookups, config: { ...config, list: { ...config.list, breadcrumb: [title, config.list.title] } } }])),
      services: app.services,
      lookups: Object.fromEntries(Object.entries(app.lookups.items).flatMap(([name, { noun, path, ref, labelFields, detail, where }]) => {
        const known = others.get(ref);
        if (known) return [[name, { noun: known.noun, to: known.to, ref: known.types.join('Or') }]];
        return pageAt[path] ? [[name, { noun, to: [pageAt[path]], ref, ...(labelFields ? { labelFields } : {}), ...(detail === undefined ? {} : { detail }), ...(where ? { where } : {}) }]] : [];
      })),
      schemas: Object.fromEntries(Object.entries(app.schemas).filter(([, s]) => s.kind !== 'error')),
      mock: app.mock,
    },
    icons: Object.fromEntries(app.navigation.filter((n) => n.page !== 'home').map((n) => [n.page, n.icon])),
  };
}

/**
 * A page of a domain definition whose records the front door makes (a simple action of bff/v1): the form of a new one is
 * that action's, which asks for less because it works out the rest. What is changed later is asked for as the definition
 * has it. `asked` = the block the same component would have from its capabilities, where such forms are made.
 */
function throughDoors(block, asked) {
  for (const [name, page] of Object.entries(block.pages)) {
    const create = asked.records[name]?.create;
    if (!create?.door) continue;
    const { edit: _edit, ...making } = asked.pages[name].config.form;
    const { config } = page;
    config.form = { ...(config.form ?? making), making };
    page.lookups ||= asked.pages[name].lookups;
    const { primaryAction } = asked.pages[name].config.list.card;
    if (primaryAction) config.list.card.primaryAction = primaryAction;
    (block.records ??= {})[name] = { create };
    for (const [key, lookup] of Object.entries(asked.lookups)) block.lookups[key] ??= lookup;
  }
}

/** Which records of other pages refer to one of this page, and by what: a tab each. */
function relatedTabs(capabilities, blocks, pages, domains) {
  const found = [];
  for (const [id, caps] of Object.entries(capabilities)) {
    for (const [name, resource] of Object.entries(caps.resources)) {
      if (!blocks[id]?.pages?.[name]) continue;
      const filters = (caps.queries[`${id}.${name}.find`]?.filters ?? []).map(identifierAt);
      for (const a of attributesOf(resource.fields)) {
        if (a.type !== 'reference' || !filters.includes(a.name)) continue;
        // a domain component knows its own already
        for (const target of a.targets.filter((t) => pages(t) && (!domains.has(id) || !t.startsWith(`${id}.`)))) found.push({ target, from: `${id}.${name}`, by: a.name, title: a.title });
      }
    }
  }
  for (const { target, from, by, title } of found) {
    const [id, name] = target.split('.');
    const several = found.filter((x) => x.target === target && x.from === from).length > 1;
    const [c, r] = from.split('.');
    const { config } = blocks[id].pages[name];
    const label = pages(from).plural;
    config.related = [...(config.related ?? []), { key: `${c}-${r}${several ? `-${by}` : ''}`, page: c === id ? r : from, by, label: several ? `${label} (${inside(title)})` : label }];
  }
}

/**
 * @param {object} model oda-solution-model/v1; a component of a domain definition has its `ir`, one of a TMF spec may
 * @param {Record<string, object>} capabilities capabilities/v1 by component
 * @param {{ actions?: object[] }} [doors] what the front door does itself (shared/bff/define.mjs)
 * @returns {{ spec: object, text: string, warnings: string[] }}
 */
export function portalSpec(model, capabilities, { actions = [] } = {}) {
  const lang = model.language ?? 'id';
  const P = PORTAL_WORDS[lang];
  const warnings = [];
  const flow = model.components.find((c) => c.builtin === 'orchestrator' || c.kind === 'builtin');
  const withPages = model.components.filter((c) => c !== flow && c.kind !== 'openapi' && !c.openapi && (capabilities[c.id] || c.ir?.app));
  /** What is known of a resource that has a page, wherever it is. */
  const listed = new Map(withPages.flatMap((c) => {
    const caps = capabilities[c.id];
    const crud = c.ir?.app?.definition ? new Set(c.ir.resources.filter((r) => r.operations.list && r.operations.retrieve).map((r) => r.pathSegment)) : null;
    return Object.entries(caps?.resources ?? {}).filter(([name]) => (crud ? crud.has(name) : caps.queries[`${c.id}.${name}.find`])).map(([name, r]) => [`${c.id}.${name}`, { title: r.title, plural: r.plural ?? r.title }]);
  }));
  const pages = (key) => listed.get(key);

  const blocks = {};
  const domains = new Set(); // the components made from a definition of their own
  const icons = {};
  const nameless = new Set();
  const sought = []; // pages of domain definitions that the search looks in
  for (const component of withPages) {
    const caps = capabilities[component.id];
    const isDomain = !!component.ir?.app;
    const made = isDomain ? domainBlock(component, caps, borrowed(component, model.references ?? [], pages, lang)) : componentBlock(caps, { lang, symbol: symbolOf(model.currency ?? 'IDR', lang), pages, ir: component.ir, doors: actions });
    if (isDomain) {
      domains.add(component.id);
      const id = `${component.id}.`;
      if (caps && actions.some((a) => a.write.action.startsWith(id))) throughDoors(made.block, componentBlock(caps, { lang, symbol: symbolOf(model.currency ?? 'IDR', lang), pages, ir: component.ir, doors: actions }).block);
    }
    blocks[component.id] = isDomain ? made.block : { ...made.block, mock: componentMock(caps, component.ir) };
    if (isDomain) sought.push(...soughtIn(component.ir).filter((name) => made.block.pages[name]).map((name) => keyOf(component.id, name)));
    warnings.push(...made.warnings);
    for (const name of made.nameless ?? []) nameless.add(keyOf(component.id, name));
    for (const name of Object.keys(made.block.pages)) icons[keyOf(component.id, name)] = made.icons?.[name] ?? iconOf(name);
  }
  relatedTabs(capabilities, blocks, pages, domains);
  for (const [id, { entry, pages: called }] of Object.entries(model.portal?.remotes ?? {})) if (blocks[id]) blocks[id].remote = { entry, ...(called ? { pages: called } : {}) };
  for (const [id, caps] of Object.entries(capabilities)) {
    for (const [name, r] of Object.entries(caps.resources)) {
      for (const [key, f] of Object.entries(r.fields)) if (f.type === 'reference' && f.to === null && blocks[id]?.pages?.[name]) warnings.push(`${id}.${name}.${key}: nobody in this application has the records it refers to; it is only shown`);
    }
  }
  if (flow) blocks[flow.id] = { title: capabilities[flow.id]?.title ?? flow.title ?? P.runs, api: { basePath: capabilities[flow.id]?.basePath ?? flow.basePath ?? `/api/${flow.id}/v1` } };

  const { provider = null, login = null } = model.identity ?? {};
  const people = login ?? (blocks[provider]?.pages ? provider : null);
  const title = model.title;
  const screen = (page, label, icon) => ({ path: SCREENS[page], label, icon, page });
  const navigation = [
    { path: '/', label: P.home, icon: 'LayoutDashboard', page: 'home' },
    ...(flow ? [screen('task', P.tasks, 'Inbox')] : []),
    screen('search', P.search, 'Search'),
    ...Object.entries(blocks).filter(([, b]) => b.pages).flatMap(([id, b]) => Object.entries(b.pages).map(([name, page]) => ({ path: `/${slugOf(keyOf(id, name))}`, label: page.config.list.title, icon: icons[keyOf(id, name)], page: keyOf(id, name) }))),
    ...(flow ? [screen('run', P.runs, 'Activity'), screen('flow', P.flows, 'Workflow')] : []),
    screen('menu', P.menu, 'Menu'),
  ];
  // what people look for; a record that only belongs to another one is found there
  const search = navigation.map((n) => n.page.split('.')).filter(([id, name]) => name && (!domains.has(id) ? !blocks[id].pages[name].part : sought.includes(`${id}.${name}`))).map((p) => p.join('.')).filter((key) => !nameless.has(key));
  const port = model.port ?? 4800;
  const spec = {
    apiVersion: 'neudela-fe/v2',
    kind: 'Portal',
    app: {
      meta: {
        name: `${model.name}-portal`, packageName: `@mcs/${model.name}-portal`, version: '0.1.0', uiLang: lang, title, description: P.description(title),
        packageDescription: `${title}: one portal over ${Object.keys(blocks).length} components (neudela, Vite), generated from its solution.yaml.`,
        favicon: { href: '/favicon.svg', type: 'image/svg+xml' }, currency: model.currency ?? 'IDR', timeZone: model.timeZone ?? 'Asia/Jakarta', unit: UNIT,
      },
      brand: { logoLetter: title.charAt(0).toUpperCase(), title, caption: P.caption },
      environment: {
        port: port + 100,
        apiProxyTargetDefault: `http://127.0.0.1:${port}`,
        variables: [
          { name: 'VITE_API_BASE_URL', value: '', comment: P.base },
          { name: 'API_PROXY_TARGET', value: `http://127.0.0.1:${port}`, comment: P.proxy },
        ],
      },
      ...(people && blocks[people]?.pages ? { identity: { component: people, session: '/session', ...(Object.keys(model.identity?.grants ?? {}).length ? { grants: model.identity.grants } : {}) } } : {}),
      ...(flow ? { flow: { component: flow.id } } : {}),
      components: blocks,
      search,
      navigation,
    },
  };
  const header = `# neudela-fe/v2: the portal of ${title}, generated from its solution.yaml and capabilities. It is written again:\n# change those, or its layout file.\n`;
  return { spec, text: `${header}${yamlLiteral(spec)}`, warnings };
}
