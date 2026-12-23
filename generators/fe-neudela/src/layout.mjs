// layout.mjs — spec/layout.yaml of a generated app (neudela-layout/v1): how its menu, lists, forms
// and record pages are arranged. The layout only names what the neudela-fe/v1 spec defines, so the
// spec can be regenerated without touching it.
//
//   layoutNames(spec)      the names a layout may use (spec/layout.names.json of the app)
//   starterLayout(spec)    a first layout from fe-neudela/registry/layout-groups.yaml
//   checkLayoutText(...)   schema + names, with the checker the app itself runs
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import yaml from 'js-yaml';
import { checkLayout } from '../template/files/tools/checkLayout.mjs';
import { NEUDELA_TEMPLATE_DIR } from './loadSpec.mjs';
import { yamlLiteral } from './yamlLiteral.mjs';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const RULES = yaml.load(fs.readFileSync(path.join(here, '..', 'registry', 'layout-groups.yaml'), 'utf8'));
const SCHEMA = JSON.parse(fs.readFileSync(path.join(NEUDELA_TEMPLATE_DIR, 'files', 'spec', 'layout.schema.json'), 'utf8'));

const matches = (rule, name) => rule.match.some((m) => name.toLowerCase().includes(m));

/** Menu icon of a page, by its name. */
export const pageIcon = (name) => (RULES.icons.rules.find((r) => matches(r, name))?.icon ?? RULES.icons.default);

/** `<spec>.yaml` → `<spec>.layout.yaml`, the layout fe-gen picks up next to a spec. */
export const layoutPathFor = (specPath) => specPath.replace(/\.ya?ml$/i, '') + '.layout.yaml';

const HEADER = `# Susunan tampilan app (neudela-layout/v1). File ini milik developer: generator tidak menimpanya.
# Nama yang boleh dipakai ada di spec/layout.names.json; nama yang salah menggagalkan dev dan build.
#
#   shell.navigation   left | top
#   form.mode          dialog | page
#   form.navigation    scroll | tabs | steps
#   form.sections      field per section; span 1-12, tanpa span = lebar penuh
#   form.unplaced      append (section "Other") | error, untuk field yang belum ditempatkan
#   form.rules         aturan isian per field: required, minLength, maxLength, pattern + message,
#                      min, max, notBefore, order, uniqueBy, unique (warning | error)
#   detail.template    main-aside | aside-main | stacked
#   detail.areas       top / main / aside: stats, entity-rows, key-value, timeline
`;

/** The layout of an app nobody arranged: the template's own look. */
export const DEFAULT_LAYOUT = `${HEADER}apiVersion: neudela-layout/v1
kind: FrontendLayout
shell: { navigation: left }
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
  };
}

export function layoutNames(spec) {
  return {
    menu: Object.fromEntries(spec.app.navigation.map((n) => [n.page, n.path])),
    pages: Object.fromEntries(resourcePages(spec).map(([key, { config: { list, form, detail } }]) => {
      const optional = list.optionalColumns ?? [];
      const blocks = detail ? [...detail.overview.main, ...detail.overview.aside] : [];
      const facts = blocks.filter((b) => b.block === 'key-value').flatMap((b) => b.items);
      return [key, {
        attributes: [...new Set([
          ...Object.entries(list.rowFrom).filter(([k, e]) => e.path === k).map(([k]) => k),
          ...optional.filter((c) => c.from.path === c.key).map((c) => c.key),
          // one text or enum value each: not an object, a relation or a date
          ...facts.filter((i) => /^[a-z]\w*$/.test(i.path) && (!i.value || 'oneOf' in i.value)).map((i) => i.path),
        ])],
        columns: [...list.columns, ...optional].map((c) => c.key),
        filters: list.filterFields.map((f) => f.key),
        ...(form ? formNames(form) : {}),
        stats: detail?.overview.stats.items.map((s) => s.key) ?? [],
        details: [...new Set(facts.map((i) => i.path))],
        collections: detail?.collections.map((c) => c.tab) ?? [],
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
  return checkLayout(layout, layoutNames(spec), SCHEMA);
}

// ── starter layout ──

const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Rows of `perRow` equal fields; a shorter last row shares the full width. */
const inRows = (names, perRow) => chunk(names, perRow).flatMap((row) => row.map((field) => (row.length === 1 ? field : { field, span: 12 / row.length })));

/** `items` by the group rule their name matches, in rule order; unmatched ones last. */
function grouped(items, nameOf) {
  const groups = [...RULES.groups, RULES.fallback].map((g) => ({ ...g, items: [] }));
  for (const item of items) (groups.find((g) => g.match && matches(g, nameOf(item))) ?? groups.at(-1)).items.push(item);
  return groups.filter((g) => g.items.length > 0);
}

const SHORT = new Set(['text', 'url', 'enum', 'date', 'number']);
const themeOf = (name) => RULES.groups.find((g) => matches(g, name));

function starterForm(form, status) {
  if (form.fields.length < RULES.thresholds.formPage) return undefined;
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
      title: g.title,
      fields: [
        ...g.items.filter((f) => f.kind === 'group').map((f) => f.name),
        ...inRows(g.items.filter((f) => f.kind === 'ref').map((f) => f.name), 3),
        ...inRows(lists.filter(simple).map((f) => f.name), 2),
        ...lists.filter((f) => !simple(f)).map((f) => f.name),
      ],
    };
  });
  const sections = [...(general.length ? [{ key: 'general', title: 'General', fields: general }] : []), ...themed];
  return { mode: 'page', ...(sections.length > 1 ? { navigation: 'tabs' } : {}), sections };
}

/** Embedded lists that point at records of this same API (an offering's categories and prices): they say most about a record. */
function ownRelations(form, lookups) {
  const own = (f) => f.kind === 'repeatable' && f.item.fields[0].kind === 'ref' && lookups.apis[lookups.items[f.item.fields[0].lookup].api].own;
  return (form?.fields ?? []).filter(own).map((f) => f.name.replace(/Items$/, ''));
}

function starterDetail(detail, status, near) {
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
        ...(facts.length ? [{ block: 'key-value', title: 'Details', items: facts }] : []),
        ...all.slice(0, 2).map((source) => ({ block: 'entity-rows', source })),
      ],
      aside: [
        ...(has('timeline') ? [{ block: 'timeline' }] : []),
        ...(paths.some(technical) ? [{ block: 'key-value', title: 'Record', items: paths.filter(technical) }] : []),
      ],
    },
    tabs: grouped(detail.collections, (c) => c.tab).map((g) => ({ key: g.key, label: g.title, show: g.items.map((c) => c.tab) })),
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

function starterMenu(spec) {
  const pages = spec.app.navigation.map((n) => n.page);
  const kinds = pages.filter((p) => spec.app.pages[p].kind === 'resource');
  if (kinds.length < 4) return undefined;
  const special = RULES.menu.map((g) => ({ group: g.group, pages: kinds.filter((p) => matches(g, p)) }));
  const main = kinds.filter((p) => !special.some((g) => g.pages.includes(p)));
  const title = (spec.app.tmf?.specTitle ?? spec.app.meta.title).replace(/\s+(Management|API|Portal)\b/gi, '').trim();
  return [
    { pages: pages.filter((p) => !kinds.includes(p)) },
    { group: title, pages: main },
    ...special,
  ].filter((g) => g.pages.length > 0);
}

const drop = (obj) => {
  const kept = Object.entries(obj).filter(([, v]) => v !== undefined);
  return kept.length ? Object.fromEntries(kept) : undefined;
};

/** A first layout for a spec: grouped menu, status badges, long forms and record pages by theme. */
export function starterLayout(spec) {
  const pages = {};
  const names = layoutNames(spec);
  for (const [key, { config: { list, form, detail } }] of resourcePages(spec)) {
    const statusField = RULES.statusFields.find((s) => names.pages[key].attributes.includes(s));
    const page = drop({
      statusField,
      list: starterList(list, statusField),
      form: form && drop({ ...starterForm(form, statusField), ...starterRules(form) }),
      detail: detail && starterDetail(detail, statusField, ownRelations(form, spec.app.lookups)),
    });
    if (page) pages[key] = page;
  }
  const head = { apiVersion: 'neudela-layout/v1', kind: 'FrontendLayout', shell: drop({ navigation: 'left', menu: starterMenu(spec) }) };
  const defaults = { form: { mode: 'dialog', navigation: 'scroll', unplaced: 'append' }, detail: { template: 'main-aside' } };
  const blocks = Object.entries(pages).map(([k, v]) => yamlLiteral({ [k]: v }, { indent: 2 }));
  return `${HEADER}${yamlLiteral(head)}
# berlaku untuk semua halaman, kecuali ditimpa di pages
${yamlLiteral({ defaults })}${blocks.length ? `\npages:\n${blocks.join('\n')}` : ''}`;
}
