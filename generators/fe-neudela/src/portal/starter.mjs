// starter.mjs — a first layout for a portal nobody has arranged yet: a menu by component, an Overview that begins
// with what somebody has to do, then figures of what the application is about, and a tab for what refers to a record.
// It is written once, and belongs to the developer from then on.
import { yamlLiteral } from '../yamlLiteral.mjs';
import { PORTAL_LAYOUT_VERSION, portalNames } from './layout.mjs';
import { mergedApp } from './merge.mjs';
import { SCREEN_FILES, screensOf } from './parts.mjs';
import { PORTAL_WORDS } from './words.mjs';

const HEADER = `# Susunan tampilan portal (${PORTAL_LAYOUT_VERSION}). File ini milik developer: generator tidak menimpanya.
# Nama yang boleh dipakai ada di spec/layout.names.json; nama yang salah menggagalkan dev dan build.
# Isinya seperti layout app biasa, dengan nama halaman <component>.<resource> dan blok beranda tambahan:
#   tasks        yang menunggu keputusan pengguna
#   attention    proses yang perlu ditangani
#   todo         record yang perlu dikerjakan: page, where, due
#   low          record di bawah batasnya sendiri: page, of, least
#   metric       angka, dengan date dan days dibandingkan periode sebelumnya
#   trend, breakdown, ranking     grafik; angkanya dihitung service
`;

export function starterPortalLayout(spec) {
  const { app } = spec;
  const P = PORTAL_WORDS[app.meta.uiLang];
  const names = portalNames(spec, mergedApp(spec));
  const pageOf = (key) => { const [id, name] = key.split('.'); return app.components[id].pages[name]; };
  const keys = Object.keys(names.pages);
  const hidden = keys.filter((key) => pageOf(key).part);
  const people = app.identity?.component;
  const own = (id) => keys.filter((key) => key.startsWith(`${id}.`) && !hidden.includes(key));
  const screens = new Set([...screensOf(spec), ...app.navigation.filter((n) => !(n.page in SCREEN_FILES))].map((n) => n.page));
  const here = (...pages) => pages.filter((p) => screens.has(p));

  // components with one page share a group; one with several has its own
  const others = Object.entries(app.components).filter(([id, c]) => c.pages && id !== people);
  const single = others.filter(([id]) => own(id).length === 1);
  const groups = [
    { pages: here('home', 'task', 'search') },
    ...(single.length ? [{ group: app.brand.title, pages: single.flatMap(([id]) => own(id)) }] : []),
    ...others.filter(([id]) => own(id).length > 1).map(([id, c]) => ({ group: c.title, pages: own(id) })),
    { group: P.groups.work, pages: here('run', 'flow') },
    ...(people ? [{ group: P.groups.people, pages: own(people) }] : []),
    { pages: here('menu') },
  ].filter((g) => g.pages.length);

  const statusOf = (key) => pageOf(key).config.status;
  const pages = Object.fromEntries(keys.map((key) => {
    const { config } = pageOf(key);
    const [id] = key.split('.');
    const related = (config.related ?? []).filter((r) => !(config.matrix && r.page === config.matrix)).slice(0, 6);
    const full = (page) => (page.includes('.') ? page : `${id}.${page}`);
    const latest = names.pages[key].dates.find((d) => names.pages[key].sorts.includes(d) && /creat|occurred|billDate/i.test(d));
    return [key, {
      ...(statusOf(key) ? { statusField: statusOf(key) } : {}),
      ...(latest ? { list: { sort: `-${latest}` } } : {}),
      ...(related.length ? { detail: { related: related.map((r) => ({ page: full(r.page), ...(related.filter((x) => x.page === r.page).length > 1 ? { by: r.by, label: r.label } : {}) })) } } : {}),
    }];
  }).filter(([, page]) => Object.keys(page).length));

  // what goes through steps is what the application is about
  const main = keys.filter((key) => !hidden.includes(key) && pageOf(key).config.actions && names.pages[key].dates.length && !key.startsWith(`${people}.`)).slice(0, 2);
  const figures = main.flatMap((key) => {
    const { amounts = [], dates } = names.pages[key];
    const date = dates.find((d) => /creat|billDate/i.test(d)) ?? dates[0];
    const { title, noun } = { title: pageOf(key).config.list.title, noun: key };
    return [{ block: 'metric', page: noun, date, days: 30 }, ...(amounts[0] && !amounts[0].includes('.') ? [{ block: 'metric', page: noun, title, sum: amounts[0], date, days: 30 }] : [])];
  }).slice(0, 4);
  const [first] = main;
  const date = first && (names.pages[first].dates.find((d) => /creat|billDate/i.test(d)) ?? names.pages[first].dates[0]);
  const rows = [
    ...(app.flow ? [[{ span: { base: 12, lg: 7 }, blocks: [{ block: 'tasks' }] }, { span: { base: 12, lg: 5 }, blocks: [{ block: 'attention' }] }]] : []),
    ...(figures.length ? [figures.map((b) => ({ span: { base: 12, md: 6, lg: 12 / figures.length }, blocks: [b] }))] : []),
    ...(first ? [[
      { span: { base: 12, lg: 8 }, blocks: [{ block: 'trend', page: first, by: date, chart: 'columns', total: true }] },
      ...(statusOf(first) ? [{ span: { base: 12, lg: 4 }, blocks: [{ block: 'breakdown', page: first, by: statusOf(first), chart: 'donut' }] }] : []),
    ]] : []),
  ];
  const fallback = keys.filter((key) => !hidden.includes(key)).slice(0, 4);
  const layout = {
    apiVersion: PORTAL_LAYOUT_VERSION,
    kind: 'FrontendLayout',
    theme: { preset: 'forest' },
    shell: { navigation: 'left', menu: groups, ...(hidden.length ? { hidden } : {}), aboutApi: false },
    defaults: { form: { mode: 'auto', afterCreate: 'record' } },
    pages: {
      home: { rows: rows.length ? rows : [fallback.map((page) => ({ span: { base: 12, md: 6, lg: 3 }, blocks: [{ block: 'metric', page }] }))] },
      ...pages,
    },
  };
  return `${HEADER}${yamlLiteral(layout)}`;
}
