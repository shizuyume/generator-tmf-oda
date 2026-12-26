// layout.mjs — spec/layout.yaml of a generated app (neudela-layout/v1): how its menu, lists, forms
// and record pages are arranged. The layout only names what the neudela-fe/v1 spec defines, so the
// spec can be regenerated without touching it.
//
//   layoutNames(spec)      the names a layout may use (spec/layout.names.json of the app)
//   layoutFile(text)       the text as spec/layout.yaml of an app
//   starterLayout(spec)    a first layout from fe-neudela/registry/layout-groups.yaml
//   checkLayoutText(...)   schema + names, with the checker the app itself runs
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import yaml from 'js-yaml';
import { checkLayout } from '../template/files/tools/checkLayout.mjs';
import { domainStarter } from './domainLayout.mjs';
import { containerFor } from '../template/files/tools/formSize.mjs';
import { builtinTemplate } from './loadSpec.mjs';
import { yamlLiteral } from './yamlLiteral.mjs';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const RULES = yaml.load(fs.readFileSync(path.join(here, '..', 'registry', 'layout-groups.yaml'), 'utf8'));

const matches = (rule, name) => rule.match.some((m) => name.toLowerCase().includes(m));

/** Menu icon of a page, by its name. */
export const pageIcon = (name) => (RULES.icons.rules.find((r) => matches(r, name))?.icon ?? RULES.icons.default);

/** `<spec>.yaml` → `<spec>.layout.yaml`, the layout fe-gen picks up next to a spec. */
export const layoutPathFor = (specPath) => specPath.replace(/\.ya?ml$/i, '') + '.layout.yaml';

/** In an app the layout sits next to its schema, which an editor uses to complete and check it. */
const SCHEMA_LINE = '# yaml-language-server: $schema=./layout.schema.json\n';
export const layoutFile = (text) => (text.startsWith(SCHEMA_LINE.trimEnd()) ? text : `${SCHEMA_LINE}${text}`);

const HEADER = `# Susunan tampilan app (neudela-layout/v1). File ini milik developer: generator tidak menimpanya.
# Nama yang boleh dipakai ada di spec/layout.names.json; nama yang salah menggagalkan dev dan build.
#
#   theme              preset (neudela | ocean | forest | mono), primary (warna, "#2563eb"), neutral,
#                      radius, density, font, components, tokens
#   shell.navigation   left | top
#   shell.aboutApi     false = tanpa halaman "About this API" (untuk developer) di akhir menu
#   shell.account      signOut: alamat keluar milik gateway SSO; menampilkan nama pengguna di kanan atas
#   shell.hidden       halaman tanpa menu; alamatnya tetap berlaku
#   home.rows          halaman Overview: metric, breakdown, recent, links, text, custom
#   list               columns, filters, view (table | cards), pageSize, sort
#   form.mode          auto (dialog, atau halaman sendiri bila isiannya banyak) | dialog | page
#   form.size          lebar dialog: auto (mengikuti isinya) | sm | md | lg
#   form.navigation    scroll | tabs | steps
#   form.afterCreate   record | list: yang tampil setelah record dibuat
#   form.sections      field per section; span 1-12 atau { base, md, lg }, tanpa span = lebar penuh
#   form.rows          section dalam baris dan kolom, pengganti sections
#   form.unplaced      append (section "Other") | error, untuk field yang belum ditempatkan
#   form.controls      per field: control, label, hint, placeholder, default, options, optionsFrom
#   form.rules         per field: required, minLength, maxLength, pattern + message, min, max,
#                      notBefore, order, uniqueBy, unique (warning | error)
#   detail.template    main-aside | aside-main | stacked, dengan areas: top / main / aside
#   detail.related     halaman lain yang merujuk record ini, sebagai tab: page, by, label, columns, first
#   detail.rows        blok dalam baris dan kolom, pengganti template dan areas: stats, key-value,
#                      entity-rows, collection, timeline, text, custom
#   result.template    hasil pekerjaan yang diisi, di layar lebar: main-aside | aside-main | stacked
#   showWhen           syarat tampil untuk section, field, dan blok detail
`;

/** The look of a new app. */
const PRESET = 'forest';

/** The layout of an app nobody arranged: the template's own ways. */
export const DEFAULT_LAYOUT = `${HEADER}apiVersion: neudela-layout/v1
kind: FrontendLayout
theme: { preset: ${PRESET} }
shell: { navigation: left }
defaults: { form: { mode: auto, afterCreate: list } }
`;

const resourcePages = (spec) => Object.entries(spec.app.pages).filter(([, p]) => p.kind === 'resource');
const fieldRequired = (f) => !!(f.required || f.section?.required);

const INPUT_KINDS = { repeatable: 'list', value: 'text' };

/** Every field of a form by its path, those inside objects and lists too. */
const inputsOf = (fields, prefix = '') => fields.flatMap((f) => {
  const path = `${prefix}${f.name}`;
  return [[path, f], ...inputsOf(f.fields ?? f.item?.fields ?? [], `${path}.`)];
});

function formNames(form) {
  const inputs = inputsOf(form.fields);
  return {
    fields: Object.fromEntries(form.fields.map((f) => [f.name, fieldRequired(f)])),
    inputs: Object.fromEntries(inputs.map(([path, f]) => [path, INPUT_KINDS[f.kind] ?? f.kind])),
    limits: Object.fromEntries(inputs.filter(([, f]) => f.maxLength).map(([path, f]) => [path, f.maxLength])),
    ...numbersOf(inputs),
  };
}

/** What a scale (`control: rating`) needs to know of the numbers. */
function numbersOf(inputs) {
  const known = inputs.filter(([, f]) => f.kind === 'number').flatMap(([path, { integer, min, max }]) => {
    const about = drop({ whole: integer || undefined, min, max });
    return about ? [[path, about]] : [];
  });
  return known.length ? { numbers: Object.fromEntries(known) } : {};
}

const columnsOf = ({ columns, optionalColumns = [] }) => [...columns, ...optionalColumns];
/** The attributes the record page can show. */
const factsOf = (detail) => (detail ? [...detail.overview.main, ...detail.overview.aside] : []).flatMap((b) => (b.block === 'key-value' ? b.items : []));

/** The dates of a page, those it was given and those the service sets. */
const datesOf = ({ list, form, detail }) => [...new Set([
  ...columnsOf(list).filter((c) => c.render === 'datetime-stack').map((c) => c.key),
  ...(form?.fields ?? []).filter((f) => ['date', 'datetime'].includes(f.kind)).map((f) => f.name),
  ...factsOf(detail).filter((i) => i.value && 'dateTime' in i.value).map((i) => i.path),
])];

/** What the attributes of a page are called, and the values of those that have a fixed list of them. */
export function attributesOf(config) {
  const { list, form, detail } = config;
  const facts = factsOf(detail).filter((i) => /^[a-z]\w*$/.test(i.path));
  const columns = columnsOf(list);
  const others = new Set([...datesOf(config), ...(form?.fields ?? []).filter((f) => f.kind === 'number').map((f) => f.name)]);
  // one text or enum value each: not an object, a relation, a date or a number
  const names = [...new Set([
    ...Object.entries(list.rowFrom).filter(([k, e]) => e.path === k).map(([k]) => k),
    ...columns.filter((c) => c.from?.path === c.key).map((c) => c.key),
    ...facts.filter((i) => !i.value || 'oneOf' in i.value).map((i) => i.path),
  ])].filter((n) => !others.has(n));
  const labels = Object.fromEntries(names.map((n) => [n, (columns.find((c) => c.key === n) ?? facts.find((i) => i.path === n))?.label ?? n]));
  const options = {
    ...Object.fromEntries([...columns, ...facts].flatMap(({ value }) => (value && 'oneOf' in value ? [[value.oneOf, Object.entries(value.labels).map(([v, label]) => ({ value: v, label }))]] : []))),
    ...Object.fromEntries((form?.fields ?? []).filter((f) => f.kind === 'enum').map((f) => [f.name, f.options.map(({ value, label }) => ({ value, label }))])),
  };
  return { labels, options };
}

/** The tokens of neudela, and the template's own font for codes. */
const tokenNames = ({ colors, palette, typography, radius, shadow, spacing, fonts }) => {
  const steps = (prefix, values) => Object.keys(values).map((k) => `--${prefix}-${k}`);
  return [
    ...Object.keys(colors),
    ...Object.entries(palette).flatMap(([scale, shades]) => steps(scale, shades)),
    ...steps('radius', radius), ...steps('shadow', shadow).filter((t) => t !== '--shadow-popover'), ...steps('space', spacing),
    ...steps('fs', typography.scale), ...steps('lh', typography.scale), ...steps('font-weight', typography.weights),
    fonts.mono.token,
  ];
};

export function layoutNames(spec) {
  return {
    tokens: tokenNames((spec.template ?? builtinTemplate().template).theme),
    menu: Object.fromEntries(spec.app.navigation.map((n) => [n.page, n.path])),
    pages: Object.fromEntries(resourcePages(spec).map(([key, { config }]) => {
      const { list, form, detail } = config;
      const { labels, options } = attributesOf(config);
      const choices = [
        ...Object.entries(options),
        ...(form ? inputsOf(form.fields).filter(([, f]) => f.kind === 'enum').map(([path, f]) => [path, f.options]) : []),
      ];
      return [key, {
        attributes: Object.keys(labels),
        dates: datesOf(config),
        ...((amounts) => (amounts.length ? { amounts } : {}))((form?.fields ?? []).filter((f) => f.kind === 'number').map((f) => f.name)),
        columns: columnsOf(list).map((c) => c.key),
        filters: list.filterFields.map((f) => f.key),
        create: !!(form && list.card.primaryAction),
        ...(config.fill ? { fill: true } : {}),
        sorts: [...new Set([...list.sortOptions.map((o) => o.key), ...columnsOf(list).filter((c) => c.sortable).map((c) => c.key)])],
        ...(form ? formNames(form) : {}),
        ...(choices.length ? { options: Object.fromEntries(choices.map(([path, list]) => [path, list.map((o) => o.value)])) } : {}),
        stats: detail?.overview.stats.items.map((s) => s.key) ?? [],
        details: [...new Set(factsOf(detail).map((i) => i.path))],
        collections: Object.fromEntries((detail?.collections ?? []).map((c) => [c.tab, columnsOf(c).map((x) => x.key)])),
        ...(config.related ? { related: Object.fromEntries(config.related.map((r) => [r.page, config.related.filter((x) => x.page === r.page).map((x) => x.by)])) } : {}),
      }];
    })),
  };
}

/** Problems of a layout text against a spec; [] when it is fine. */
export function checkLayoutText(text, spec) {
  let layout;
  try {
    layout = yaml.load(text, { schema: yaml.CORE_SCHEMA }); // a day stays the text it is
  } catch (err) {
    return [`not valid YAML: ${err.message}`];
  }
  return checkLayout(layout, layoutNames(spec));
}

/** The components of src/custom that a layout uses: without them the app does not start. */
export function customComponents(text) {
  const found = new Set();
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    if (value.block === 'custom') found.add(value.component);
    Object.values(value).forEach(walk);
  };
  walk(yaml.load(text));
  return [...found];
}

// ── starter layout ──

/** A title in the language of the app. */
const inWords = (title, spec) => title[spec.app.meta.uiLang] ?? title.en;

const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Rows of `perRow` equal fields; a shorter last row shares the full width. */
const inRows = (names, perRow) => chunk(names, perRow).flatMap((row) => row.map((field) => (row.length === 1 ? field : { field, span: 12 / row.length })));

/** `items` by the group rule their name matches, in rule order; unmatched ones last. */
function grouped(items, nameOf) {
  const groups = [...RULES.groups, RULES.fallback].map((g) => ({ ...g, items: [] }));
  for (const item of items) (groups.find((g) => g.match && matches(g, nameOf(item))) ?? groups.at(-1)).items.push(item);
  return groups.filter((g) => g.items.length > 0);
}

const SHORT = new Set(['text', 'url', 'enum', 'date', 'datetime', 'time', 'number']);
const themeOf = (name) => RULES.groups.find((g) => matches(g, name));

/** A form that needs a page of its own gets sections by theme; a dialog arranges itself. */
function starterForm(form, status, say) {
  if (containerFor(form.fields) !== 'page') return undefined;
  const of = (...kinds) => form.fields.filter((f) => kinds.includes(f.kind));
  const lead = ['name', 'version', status];
  const short = form.fields.filter((f) => SHORT.has(f.kind)).map((f) => f.name);
  const ordered = [...lead.filter((n) => short.includes(n)), ...short.filter((n) => !lead.includes(n))];

  const general = [
    ...inRows(ordered, 3),
    ...of('textarea', 'json').map((f) => f.name),
    ...inRows(of('boolean').map((f) => f.name), 2),
    ...of('group').filter((f) => !themeOf(f.name)).map((f) => f.name),
  ];
  // relations, lists and the objects that have a theme; a list whose entries are one lookup each fits half a row
  const simple = (f) => f.item.fields.length === 1 && f.item.fields[0].kind === 'ref';
  const themes = [...of('group').filter((f) => themeOf(f.name)), ...of('ref', 'repeatable')];
  const themed = grouped(themes, (f) => f.name.replace(/Items$/, '')).map((g) => {
    const lists = g.items.filter((f) => f.kind === 'repeatable');
    return {
      key: g.key,
      title: say(g.title),
      fields: [
        ...g.items.filter((f) => f.kind === 'group').map((f) => f.name),
        ...inRows(g.items.filter((f) => f.kind === 'ref').map((f) => f.name), 3),
        ...inRows(lists.filter(simple).map((f) => f.name), 2),
        ...lists.filter((f) => !simple(f)).map((f) => f.name),
      ],
    };
  });
  const sections = [...(general.length ? [{ key: 'general', title: say(RULES.titles.general), fields: general }] : []), ...themed];
  return { ...(sections.length > 1 ? { navigation: 'tabs' } : {}), sections };
}

/** Embedded lists that point at records of this same API (an offering's categories and prices): they say most about a record. */
function ownRelations(form, lookups) {
  const own = (f) => f.kind === 'repeatable' && f.item.fields[0].kind === 'ref' && lookups.apis[lookups.items[f.item.fields[0].lookup].api].own;
  return (form?.fields ?? []).filter(own).map((f) => f.name.replace(/Items$/, ''));
}

function starterDetail(detail, status, near, say) {
  if (detail.collections.length < RULES.thresholds.detailTabs) return undefined;
  const { stats, main, aside } = detail.overview;
  const paths = [...main, ...aside].flatMap((b) => (b.block === 'key-value' ? b.items.map((i) => i.path) : []));
  // @type, href… and the id (already in the header) after what the user looks for
  const technical = (p) => /^@|^(id|href)$/.test(p);
  const own = paths.filter((p) => !technical(p));
  const facts = [...own.filter((p) => p === status), ...own.filter((p) => p !== status)];
  const refs = detail.collections.filter((c) => c.defaultView === 'card').map((c) => c.tab);
  const lead = detail.collections.map((c) => c.tab).filter((c) => RULES.groups.some((g) => g.first && matches(g, c)));
  const every = detail.collections.map((c) => c.tab);
  const all = [...new Set([...lead, ...every.filter((c) => near.includes(c)), ...refs, ...every])];
  const has = (block) => [...main, ...aside].some((b) => b.block === block);
  const updated = stats.items.filter((s) => s.key === 'updated').map((s) => s.key);
  return {
    areas: {
      top: [{ block: 'stats', items: [...all.slice(0, 4 - updated.length), ...updated] }],
      main: [
        ...(facts.length ? [{ block: 'key-value', title: say(RULES.titles.details), items: facts }] : []),
        ...all.slice(0, 2).map((source) => ({ block: 'entity-rows', source })),
      ],
      aside: [
        ...(has('timeline') ? [{ block: 'timeline' }] : []),
        ...(paths.some(technical) ? [{ block: 'key-value', title: say(RULES.titles.record), items: paths.filter(technical) }] : []),
      ],
    },
    tabs: grouped(detail.collections, (c) => c.tab).map((g) => ({ key: g.key, label: say(g.title), show: g.items.map((c) => c.tab) })),
  };
}

/** Names that should tell records apart: one that is in use already is asked about before saving. */
function starterRules(form) {
  const named = form.fields.filter((f) => ['text', 'url'].includes(f.kind) && RULES.uniqueFields.includes(f.name));
  return named.length ? { rules: Object.fromEntries(named.map((f) => [f.name, { unique: 'warning' }])) } : undefined;
}

function starterList(list, status) {
  if (!status) return undefined;
  const keys = [...list.columns, ...(list.optionalColumns ?? [])].map((c) => c.key);
  if (!keys.includes(status)) return undefined;
  const title = keys.includes('name') ? 'name' : 'id';
  const flexible = list.columns.find((c) => c.width === undefined).key;
  const columns = [title, flexible, status, 'lastUpdate'].filter((k, i, a) => keys.includes(k) && a.indexOf(k) === i);
  return { columns };
}

function starterMenu(spec, say) {
  const pages = spec.app.navigation.map((n) => n.page);
  const kinds = pages.filter((p) => spec.app.pages[p].kind === 'resource');
  if (kinds.length < 4) return undefined;
  const special = RULES.menu.map((g) => ({ group: say(g.group), pages: kinds.filter((p) => matches(g, p)) }));
  const main = kinds.filter((p) => !special.some((g) => g.pages.includes(p)));
  const title = (spec.app.tmf?.specTitle ?? spec.app.meta.title).replace(/\s+(Management|API|Portal)\b/gi, '').trim();
  return [
    { pages: pages.filter((p) => !kinds.includes(p)) },
    { group: title, pages: main },
    ...special,
  ].filter((g) => g.pages.length > 0);
}

/**
 * The Overview: how many there are of each main resource, and of the one the API is about (it has
 * the most to say) the latest records and how many are in which state.
 */
function starterHome(spec, names, statusOf) {
  const kinds = resourcePages(spec).map(([key]) => key).filter((key) => key !== 'hub');
  const about = (key) => names.pages[key].details.length + Object.keys(names.pages[key].collections).length;
  const special = (key) => RULES.menu.some((g) => matches(g, key));
  // ackAlarm and cancelProductOrder are things done to an alarm and an order
  const isTask = (key) => kinds.some((k) => k !== key && key.endsWith(k.charAt(0).toUpperCase() + k.slice(1)));
  const all = kinds.filter((k) => !special(k) && !isTask(k));
  const largest = [...(all.length ? all : kinds)].sort((a, b) => about(b) - about(a)).slice(0, RULES.thresholds.homeFigures);
  const [primary] = largest;
  const figures = kinds.filter((k) => largest.includes(k)).map((page) => ({ block: 'metric', page }));

  const { dates } = names.pages[primary];
  const by = RULES.recentDates.map((d) => dates.find((x) => matches({ match: [d] }, x))).find(Boolean);
  const recent = dates.includes('lastUpdate') || by ? [{ block: 'recent', page: primary, ...(dates.includes('lastUpdate') ? {} : { by }), limit: 8 }] : [];
  const status = statusOf(primary);
  const states = status ? [{ block: 'breakdown', page: primary, by: status }] : [];
  const creatable = largest.filter((k) => names.pages[k].create).slice(0, 3);
  const links = creatable.length ? [{ block: 'links', items: creatable.map((page) => ({ page, create: true })) }] : [];

  const alone = figures.length === 1;
  const span = { 2: 6, 3: { base: 12, md: 4 }, 4: { base: 6, lg: 3 } }[figures.length];
  const wide = recent.length ? recent : states;
  const beside = [...(alone ? figures : []), ...(recent.length ? states : []), ...links];
  return {
    rows: [
      ...(alone ? [] : [figures.map((b) => ({ span, blocks: [b] }))]),
      ...(wide.length && beside.length ? [[{ span: 8, blocks: wide }, { span: 4, blocks: beside }]]
        : [...wide, ...beside].length ? [[...wide, ...beside].map((b, _i, row) => ({ span: 12 / row.length, blocks: [b] }))] : []),
    ],
  };
}

const drop = (obj) => {
  const kept = Object.entries(obj).filter(([, v]) => v !== undefined);
  return kept.length ? Object.fromEntries(kept) : undefined;
};

/** A first layout for a spec: an Overview, a grouped menu, status badges, large forms and record pages by theme. */
export function starterLayout(spec) {
  const names = layoutNames(spec);
  if (spec.app.mock.domain) return layoutText(domainStarter(spec, names));
  const say = (title) => inWords(title, spec);
  const pages = {};
  for (const [key, { config: { list, form, detail } }] of resourcePages(spec)) {
    const statusField = RULES.statusFields.find((s) => names.pages[key].attributes.includes(s));
    const page = drop({
      statusField,
      list: starterList(list, statusField),
      form: form && drop({ ...starterForm(form, statusField, say), ...starterRules(form) }),
      detail: detail && starterDetail(detail, statusField, ownRelations(form, spec.app.lookups), say),
    });
    if (page) pages[key] = page;
  }
  const home = starterHome(spec, names, (key) => pages[key]?.statusField);
  return layoutText({ shell: drop({ navigation: 'left', menu: starterMenu(spec, say) }), pages: { home, ...pages } });
}

function layoutText({ shell, pages }) {
  const head = { apiVersion: 'neudela-layout/v1', kind: 'FrontendLayout', theme: { preset: PRESET }, shell };
  const defaults = { form: { mode: 'auto', size: 'auto', navigation: 'scroll', unplaced: 'append', afterCreate: 'record' }, detail: { template: 'main-aside' } };
  const blocks = Object.entries(pages).map(([k, v]) => yamlLiteral({ [k]: v }, { indent: 2 }));
  return `${HEADER}${yamlLiteral(head)}
# berlaku untuk semua halaman, kecuali ditimpa di pages
${yamlLiteral({ defaults })}
pages:
${blocks.join('\n')}`;
}
