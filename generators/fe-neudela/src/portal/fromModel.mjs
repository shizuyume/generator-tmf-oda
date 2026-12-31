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

/** The blocks of a component made from a domain definition: those of an app of its own, under the names of the portal. */
function domainBlock(component, caps) {
  const { spec, warnings } = emitNeudelaSpec(component.ir);
  const { app } = spec;
  const { home: _home, ...pages } = app.pages;
  const pageAt = Object.fromEntries(Object.entries(pages).map(([name, page]) => [app.services.find((s) => s.name === page.service).path, name]));
  const title = caps?.title ?? component.title;
  const unasked = [];
  for (const [name, { config }] of Object.entries(pages)) {
    const lost = (label) => unasked.push(`${component.id}.${name}: ${label} is JSON, which nobody fills in; it is only shown`);
    if (config.form) config.form = forPeople(config.form, lost);
    for (const a of config.actions ?? []) if (a.form) a.form = forPeople(a.form, lost);
  }
  return {
    warnings: [...warnings.filter((w) => !/^basePath /.test(w)), ...unasked], // the entry of the app passes every address on
    block: {
      title,
      api: { basePath: caps?.basePath ?? component.basePath ?? app.api.basePath },
      pages: Object.fromEntries(Object.entries(pages).map(([name, { kind, comment, service, lookups, config }]) => [name, { kind, comment, service, lookups, config: { ...config, list: { ...config.list, breadcrumb: [title, config.list.title] } } }])),
      services: app.services,
      lookups: Object.fromEntries(Object.entries(app.lookups.items).filter(([, l]) => pageAt[l.path]).map(([name, { noun, path, ref, labelFields, detail, where }]) => [name, { noun, to: [pageAt[path]], ref, ...(labelFields ? { labelFields } : {}), ...(detail === undefined ? {} : { detail }), ...(where ? { where } : {}) }])),
      schemas: Object.fromEntries(Object.entries(app.schemas).filter(([, s]) => s.kind !== 'error')),
      mock: app.mock,
    },
    icons: Object.fromEntries(app.navigation.filter((n) => n.page !== 'home').map((n) => [n.page, n.icon])),
  };
}

/** Which records of other pages refer to one of this page, and by what: a tab each. */
function relatedTabs(capabilities, blocks, pages) {
  const found = [];
  for (const [id, caps] of Object.entries(capabilities)) {
    for (const [name, resource] of Object.entries(caps.resources)) {
      if (!blocks[id]?.pages?.[name] || !blocks[id].records) continue; // a domain component knows its own
      const filters = (caps.queries[`${id}.${name}.find`]?.filters ?? []).map(identifierAt);
      for (const a of attributesOf(resource.fields)) {
        if (a.type !== 'reference' || !filters.includes(a.name)) continue;
        for (const target of a.targets.filter((t) => pages(t))) found.push({ target, from: `${id}.${name}`, by: a.name, title: a.title });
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
  const icons = {};
  const nameless = new Set();
  for (const component of withPages) {
    const caps = capabilities[component.id];
    const isDomain = !!component.ir?.app;
    const made = isDomain ? domainBlock(component, caps) : componentBlock(caps, { lang, symbol: symbolOf(model.currency ?? 'IDR', lang), pages, ir: component.ir, doors: actions });
    blocks[component.id] = isDomain ? made.block : { ...made.block, mock: componentMock(caps, component.ir) };
    warnings.push(...made.warnings);
    for (const name of made.nameless ?? []) nameless.add(keyOf(component.id, name));
    for (const name of Object.keys(made.block.pages)) icons[keyOf(component.id, name)] = made.icons?.[name] ?? iconOf(name);
  }
  relatedTabs(capabilities, blocks, pages);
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
  const search = navigation.map((n) => n.page.split('.')).filter(([id, name]) => name && blocks[id].records && !blocks[id].pages[name].part).map((p) => p.join('.')).filter((key) => !nameless.has(key));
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
