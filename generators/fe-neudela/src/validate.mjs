// validate.mjs — neudela-fe/v1 spec validator: ajv (fe-neudela/schema/neudela-fe.schema.json) plus the
// design rules ajv cannot express (cross references, LOV-only relations, lucide icon names).
// API: validateSpec(spec) → { ok, errors: [{ path, message }] }; a portal gives a schema of its own
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { FIELDS } from '../template/files/tools/layoutRegistry.mjs';

const here = path.dirname(url.fileURLToPath(import.meta.url));
export const V1_SCHEMA = JSON.parse(fs.readFileSync(path.join(here, '..', 'schema', 'neudela-fe.schema.json'), 'utf8'));
export const ICONS = new Set(JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'shared', 'schema', 'lucide-icons.json'), 'utf8')));

/** schema → its check, made once. */
const compiled = new Map();
const checkOf = (schema) => compiled.get(schema) ?? compiled.set(schema, new Ajv2020({ allErrors: true, strict: false }).compile(schema)).get(schema);

function walk(value, pointer, visit) {
  visit(value, pointer);
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${pointer}[${i}]`, visit));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) walk(v, `${pointer}.${k}`, visit);
  }
}

/** Relations are picked from a LOV: a typed field must never be an id / UUID / href. */
const RAW_REF_FIELD = /^(id|uuid|href)$|(Id|ID|Uuid|UUID|Href)$/;
/** The resource's own identity: never typed, even with manualId. */
const OWN_ID = /^(id|uuid|href)$/;
const typedIdError = (f, where) => (OWN_ID.test(f.name) && !(where === 'group' && f.manualId)
  ? `"${f.name}" is set by the backend and never typed`
  : RAW_REF_FIELD.test(f.name) && !f.manualId
    ? `"${f.name}" is typed by the user — ids, UUIDs and hrefs come from a LOV or the backend (an id with no lookup needs manualId: true, granted by the field policy)`
    : null);

/** Paths of the values within a list entry; a relation is its id. */
const valuesIn = (fields) => fields.flatMap((x) => (x.kind === 'ref' ? [`${x.name}.id`] : [x.name, ...(x.kind === 'group' ? x.fields.map((g) => `${x.name}.${g.name}`) : [])]));

/** A moment and an hour take what a day takes, unless the registry of the layout says otherwise. */
const rulesOf = (kind) => (FIELDS[kind] ?? FIELDS.date).rules;

/** What a field accepts, in the spec itself: the same rules as `form.rules` of a layout (FIELDS), in the words of the config. */
function limitProblems(f, where, beside) {
  const kind = { repeatable: 'list', value: 'text' }[f.kind] ?? f.kind;
  const rules = { minLength: 'minLength', maxLength: 'maxLength', min: 'min', max: 'max', unique: 'unique', notBefore: 'notBefore', uniqueBy: 'uniqueBy', maxItems: 'max' };
  const out = Object.keys(rules).filter((k) => k in f && !rulesOf(kind).includes(rules[k])).map((k) => `${k} is no rule for a ${f.kind} field`);
  if (f.unique && where !== 'top') out.push('unique only works at the top of a form');
  if (f.pattern?.regex) {
    try {
      RegExp(f.pattern.regex, 'u');
    } catch (e) {
      out.push(`pattern: ${e.message}`);
    }
  }
  if (f.notBefore && beside.find((x) => x.name === f.notBefore.field && x !== f)?.kind !== f.kind) out.push(`notBefore: "${f.notBefore.field}" is not another ${f.kind} field next to it`);
  for (const p of f.uniqueBy ?? []) if (!valuesIn(f.item?.fields ?? []).includes(p)) out.push(`uniqueBy: "${p}" is not a field of its entries (a relation: its id)`);
  return out;
}

export function validateSpec(spec, schema = V1_SCHEMA) {
  const validateSchema = checkOf(schema);
  const errors = [];
  const err = (p, message) => errors.push({ path: p, message });

  if (!validateSchema(spec)) {
    for (const e of validateSchema.errors) {
      err(e.instancePath.replace(/\//g, '.').replace(/^\./, '') || '(root)', `${e.message}${e.params?.allowedValues ? ` (${e.params.allowedValues.join(' | ')})` : ''}`);
    }
    return { ok: false, errors };
  }

  const { app } = spec;
  const services = new Set(app.services.map((s) => s.name));
  const lookupKeys = new Set(Object.keys(app.lookups.items));
  const pages = app.pages;

  // icons: every `icon` the app names is a real lucide-react export
  walk(app, 'app', (v, p) => {
    if (p.endsWith('.icon') && typeof v === 'string' && !ICONS.has(v)) err(p, `icon "${v}" is not a lucide-react icon`);
  });

  // schemas: a request shape lists attributes of its schema
  for (const [name, schema] of Object.entries(app.schemas)) {
    for (const [shape, keys] of Object.entries(schema.shapes ?? {})) {
      for (const k of keys) if (!(k in schema.properties)) err(`app.schemas.${name}.shapes.${shape}`, `"${k}" is not one of the properties of ${name}`);
    }
  }

  // navigation → pages
  for (const [i, n] of app.navigation.entries()) {
    if (!pages[n.page]) err(`app.navigation[${i}].page`, `unknown page "${n.page}"`);
  }
  const overviews = Object.entries(pages).filter(([, p]) => p.kind === 'overview');
  if (overviews.length !== 1) err('app.pages', 'exactly one page of kind overview (the home page) is required');
  for (const [key, p] of overviews) {
    if (!services.has(p.summary.countService)) err(`app.pages.${key}.summary.countService`, `unknown service "${p.summary.countService}"`);
  }

  // lookups → apis
  for (const [k, it] of Object.entries(app.lookups.items)) {
    const api = app.lookups.apis[it.api];
    if (!api) err(`app.lookups.items.${k}.api`, `unknown lookup api "${it.api}"`);
    else if (!api.own && ('where' in it || 'detail' in it)) err(`app.lookups.items.${k}`, 'where and detail only work for this app\'s own API');
  }
  /** The attributes of the records of a page: what the API answers. */
  const attributesOf = (key) => app.schemas[app.services.find((s) => s.name === pages[key]?.service)?.type]?.properties;

  for (const [key, page] of Object.entries(pages)) {
    if (page.kind !== 'resource') continue;
    const base = `app.pages.${key}`;
    const { list, form, detail, actions = [], related = [], fill, builder, login, review } = page.config;
    if (!services.has(page.service)) err(`${base}.service`, `unknown service "${page.service}"`);

    // list
    const columnKeys = new Set(list.columns.map((c) => c.key));
    for (const [i, c] of (list.optionalColumns ?? []).entries()) {
      if (columnKeys.has(c.key)) err(`${base}.config.list.optionalColumns[${i}].key`, `"${c.key}" is already a column`);
      columnKeys.add(c.key);
    }
    const flexible = list.columns.filter((c) => c.width === undefined);
    if (flexible.length !== 1) err(`${base}.config.list.columns`, `exactly one column without a width (the flexible text column), found ${flexible.length}`);
    for (const [i, c] of list.columns.entries()) {
      if (c.render === 'count-badge' && !c.badge) err(`${base}.config.list.columns[${i}]`, 'count-badge needs badge { icon, one, many }');
    }
    if (list.mobileCard.badge && !columnKeys.has(list.mobileCard.badge)) err(`${base}.config.list.mobileCard.badge`, `unknown column "${list.mobileCard.badge}"`);
    if (list.card.rowClick === 'open-detail' && !detail) err(`${base}.config.list.card.rowClick`, 'open-detail needs a detail config');
    for (const [i, a] of list.rowActions.entries()) {
      if (a.action === 'open-detail' && !detail) err(`${base}.config.list.rowActions[${i}]`, 'open-detail needs a detail config');
      if (a.action === 'open-edit' && !form?.edit) err(`${base}.config.list.rowActions[${i}]`, 'open-edit needs form.edit');
    }
    // edit: a subset of the create form, PATCHing attributes the form writes (never @type)
    if (form?.edit) {
      const ep = `${base}.config.form.edit`;
      const svc = app.services.find((s) => s.name === page.service);
      if (svc && !svc.update) err(ep, `service "${svc.name}" has no update type: the API has no PATCH for this resource`);
      const names = new Set(form.fields.map((f) => f.name));
      for (const f of form.edit.fields) if (!names.has(f)) err(`${ep}.fields`, `"${f}" is not a field of the form`);
      for (const k of form.edit.payload) {
        if (!(k in form.payload)) err(`${ep}.payload`, `"${k}" is not an attribute of form.payload`);
        if (k === '@type') err(`${ep}.payload`, '@type is immutable: a PATCH never sends it');
      }
    }

    // form: relations only from a LOV; no typed id / uuid / href
    const refNames = new Set();
    if (list.rowActions.some((a) => a.action === 'confirm-delete') && !list.delete) err(`${base}.config.list.rowActions`, 'a confirm-delete action needs list.delete');
    if (list.card.primaryAction && !form) err(`${base}.config.list.card.primaryAction`, 'the create button needs a form');
    const SCALAR = new Set(['text', 'url', 'textarea', 'boolean', 'date', 'enum', 'number', 'json']);
    // one field anywhere in the form: relations from a LOV, enum options, JSON shape, no typed ids.
    // `beside` = the fields next to it
    const checkField = (f, fp, where, beside) => {
      for (const message of limitProblems(f, where, beside)) err(fp, message);
      if (f.kind === 'enum' && !(f.options?.length)) err(`${fp}.options`, 'an enum field needs its options (the OAS enum values)');
      if (f.kind === 'enum' && new Set(f.options.map((o) => o.value)).size !== f.options.length) err(`${fp}.options`, 'duplicate enum values');
      if (f.kind === 'json' && !['object', 'array'].includes(f.jsonType)) err(`${fp}.jsonType`, 'a JSON field parses to an object or an array');
      if (f.manualId && !['text', 'url', 'value'].includes(f.kind)) err(`${fp}.manualId`, 'manualId only applies to a text field');
      if (f.kind === 'ref') {
        refNames.add(f.name);
        if (!page.lookups) err(`${fp}.lookup`, 'the page uses lookups: set lookups: true');
        if (!lookupKeys.has(f.lookup)) err(`${fp}.lookup`, `unknown lookup "${f.lookup}"`);
        else if (f.choice && !app.lookups.apis[app.lookups.items[f.lookup].api]?.own) err(`${fp}.choice`, 'only this app\'s own API says what can be chosen');
        if (f.choice && where !== 'top') err(`${fp}.choice`, 'choice only works at the top of a form');
        for (const { name } of f.choice?.first ?? []) if (!f.choice.with.includes(name)) err(`${fp}.choice.first`, `"${name}" is not among those it depends on (with)`);
      } else if (!['repeatable', 'group', 'list'].includes(f.kind) && typedIdError(f, where)) {
        err(`${fp}.name`, typedIdError(f, where));
      }
      if (where === 'group' && !SCALAR.has(f.kind)) err(`${fp}.kind`, `a group holds one-value controls, not "${f.kind}"`);
      if (where === 'list' && f.kind === 'list') err(`${fp}.kind`, 'lists nest one level only');
    };
    for (const [i, f] of (form?.fields ?? []).entries()) {
      const fp = `${base}.config.form.fields[${i}]`;
      checkField(f, fp, 'top', form.fields);
      if (f.kind === 'group') f.fields.forEach((g, j) => checkField(g, `${fp}.fields[${j}]`, 'group', f.fields));
      if (f.kind !== 'repeatable') continue;
      for (const [j, it] of f.item.fields.entries()) {
        const ip = `${fp}.item.fields[${j}]`;
        checkField(it, ip, 'item', f.item.fields);
        if (it.kind === 'group') it.fields.forEach((x, k) => checkField(x, `${ip}.fields[${k}]`, 'group', it.fields));
        if (it.kind === 'list') it.item.fields.forEach((x, k) => checkField(x, `${ip}.item.fields[${k}]`, 'list', it.item.fields));
      }
    }
    walk(form?.payload ?? {}, `${base}.config.form.payload`, (v, p) => {
      if (v && typeof v === 'object' && 'lovRef' in v && !refNames.has(v.lovRef)) err(p, `lovRef "${v.lovRef}" is not a ref field of the form`);
    });
    walk(form?.payload ?? {}, `${base}.config.form.payload`, (_v, p) => {
      if (/\.href$/.test(p)) err(p, 'href is set by the backend, never sent');
    });

    // the steps of a record: each once, with fields like those of the form
    for (const [i, a] of actions.entries()) {
      const ap = `${base}.config.actions[${i}]`;
      if (actions.findIndex((x) => x.name === a.name) !== i) err(`${ap}.name`, `"${a.name}" is there twice`);
      const picked = new Set((a.form?.fields ?? []).filter((f) => f.kind === 'ref').map((f) => f.name));
      for (const [j, f] of (a.form?.fields ?? []).entries()) checkField(f, `${ap}.form.fields[${j}]`, 'top', a.form.fields);
      for (const [k, node] of Object.entries(a.form?.payload ?? {})) if ('lovRef' in node && !picked.has(node.lovRef)) err(`${ap}.form.payload.${k}`, `lovRef "${node.lovRef}" is not a ref field of the action`);
      if (a.reason && a.form?.fields.some((f) => f.name === 'reason')) err(`${ap}.reason`, 'the action already asks for an attribute of that name');
    }

    // what other pages and screens read of a record
    const own = attributesOf(key) ?? {};
    const wants = (name, where, kind = 'attribute') => {
      const is = { attribute: name in own, reference: !!own[name]?.ref, list: !!own[name]?.array }[kind];
      if (!is) err(where, `the records of this page have no ${kind} "${name}"`);
    };
    if (page.config.status) wants(page.config.status, `${base}.config.status`);
    else if (actions.some((a) => a.from)) err(`${base}.config.status`, 'actions with `from` need the attribute it is about');
    for (const [i, r] of related.entries()) {
      const rp = `${base}.config.related[${i}]`;
      if (related.findIndex((x) => x.key === r.key) !== i || detail?.tabs.some((t) => t.key === r.key)) err(`${rp}.key`, `"${r.key}" is a tab already`);
      if (pages[r.page]?.kind !== 'resource') err(`${rp}.page`, `unknown page "${r.page}"`);
      else if (!attributesOf(r.page)?.[r.by]?.ref) err(`${rp}.by`, `the records of "${r.page}" have no reference "${r.by}"`);
    }
    if (fill) {
      const { status, opens, due, closes, place, who } = fill;
      for (const [k, name] of Object.entries({ 'status.field': status.field, opens, due, closes })) if (name) wants(name, `${base}.config.fill.${k}`);
      for (const [k, name] of [['form', fill.form], ['who', who], ...place.map((p, i) => [`place[${i}]`, p])]) wants(name, `${base}.config.fill.${k}`, 'reference');
      if (!Object.values(pages).some((p) => p.config?.builder)) err(`${base}.config.fill.form`, 'no page has the builder of such forms');
    }
    if (builder) {
      for (const [k, name] of Object.entries(builder.lists)) wants(name, `${base}.config.builder.lists.${k}`, 'list');
      for (const name of [builder.draft.field, ...builder.needs]) wants(name, `${base}.config.builder`);
    }
    /** A page, and the reference its records have to those of another one. */
    const refersTo = ({ page: other, by }, where, there = other) => {
      if (pages[other]?.kind !== 'resource') err(`${where}.page`, `unknown page "${other}"`);
      else if (!attributesOf(there)?.[by]?.ref) err(`${where}.by`, `the records of "${there}" have no reference "${by}"`);
    };
    if (review) refersTo(review.period, `${base}.config.review.period`, key);
    if (login) {
      wants(login.name, `${base}.config.login.name`);
      for (const name of Object.keys(login.active)) wants(name, `${base}.config.login.active`);
      refersTo(login.grants, `${base}.config.login.grants`);
      if (!actions.some((a) => a.name === login.reset)) err(`${base}.config.login.reset`, `"${login.reset}" is not one of the actions`);
    }

    // detail: tab references
    if (detail) {
      const tabs = new Set(detail.tabs.map((t) => t.key));
      // nested resources: a bound (nested) service, a tab, and lookups for their relation pickers
      for (const [i, n] of (detail.nested ?? []).entries()) {
        const np = `${base}.config.detail.nested[${i}]`;
        const svc = app.services.find((s) => s.name === n.service);
        if (!svc) err(`${np}.service`, `unknown service "${n.service}"`);
        else if (!svc.nested || !svc.path.includes('{')) err(`${np}.service`, `"${n.service}" is not a nested service (path with the parent id)`);
        if (!tabs.has(n.tab)) err(`${np}.tab`, `unknown tab "${n.tab}"`);
        if (detail.collections.some((c) => c.tab === n.tab)) err(`${np}.tab`, `tab "${n.tab}" also shows an embedded collection`);
        const refs = JSON.stringify(n.form?.fields ?? []).match(/"lookup":"([^"]+)"/g) ?? [];
        for (const r of refs) {
          const key = r.slice(10, -1);
          if (!lookupKeys.has(key)) err(`${np}.form`, `unknown lookup "${key}"`);
        }
        if (refs.length && !n.lookups) err(`${np}.lookups`, 'the nested form uses lookups: set lookups: true');
        if (n.list.rowActions.some((a) => a.action === 'open-detail') && !n.detail) err(`${np}.list.rowActions`, 'open-detail needs a detail config');
      }
      for (const [i, c] of detail.collections.entries()) {
        if (!tabs.has(c.tab)) err(`${base}.config.detail.collections[${i}].tab`, `unknown tab "${c.tab}"`);
      }
      walk(detail.overview, `${base}.config.detail.overview`, (v, p) => {
        if ((p.endsWith('.goTo')) && typeof v === 'string' && !tabs.has(v)) err(p, `unknown tab "${v}"`);
      });
      // a related record is a link to its own page
      walk(detail, `${base}.config.detail`, (v, p) => {
        if (p.endsWith('.page') && !pages[v]?.config?.detail) err(p, `"${v}" is not a page with records`);
      });
    }
  }

  // mock resources ↔ services, mock lookups ↔ lookups
  const servicePaths = new Set(app.services.map((s) => s.path));
  for (const [i, r] of app.mock.resources.entries()) {
    if (!servicePaths.has(r.path)) err(`app.mock.resources[${i}].path`, `no service with path ${r.path}`);
  }
  for (const k of Object.keys(app.mock.lookups)) {
    if (!lookupKeys.has(k)) err(`app.mock.lookups.${k}`, `unknown lookup "${k}"`);
    else if (app.lookups.apis[app.lookups.items[k].api]?.own) err(`app.mock.lookups.${k}`, `this lookup reads the app's own API: put its records in app.mock.resources (${app.lookups.items[k].path})`);
  }

  return { ok: errors.length === 0, errors };
}

export function formatValidation(name, result) {
  if (result.ok) return `${name}: OK`;
  return [`${name}: ${result.errors.length} error(s)`, ...result.errors.map((e) => `  - ${e.path}: ${e.message}`)].join('\n');
}
