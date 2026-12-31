// files.mjs — every file of a portal, from its spec: the files every app has (template/files, with the joints of
// joints.mjs), those only a portal has (template/parts/portal, and parts/flow when it has processes), and what
// depends on the spec. Pure and deterministic, like emitApp: the same spec gives the same bytes, and nothing is
// written here.
import {
  configTs, envExample, exposeTsx, gitignore, iconsTs, indexHtml, packageJson, packageLock, pageIndexTsx, pagesTs, remark, resourcePages, schemaText, summaryTs, themeCss, themeJs, themeKey, typesIndex, typesTs,
} from '../emitApp.mjs';
import { fixedFiles, readFixed } from '../scaffold.mjs';
import { ICONS } from '../validate.mjs';
import { code, quote, tsLiteral } from '../tsLiteral.mjs';
import { JOINTS, joined } from './joints.mjs';
import { PORTAL_LAYOUT_VERSION, portalLayoutSchema, portalNames } from './layout.mjs';
import { doesTs } from './doors.mjs';
import { flowsTs } from './flows.mjs';
import { mergedApp } from './merge.mjs';
import { mockFiles } from './mock.mjs';
import { keyOf } from './names.mjs';
import { SCREEN_FILES, partsOf, screensOf } from './parts.mjs';
import { processedBy, processesTs } from './processes.mjs';
import { starterPortalLayout } from './starter.mjs';

/** The app is served by the entry of the application, so there is no web server of its own to set up. */
const NOT_HERE = /^(deploy|mock\/seed)/;

const sorted = (list) => [...new Set(list)].sort((a, b) => a.localeCompare(b));

// ── what the app knows of its components ──

function componentsTs(spec, flows) {
  const { app } = spec;
  const components = Object.fromEntries(Object.entries(app.components).map(([id, c]) => [id, {
    title: c.title,
    basePath: c.api.basePath,
    probe: c.services?.[0]?.path ?? '/engine',
    ...(id === app.flow?.component ? { engine: true } : {}),
  }]));
  const resources = Object.fromEntries(Object.entries(app.components).flatMap(([id, c]) => Object.entries(c.pages ?? {}).map(([name, { config }]) => [keyOf(id, name), { noun: config.list.card.noun[0], page: keyOf(id, name) }])));
  // a step can need another right than one named after it, on another collection even: cancelling makes a cancellation
  const rights = Object.entries(app.components).flatMap(([id, c]) => Object.entries(c.records ?? {}).flatMap(([name, r]) => {
    const collection = `${c.api.basePath}${c.services.find((s) => s.name === c.pages[name].service).path}`;
    return [...Object.entries(r.steps ?? {}), ...(r.create ? [['create', r.create]] : [])].flatMap(([action, { right }]) => {
      const [, other, wanted] = (right ?? '').split(':');
      const needs = `${c.api.basePath}/${other}`;
      return !right || (needs === collection && wanted === action) ? [] : [{ path: collection, action, needs, right: wanted }];
    });
  }));
  const refusals = Object.assign({}, ...Object.values(app.components).map((c) => c.refusals ?? {}).reverse());
  return `// The components of this application, and what its amounts are in: from its solution.yaml.
export interface Component {
  /** What people call it. */
  title: string;
  /** Where it answers. */
  basePath: string;
  /** What it is asked to find out whether it answers again. */
  probe: string;
  /** It runs the processes. */
  engine?: true;
}
export const COMPONENTS: Record<string, Component> = ${tsLiteral(components, 0, 'export const COMPONENTS: Record<string, Component> = '.length)};

/** The component people sign in to, and the one with the processes; null = there is none. */
export const PEOPLE: string | null = ${app.identity ? quote(app.identity.component) : 'null'};
export const FLOW: string | null = ${app.flow ? quote(app.flow.component) : 'null'};
${app.flow ? `\n/** The kinds of records processes are about: their pages have a line and a tab of them. */\nexport const PROCESSED: string[] = ${tsLiteral(processedBy(spec, flows), 0, 'export const PROCESSED: string[] = '.length)};\n` : ''}
/** Of an amount that names no currency, a quantity that names no unit, and of every hour. */
export const CURRENCY = ${quote(app.meta.currency)};
export const UNIT = ${quote(app.meta.unit)};
export const TIME_ZONE = ${quote(app.meta.timeZone)};

/** What a record is called, and its page: for whatever names it as \`order.productOrder\`. */
export const RESOURCES: Record<string, { noun: string; page: string }> = ${tsLiteral(resources, 0, 'export const RESOURCES: Record<string, { noun: string; page: string }> = '.length)};

/** Actions of a page that need another right than the one of their name: of the collection at \`needs\`. */
export const RIGHTS: { path: string; action: string; needs: string; right: string }[] = ${tsLiteral(rights, 0, 'export const RIGHTS: { path: string; action: string; needs: string; right: string }[] = '.length)};

/** Why a component refuses something, by the word it gives for it. */
export const REFUSALS: Record<string, string> = ${tsLiteral(refusals, 0, 'export const REFUSALS: Record<string, string> = '.length)};
`;
}

/** What a step needs is with the rights (src/portal/components.ts), not with how it is sent. */
const withoutRight = ({ right: _right, ...request }) => request;
const withoutRights = ({ create, steps, ...records }) => ({ ...records, ...(create ? { create: withoutRight(create) } : {}), ...(steps ? { steps: Object.fromEntries(Object.entries(steps).map(([name, s]) => [name, withoutRight(s)])) } : {}) });

/** How the records of each page are kept, for the services of the app and for its mock API. */
function recordsTs(spec) {
  const all = Object.fromEntries(Object.entries(spec.app.components).flatMap(([id, c]) => Object.entries(c.records ?? {}).map(([name, { filters: _filters, ...records }]) => [`${id}.${name}`, withoutRights(records)])));
  return `// How the attributes the pages show are kept in the records of each API: from the capabilities of the components.
import type { Collection } from '../portal/shape';

export const RECORDS: Record<string, Omit<Collection, 'component' | 'path'>> = ${tsLiteral(all, 0, 'export const RECORDS: Record<string, Omit<Collection, \'component\' | \'path\'>> = '.length)};
`;
}

function servicesTs(spec, merged) {
  const { services } = merged.app;
  const types = sorted(services.flatMap((s) => [s.type, s.create, s.update].filter(Boolean)));
  const lines = [
    '// The collections of every component, as the pages use them (src/portal/service.ts).',
    "import { portalService } from '../portal/service';",
    `import type { ${types.join(', ')} } from '../types';`,
    "import { RECORDS } from './records';",
    '',
  ];
  for (const [id, c] of Object.entries(spec.app.components)) {
    for (const [name, page] of Object.entries(c.pages ?? {})) {
      const at = `${c.api.basePath}${c.services.find((s) => s.name === page.service).path}`;
      const s = services.find((x) => x.path === at);
      const generics = [s.type, s.create ?? 'never', ...(s.update ? [s.update] : [])].join(', ');
      lines.push(`export const ${s.name} = portalService<${s.create || s.update ? generics : s.type}>({ component: ${quote(id)}, path: ${quote(at)}${c.records?.[name] ? `, ...RECORDS[${quote(keyOf(id, name))}]` : ''} });`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/** The attributes an expression reads. */
function readBy(expr) {
  return Object.entries(expr ?? {}).flatMap(([key, value]) => {
    if (key === 'parts') return value.flatMap((p) => readBy(p.expr));
    if (key === 'pick' || key === 'span') return value.map((p) => p.split('.')[0]);
    return ['path', 'dateTime', 'day', 'money', 'amount', 'unit', 'oneOf', 'yesNo', 'number'].includes(key) && typeof value === 'string' ? [value.split('.')[0]] : [];
  });
}

/** What a page is searched for and shown by where only a line of it is seen: a picker, and the search over everything. */
function sourceOf(spec, merged, key) {
  const [id, name] = key.split('.');
  const component = spec.app.components[id];
  const { config } = component.pages[name];
  const { list, detail } = config;
  const shape = component.records?.[name]?.shape;
  const title = detail.header.titleFrom ?? { path: detail.header.title };
  // what tells two of the same name apart: what it costs and what it belongs to; of a number, what it is about
  const amount = shape && Object.entries(shape).find(([, a]) => a.kind === 'money');
  const relation = shape && Object.entries(shape).find(([, a]) => a.kind === 'reference' && a.to);
  const own = Object.values(component.lookups).find((l) => l.to.length === 1 && keyOf(id, l.to[0]) === key && l.detail);
  const numbered = shape && (shape[detail.header.title]?.at === 'id' || /(No|Number|number)$/.test(detail.header.title));
  // a record of a domain definition that the service numbers itself: what somebody wrote that it is about
  const fields = (!shape && title.path && config.form?.fields) || [];
  const subject = !fields.some((f) => f.name === title.path) && (fields.find((f) => ['text', 'textarea'].includes(f.kind) && f.required) ?? fields.find((f) => f.kind === 'text'));
  const says = [
    ...(subject ? [{ path: subject.name }] : []),
    ...(amount && !numbered && !detail.header.titleFrom ? [{ money: amount[0], unit: `${amount[0]}Unit` }] : []),
    ...(relation && !readBy(title).includes(relation[0]) ? [{ pick: [`${relation[0]}.name`] }] : []),
  ];
  // what it costs can be with a record of its own that it refers to: that is looked up as well
  const priced = !amount && !numbered && Object.entries(shape ?? {}).flatMap(([attribute, a]) => {
    // a list of nothing but such records is about the thing itself; another reference is about something else
    const [[row, reference], ...others] = a.kind === 'list' ? Object.entries(a.of) : [[]];
    const [to, ...more] = Object.keys(reference?.kind === 'reference' ? reference.to ?? {} : {});
    if (!to || to === key || others.length || more.length) return [];
    const [c, r] = to.split('.');
    const [money] = Object.entries(spec.app.components[c]?.records?.[r]?.shape ?? {}).find(([, x]) => x.kind === 'money') ?? [];
    return money ? [{ by: `${attribute}.${row}`, path: code(`${merged.app.pages[to].service}.path`), list: code(`${merged.app.pages[to].service}.list`), money }] : [];
  })[0];
  const detailExpr = own ? { path: own.detail } : says.length > 1 ? { parts: says.map((expr) => ({ expr })), sep: ' · ' } : says[0];
  return {
    page: key,
    title: list.card.noun[0].charAt(0).toUpperCase() + list.card.noun[0].slice(1),
    list: code(`${merged.app.pages[key].service}.list`),
    name: title,
    ...(detailExpr ? { detail: detailExpr } : {}),
    ...(priced ? { priced } : {}),
    fields: [...new Set(['id', ...readBy(title), ...readBy(detailExpr), ...(priced ? [priced.by.split('.')[0]] : [])])],
    searched: [list.card.searchParam].flat(),
    ...((date) => (date ? { date } : {}))(list.columns.find((c) => c.render === 'datetime-stack' && c.sortable)?.key),
  };
}

function lookupsTs(spec, merged) {
  const { app } = spec;
  const lookups = Object.entries(app.components).flatMap(([id, c]) => Object.entries(c.lookups ?? {}).map(([name, l]) => [`${id}.${name}`, { ...l, to: l.to.map((t) => keyOf(id, t)) }]));
  const pages = sorted(Object.entries(app.components).flatMap(([id, c]) => Object.keys(c.pages ?? {}).map((name) => keyOf(id, name))));
  const sources = Object.fromEntries(pages.map((key) => [key, sourceOf(spec, merged, key)]));
  const services = sorted(pages.map((key) => merged.app.pages[key].service));
  const value = Object.fromEntries(lookups.map(([key, { to, noun, labelFields = ['name'], detail, where }]) => [key, {
    noun, service: app.components[to[0].split('.')[0]].title, own: true, path: merged.app.lookups.items[key].path, limit: 20, labelFields, ...(detail === undefined ? {} : { detail }), ...(where ? { where } : {}),
    sources: to.map((t) => code(`SOURCES[${quote(t)}]`)),
  }]));
  return `// What can be chosen from in a form, each searched in the component that keeps it (src/portal/lookups.ts).
import { searchPortal } from '../portal/lookups';
import type { PortalLookup, Source } from '../portal/lookups';
import type { LookupConfig, LookupMore } from '../service/lookupService';
import { ${services.join(', ')} } from './services';

/** Records as a line: in a picker, and in the search over everything. */
export const SOURCES: Record<string, Source> = ${tsLiteral(sources, 0, 'export const SOURCES: Record<string, Source> = '.length)};

/** The pages the search looks in, in this order. */
export const SEARCHED: string[] = ${tsLiteral(app.search ?? [], 0, 'export const SEARCHED: string[] = '.length, 120)};

const CHOICES: Record<string, PortalLookup> = ${tsLiteral(value, 0, 'const CHOICES: Record<string, PortalLookup> = '.length)};
export const LOOKUPS: Record<string, LookupConfig> = CHOICES;

export const LOOKUP_ENV: Record<string, string> = {};
export const LOOKUP_REFS: Record<string, string> = ${tsLiteral(Object.fromEntries(lookups.map(([key]) => [key, merged.app.lookups.items[key].ref])), 0, 'export const LOOKUP_REFS: Record<string, string> = '.length)};

/** Stable search functions, one per lookup (the form keeps one state per key). */
export const LOOKUP_FNS = Object.fromEntries(
  Object.entries(CHOICES).map(([key, config]) => [key, (query: string, signal?: AbortSignal, more?: LookupMore) => searchPortal(config, query, signal, more)]),
);
`;
}

// ── the shell ──

function shellTsx(spec, merged, files) {
  const { app } = spec;
  const screens = screensOf(spec, files);
  const items = app.navigation.filter((n) => !(n.page in SCREEN_FILES) || screens.includes(n));
  const fileOf = (n) => merged.app.pages[n.page]?.expose?.file;
  const taken = new Set(items.map(fileOf));
  const iconName = (icon) => (taken.has(icon) ? `${icon}Icon` : icon);
  const counted = files.has('src/portal/tasks/TaskCount.tsx');
  const icons = sorted(items.map((n) => n.icon));
  const imports = items.filter((n) => n.page.includes('.')).map((n) => `import ${fileOf(n)} from '../exposes/${fileOf(n)}';`);
  const component = (n) => (n.page === 'home' ? 'OverviewPage' : SCREEN_FILES[n.page]?.[0] ?? fileOf(n));
  const icon = (n) => { const own = `<${iconName(n.icon)} size={18} />`; return n.page === 'task' && counted ? `<TaskCount>${own}</TaskCount>` : own; };
  const lazy = screens.map((n) => `const ${SCREEN_FILES[n.page][0]} = createProtectedPage(() => import(${quote(SCREEN_FILES[n.page][1])}), { pageName: ${quote(SCREEN_FILES[n.page][0])} });`);
  return `// Shell of this portal: brand, theme storage key and everything the menu can lead to (in order).
import type { ComponentType, ReactNode } from 'react';
import { ${icons.map((i) => (iconName(i) === i ? i : `${i} as ${iconName(i)}`)).join(', ')} } from 'lucide-react';
import { createProtectedPage } from '../federation/createProtectedPage';
import OverviewPage from '../pages/overview';
${counted && screens.some((n) => n.page === 'task') ? "import TaskCount from '../portal/tasks/TaskCount';\n" : ''}${imports.join('\n')}

export interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
  page: ComponentType;
}

export const BRAND = ${tsLiteral(app.brand, 0, 'export const BRAND = '.length, 1)};

export const THEME_STORAGE_KEY = ${quote(themeKey(merged))};

${lazy.join('\n')}

export const NAV_ITEMS: NavItem[] = [
${items.map((n) => `  { path: ${quote(n.path)}, label: ${quote(n.label)}, icon: ${icon(n)}, page: ${component(n)} },`).join('\n')}
];
`;
}

/** The pages of the records, and the two of the processes: only whoever may read those has a way to them. */
function portalPagesTs(spec, merged, files) {
  const own = pagesTs(merged);
  const screens = screensOf(spec, files).filter((n) => ['run', 'flow'].includes(n.page));
  if (!screens.length) return own;
  const base = spec.app.components[spec.app.flow.component].api.basePath;
  const entries = Object.fromEntries(screens.map((n) => [`${spec.app.flow.component}.${n.page}`, {
    path: n.path, label: n.label, noun: [n.label.toLowerCase(), n.label.toLowerCase()], service: { path: `${base}/${n.page}`, list: code(`(params, signal) => apiGetList(${quote(`${base}/${n.page}`)}, params, signal)`) }, title: 'title', labels: {}, options: {},
  }]));
  return `${own.replace("import type { PageInfo } from '../pages/overview/records';\n", "import type { PageInfo } from '../pages/overview/records';\nimport { apiGetList } from '../service/api';\n")}
// what the processes are looked at in is not made from records, but has a right of its own
Object.assign(PAGES, ${tsLiteral(entries, 0, 'Object.assign(PAGES, '.length)} satisfies Record<string, PageInfo>);
`;
}

/** Icons a figure of the Overview can have without the app being generated again; a layout adds its own. */
const FIGURE_ICONS = ['Activity', 'Banknote', 'Boxes', 'CalendarClock', 'ChartLine', 'CircleAlert', 'CircleCheck', 'ClipboardList', 'Clock3', 'Coins', 'FileText', 'HandCoins', 'Inbox', 'Package', 'Percent', 'ReceiptText', 'ShoppingBag', 'ShoppingCart', 'Star', 'Target', 'TrendingUp', 'Truck', 'Users', 'Wallet', 'Warehouse'];
function figureIcons(layout) {
  const named = [...layout.matchAll(/\bicon:\s*"?([A-Z][A-Za-z0-9]*)/g)].map(([, icon]) => icon).filter((icon) => ICONS.has(icon));
  const all = sorted([...FIGURE_ICONS, ...named]);
  return `import type { LucideIcon } from 'lucide-react';
import {
${all.map((n) => `  ${n} as ${n}Figure,`).join('\n')}
} from 'lucide-react';

/** For the figures of the Overview (\`icon\` of a metric). */
export const FIGURE_ICONS: Record<string, LucideIcon> = {
${all.map((n) => `  ${n}: ${n}Figure,`).join('\n')}
};
`;
}

function envTs(spec, merged) {
  const { api, meta } = merged.app;
  return `// Every service of a portal has its whole address, so there is nothing to put in front of it.
export const TMF_BASE = '';
/** The language of the app. */
export const LANG: 'en' | 'id' = ${quote(meta.uiLang)};
/** Where one signs in with a password; null = that happens at the gateway in front of the app. */
export const SESSION: string | null = ${api.session ? quote(api.session) : 'null'};
/** Where the service says who the user is and what they may do everywhere; null = it does not. */
export const ACCESS: string | null = ${api.access ? quote(api.access) : 'null'};
`;
}

/** The first segments every request to a component begins with: what the dev server passes on. */
const prefixes = (spec) => sorted([...(Object.values(spec.app.components).some((c) => Object.values(c.records ?? {}).some((r) => r.create?.door)) ? ['/bff'] : []), ...Object.values(spec.app.components).map((c) => `/${c.api.basePath.split('/')[1]}`)]);

/** What the app of its own calls a page of a component that has one: `procurement/PurchaseOrder`. */
function remoteOf(spec, key) {
  const [id, name] = key.split('.');
  const { remote } = spec.app.components[id];
  return remote && `${id}/${remote.pages?.[name] ?? name.charAt(0).toUpperCase() + name.slice(1)}`;
}
const remotesOf = (spec) => Object.entries(spec.app.components).filter(([, c]) => c.remote);

function remoteIndexTsx(spec, key, page) {
  return `import { remotePage } from '../../portal/remote';

// ${remark(page.comment.split(':')[0])}: from the app of its own that this component has. Its list for the tabs of other pages is config.ts.
export default remotePage(${quote(key.split('.')[0])}, () => import(${quote(remoteOf(spec, key))}));
`;
}

/** The apps whose pages are shown here; react and neudela are those of the portal. */
function federationOf(spec) {
  const remotes = remotesOf(spec);
  if (!remotes.length) return '';
  const { federation: { shared }, stack } = spec.template;
  return `
      federation({
        name: ${quote(`${spec.app.meta.name.replace(/[^A-Za-z0-9]+/g, '_')}`)},
        remotes: {
${remotes.map(([id, { remote }]) => `          ${id}: { type: 'module', name: ${quote(id)}, entry: ${quote(remote.entry)} },`).join('\n')}
        },
        shared: {
${shared.map((pkg) => `          ${/^[a-z]+$/.test(pkg) ? pkg : quote(pkg)}: { singleton: true, requiredVersion: ${quote(stack.dependencies[pkg])} },`).join('\n')}
        },
        dts: false,
      }),`;
}

/** The modules of other apps, for the type check. */
const remotesTs = (spec, merged) => `// The pages that come from apps of their own (portal.remotes of solution.yaml).
${resourcePages(merged).map(([key]) => remoteOf(spec, key)).filter(Boolean).map((name) => `declare module ${quote(name)} {
  const Page: import('react').ComponentType<{ host?: import('../federation/host').Host }>;
  export default Page;
}
`).join('')}`;

function viteConfig(spec, files) {
  const { environment, flow } = spec.app;
  const flowMock = !!flow && files.has('mock/flow.ts') && files.has('mock/flows.ts');
  const runs = !!flow && files.has('mock/runs.ts');
  const doors = files.has('mock/does.ts');
  const seeded = runs && files.has('mock/processes.ts');
  return `import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
${remotesOf(spec).length ? "import { federation } from '@module-federation/vite';\n" : ''}${doors ? "import { DOORS } from './mock/does.ts';\nimport { doorsMock } from './mock/doors.ts';\n" : ''}${flowMock ? "import { flowMock } from './mock/flow.ts';\nimport { FLOWS } from './mock/flows.ts';\n" : ''}import { mockApi } from './mock/mockApi.ts';
import { portalGuard, unknownAddress } from './mock/portal.ts';
${seeded ? "import { PROCESSES } from './mock/processes.ts';\n" : ''}${runs ? "import { runsMock } from './mock/runs.ts';\n" : ''}import { MOCK } from './mock/seed.ts';
import { layoutYaml } from './tools/layoutYaml.ts';

// One app over all components of the application, served by its entry.
//
// \`npm run dev\`      → requests to every component go to that entry (API_PROXY_TARGET).
// \`npm run dev:mock\` → nothing else is needed: every component answers from memory (data: mock/seed.ts).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const useMock = mode === 'mock';
  const target = env.API_PROXY_TARGET || ${quote(environment.apiProxyTargetDefault)};${runs ? `\n  const runs = useMock ? runsMock(MOCK${seeded ? ', PROCESSES' : ''}) : null;` : ''}

  return {
    // where the app lives on its host, with a slash at both ends
    base: env.BASE_PATH || '/',
    plugins: [
      react(),
      layoutYaml(),${federationOf(spec)}
      // in this order: who asks and whether they may, the components, the processes, and last what nobody knows
      ...(useMock ? [portalGuard(MOCK${runs ? ', runs!' : ''}), ${doors ? 'doorsMock(MOCK, DOORS), ' : ''}...MOCK.components.map(mockApi)${flowMock ? `, flowMock(${runs ? '{ ...FLOWS, runs: runs?.count }' : 'FLOWS'})` : ''}${runs ? ', runs!' : ''}, unknownAddress(MOCK)] : []),
    ],
    build: { target: '${remotesOf(spec).length ? 'esnext' : 'es2022'}' },
    server: {
      host: '127.0.0.1',
      port: Number(env.PORT) || ${environment.port},
      strictPort: true,
      proxy: useMock
        ? undefined
        : Object.fromEntries([${prefixes(spec).map(quote).join(', ')}].map((prefix) => [prefix, {
            target,
            // as the browser sent it: the service compares Host with the page a request comes from
            changeOrigin: false,
          }])),
    },
    preview: { host: '127.0.0.1', port: Number(env.PORT) || ${environment.port}, strictPort: true },
  };
});
`;
}

const LAYOUT_LINE = '# yaml-language-server: $schema=./layout.schema.json\n';

/**
 * Every file of the portal. `layout` = the text of its layout file; `examples` = records for its mock API, by page,
 * in the names of the pages (specs/solutions/<name>/examples.yaml); `flows` = { capabilities, documents }: what the
 * components can do, and the flow files of the application; `doors` = what its front door does itself (bff/v1).
 */
export function portalFiles(spec, { layout = starterPortalLayout(spec), examples = {}, flows, doors } = {}) {
  const merged = mergedApp(spec);
  const files = new Map();
  const put = (at, content) => files.set(at, content);
  for (const rel of fixedFiles()) if (!NOT_HERE.test(rel)) put(rel, joined(rel, readFixed(rel)));
  for (const file of Object.keys(JOINTS)) if (!files.has(file)) throw new Error(`portal joints: there is no template/files/${file} any more`);
  for (const [rel, content] of partsOf(spec)) put(rel, content);
  if (flows && files.has('mock/flow.ts')) put('mock/flows.ts', flowsTs(spec, flows));
  const does = flows && doesTs(spec, doors, flows.capabilities);
  if (does) put('mock/does.ts', does);
  if (flows && files.has('mock/runs.ts')) put('mock/processes.ts', processesTs(spec, flows));

  put('package.json', packageJson(merged));
  put('package-lock.json', packageLock(merged));
  put('index.html', indexHtml(merged));
  put('public/theme.js', themeJs(merged));
  put('vite.config.ts', viteConfig(spec, files));
  put('.env.example', envExample({ app: { environment: spec.app.environment } }));
  put('.env.mock', '# Loaded by `npm run dev:mock` (vite --mode mock): every component answers from memory (mock/).\n');
  put('.gitignore', gitignore(merged));
  put('src/app/env.ts', envTs(spec, merged));
  put('src/app/records.ts', recordsTs(spec));
  put('src/app/services.ts', servicesTs(spec, merged));
  put('src/app/lookups.ts', lookupsTs(spec, merged));
  put('src/app/icons.ts', `${iconsTs(merged)}\n${figureIcons(layout)}`);
  if (remotesOf(spec).length) put('src/app/remotes.d.ts', remotesTs(spec, merged));
  put('src/app/shell.tsx', shellTsx(spec, merged, files));
  put('src/app/summary.ts', summaryTs(merged));
  put('src/app/pages.ts', portalPagesTs(spec, merged, files));
  put('src/app/theme.css', themeCss(merged));
  put('src/portal/components.ts', componentsTs(spec, flows));
  for (const [key, page] of resourcePages(merged)) {
    put(`src/pages/${page.dir}/config.ts`, configTs(merged, key, page));
    put(`src/pages/${page.dir}/index.tsx`, remoteOf(spec, key) ? remoteIndexTsx(spec, key, page) : pageIndexTsx(key, page));
    put(`src/exposes/${page.expose.file}.tsx`, exposeTsx(page));
  }
  put('src/types/portal.ts', typesTs(merged));
  put('src/types/index.ts', typesIndex(merged));
  for (const [rel, content] of mockFiles(spec, { examples })) put(rel, content);
  // the menu and the rights of a layout: only what this portal has
  const names = portalNames(spec, merged);
  const screens = new Set(screensOf(spec, files).map((n) => n.page));
  for (const page of Object.keys(SCREEN_FILES)) if (!screens.has(page)) delete names.menu[page];
  put('spec/layout.yaml', layout.startsWith(LAYOUT_LINE.trimEnd()) ? layout : `${LAYOUT_LINE}${layout}`);
  put('spec/layout.names.json', `${JSON.stringify(names, null, 2)}\n`);
  put('spec/layout.schema.json', schemaText(portalLayoutSchema(names)));
  return new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)));
}

export { PORTAL_LAYOUT_VERSION };
