#!/usr/bin/env node
/**
 * FE (neudela spec + runtime) ⇄ generated backend, request by request.
 *
 *   node fe-neudela/tools/neudela-be-probe.mjs <spec.yaml> <beBaseUrl> [--backend go|nest] [--json]
 *
 * Mengirim persis request yang akan dikirim frontend hasil generate ke backend yang sedang jalan:
 * list, setiap sortOption, setiap filterField (filter= JSONPath), search, create (semua field form
 * terisi), baca ulang, edit (ubah, kosongkan, centang jadi tidak, list tanpa satu elemen), body yang
 * ditolak, delete, resource nested, dan hub; lalu mencatat setiap selisih. Fungsi yang dipakai adalah
 * kode app itu sendiri (tools/runtime.mjs). Record yang dibuat dihapus lagi di akhir.
 *
 * BE_API_KEY dikirim sebagai X-API-Key. Selisih yang sudah dikenal (docs/neudela-be-gap.md) dilaporkan
 * sebagai KNOWN dan tidak menggagalkan. Tanpa --backend go, app dianggap memakai backend NestJS.
 */
import fs from 'node:fs';
import yaml from 'js-yaml';
import { runtime } from './runtime.mjs';

const { buildPatch, buildPayload, fieldPaths, guardError, notKept, valuesFromRecord } = await runtime('resource/payload.ts');
const { emptyItem } = await runtime('resource/values.ts');
const { fieldFor, serverProblems } = await runtime('resource/serverErrors.ts');
const { ApiError } = await runtime('service/index.ts');
const { toJsonPathFilters, toSortParam } = await runtime('components/list-table/filters.ts');

const args = process.argv.slice(2);
const backend = args.includes('--backend') ? args[args.indexOf('--backend') + 1] : 'nest';
const [specFile, BE] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--backend');
if (!specFile || !BE) {
  console.error('usage: node fe-neudela/tools/neudela-be-probe.mjs <spec.yaml> <beBaseUrl> [--backend go|nest] [--json]');
  process.exit(2);
}
const { app } = yaml.load(fs.readFileSync(specFile, 'utf8'));
const API = `${BE}${app.api.basePath}`;
const KEY = process.env.BE_API_KEY ?? '';
const TAG = `Probe ${process.pid}`;

/** What the backend is known to do differently (docs/neudela-be-gap.md §10): label of the check → why. */
const KNOWN = backend === 'go' ? {
  'a text over the column length is refused': 'G23: the service has no length check, PostgreSQL refuses the row (500)',
  'lastUpdate moves with an edit': 'G24: lastUpdate is stored as sent; an MVO without it leaves the old one',
  'a reference says what it refers to': 'G30: a *RefOrValue comes back without @referredType',
} : {};

const rows = [];
const note = (area, check, ok, detail = '') => rows.push({ area, check, ok, known: ok ? undefined : KNOWN[check], detail: String(detail).slice(0, 400) });

async function call(method, address, body) {
  const res = await fetch(address, {
    method,
    headers: { 'Content-Type': 'application/json', ...(KEY ? { 'X-API-Key': KEY } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json, headers: res.headers };
}
const why = (r) => `${r.status} ${r.json?.message ?? JSON.stringify(r.json) ?? ''}`;

// ── records to refer to, and to clean up ──

const made = [];
const pageOf = (path) => Object.values(app.pages).find((p) => p.kind === 'resource' && app.services.find((s) => s.name === p.service)?.path === path);
const targets = new Map();

/** A record a picker over this API would offer: one that is there, else a new one. */
async function target(key) {
  const item = app.lookups.items[key];
  if (!app.lookups.apis[item.api].own) return { id: `probe-${key}`, name: `Probe ${key}` };
  if (!targets.has(key)) {
    const list = await call('GET', `${API}${item.path}?limit=1`);
    let record = list.json?.[0];
    if (!record) {
      const { form } = pageOf(item.path).config;
      const created = await call('POST', `${API}${item.path}`, buildPayload(form, await filled(form.fields, true)));
      if (created.status !== 201) throw new Error(`no ${item.noun} to refer to: ${why(created)}`);
      record = created.json;
      made.push(`${item.path}/${record.id}`);
    }
    targets.set(key, { id: record.id, name: record.name ?? '' });
  }
  return targets.get(key);
}

// ── form values, like a user filling in every field (or only the required ones) ──

async function value(f, required) {
  switch (f.kind) {
    case 'boolean': return true;
    case 'date': return '2026-09-15T00:00:00.000Z';
    case 'enum': return f.options[0].value;
    case 'number': return f.integer ? '2' : '1.5';
    case 'json': return f.jsonType === 'array' ? '["probe"]' : '{"probe": true}';
    case 'url': return 'https://example.test/hook';
    case 'ref': return target(f.lookup);
    case 'group': return filled(f.fields, false);
    case 'repeatable':
    case 'list': return [await filled(f.item.fields, required)];
    default: return f.name === 'name' ? TAG : `Probe ${f.name}`;
  }
}
const needed = (f) => !!(f.required || f.section?.required);
async function filled(fields, requiredOnly) {
  const out = emptyItem(fields);
  for (const f of fields) if (!requiredOnly || needed(f)) out[f.name] = await value(f, requiredOnly);
  return out;
}

// ── comparing ──

const at = (o, p) => p.split('.').reduce((c, k) => (c && typeof c === 'object' ? c[k] : undefined), o);
const same = (a, b) => String(a) === String(b) || (typeof a === 'number' && a === Number(b))
  || (/^\d{4}-\d{2}-\d{2}T/.test(String(a)) && Date.parse(a) === Date.parse(b));
/** Everything in `sent` that `back` does not have, or has otherwise. */
function lost(sent, back, where = '') {
  if (sent === null || typeof sent !== 'object') return same(sent, back) ? [] : [`${where}: sent ${JSON.stringify(sent)} → back ${JSON.stringify(back)}`];
  if (back === null || typeof back !== 'object') return [`${where}: sent ${JSON.stringify(sent).slice(0, 80)} → back ${JSON.stringify(back)}`];
  return Object.entries(sent).flatMap(([k, v]) => lost(v, back[k], Array.isArray(sent) ? `${where}[${k}]` : where ? `${where}.${k}` : k));
}
const exprPath = (e) => e?.path ?? e?.count ?? e?.dateTime ?? null;

// ── one resource ──

async function probeResource(area, route, config) {
  const { list, form, detail } = config;
  const address = `${API}${route}`;
  const l = await call('GET', `${address}?offset=0&limit=10`);
  note(area, 'list with X-Total-Count', l.status === 200 && l.headers.get('x-total-count') !== null, `${l.status}, X-Total-Count=${l.headers.get('x-total-count')}`);
  await Promise.all(list.sortOptions.flatMap((s) => ['asc', 'desc'].map(async (dir) => {
    const r = await call('GET', `${address}?limit=5&sort=${encodeURIComponent(toSortParam(s.key, dir))}`);
    note(area, `sort ${toSortParam(s.key, dir)}`, r.status === 200, why(r));
  })));
  await Promise.all([...list.filterFields, { key: list.card.searchParam, type: 'text' }].map(async (f) => {
    const condition = f.type === 'date' ? { field: f.key, type: 'date', from: '2026-01-01', to: '2026-12-31' } : { field: f.key, type: 'text', value: 'a' };
    const filters = toJsonPathFilters([condition], list.filterFields);
    const r = await call('GET', `${address}?limit=5&${filters.map((x) => `filter=${encodeURIComponent(x)}`).join('&')}`);
    note(area, `filter ${f.key}`, r.status === 200, `${why(r)} — ${filters.join(' ')}`);
  }));
  if (!form || !list.card.primaryAction) return l.json?.[0]?.id ?? null;

  // what a form checks, the service checks too, in words the form understands
  const refused = await call('POST', address, {});
  const required = (Object.entries(form.payload)).filter(([, n]) => !('const' in n) && !('now' in n) && !n.omitEmpty && !('lovRef' in n && !form.guard.some((g) => g.required === `${n.lovRef}.id`)) && !('object' in n)).map(([k]) => k);
  const problems = serverProblems(new ApiError('validation', '', { status: refused.status, detail: refused.json?.message }));
  const paths = fieldPaths(form, emptyItem(form.fields));
  note(area, 'an empty body is refused, every problem on a field', required.length === 0 || (refused.status === 400 && problems.length > 0
    && problems.every((p) => fieldFor(p.attribute, paths) || p.attribute.startsWith('@') || 'now' in (form.payload[p.attribute] ?? {}) || 'const' in (form.payload[p.attribute] ?? {}))), why(refused));

  const values = await filled(form.fields, false);
  const guard = guardError(form, values);
  if (guard) note(area, 'the form accepts its own values', false, guard);
  let body = buildPayload(form, values);
  let c = await call('POST', address, body);
  note(area, 'create with every field filled in', c.status === 201, why(c));
  if (c.status !== 201) {
    // the required fields only: is it one optional field, or creating as such?
    body = buildPayload(form, await filled(form.fields, true));
    c = await call('POST', address, body);
    note(area, 'create with the required fields only', c.status === 201, why(c));
    if (c.status !== 201) return null;
  }
  const { id } = c.json;
  const one = `${address}/${encodeURIComponent(id)}`;
  made.unshift(`${route}/${id}`);
  note(area, 'the answer has what was sent', notKept(form, body, c.json).length === 0, notKept(form, body, c.json).join(', '));
  // what has no page of its own in the app is only read as part of its list
  const record = detail ? (await call('GET', one)).json : (await call('GET', `${address}?limit=100`)).json.find((r) => r.id === id);
  const missing = lost(body, record).filter((d) => !/@type/.test(d));
  const [unnamed, gone] = [missing.filter((d) => /@referredType: /.test(d)), missing.filter((d) => !/@referredType: /.test(d))];
  note(area, 'the record has everything that was sent', gone.length === 0, gone.slice(0, 6).join(' | '));
  if (/@referredType/.test(JSON.stringify(body))) note(area, 'a reference says what it refers to', unnamed.length === 0, unnamed.slice(0, 6).join(' | '));
  const empty = Object.entries(list.rowFrom).filter(([, e]) => exprPath(e) && [undefined, null, ''].includes(at(record, exprPath(e)))).map(([k]) => k);
  note(area, 'every list column has a value', empty.length === 0, empty.join(', '));

  if (!form.edit) return id;
  const before = { ...emptyItem(form.fields), ...valuesFromRecord(form, record) };
  note(area, 'an edit without a change sends nothing', Object.keys(buildPatch(form, record, before, before)).length === 0, JSON.stringify(buildPatch(form, record, before, before)).slice(0, 300));
  const change = async (label, changed, expected) => {
    const now = (await call('GET', one)).json;
    const start = { ...emptyItem(form.fields), ...valuesFromRecord(form, now) };
    const patch = buildPatch(form, now, start, { ...start, ...changed(start) });
    const r = await call('PATCH', one, patch);
    const after = (await call('GET', one)).json;
    note(area, label, r.status === 200 && expected(after, patch, now), `${why(r).slice(0, 160)} ← ${JSON.stringify(patch).slice(0, 200)}`);
  };
  const fields = form.fields.filter((f) => form.edit.fields.includes(f.name));
  const texts = fields.filter((f) => ['text', 'textarea'].includes(f.kind) && !f.manualId);
  if (texts[0]) await change(`edit ${texts[0].name}`, () => ({ [texts[0].name]: 'Probe edited' }), (after) => after[texts[0].name] === 'Probe edited');
  const optional = texts.find((f) => !f.required);
  if (optional) await change(`clear ${optional.name}`, () => ({ [optional.name]: '' }), (after) => [undefined, null, ''].includes(after[optional.name]));
  const box = fields.find((f) => f.kind === 'boolean');
  if (box) await change(`untick ${box.name}`, () => ({ [box.name]: false }), (after) => after[box.name] === false);
  const lists = fields.filter((f) => f.kind === 'repeatable' && !f.minItems);
  if (lists[0]) {
    const attribute = Object.entries(form.payload).find(([, n]) => n.array === lists[0].name)[0];
    await change(`add to ${attribute}`, (start) => ({ [lists[0].name]: [...start[lists[0].name], { ...start[lists[0].name][0], __source: undefined }] }), (after, patch, now) => after[attribute].length === 2 && lost(now[attribute][0], after[attribute][0]).filter((d) => !/^version|href/.test(d)).length === 0);
    await change(`empty ${attribute}`, () => ({ [lists[0].name]: [] }), (after) => (after[attribute] ?? []).length === 0);
  }
  if ('lastUpdate' in record && texts[0]) {
    note(area, 'lastUpdate moves with an edit', Date.parse((await call('GET', one)).json.lastUpdate) > Date.parse(record.lastUpdate), record.lastUpdate);
  }
  const nameless = texts.find((f) => f.required);
  if (nameless) {
    const r = await call('PATCH', one, { [nameless.name]: null });
    const [p] = serverProblems(new ApiError('validation', '', { status: r.status, detail: r.json?.message }));
    note(area, 'a required attribute cannot be cleared, and the answer names it', r.status === 400 && p?.attribute === nameless.name, why(r));
    const long = await call('PATCH', one, { [nameless.name]: 'x'.repeat(300) });
    note(area, 'a text over the column length is refused', long.status === 400, why(long));
  }
  return id;
}

for (const [key, page] of Object.entries(app.pages)) {
  if (page.kind !== 'resource') continue;
  const { path: route } = app.services.find((s) => s.name === page.service);
  let id = null;
  try {
    id = await probeResource(key, route, page.config);
  } catch (e) {
    note(key, 'probe crashed', false, e.message);
  }
  for (const n of page.config.detail?.nested ?? []) {
    const nested = app.services.find((s) => s.name === n.service);
    if (!id) note(`${key} › ${n.tab}`, 'nested: needs a parent record', false, 'no parent id (empty list, no create)');
    else await probeResource(`${key} › ${n.tab}`, nested.path.replace(/\{[^}]+\}/, id), n).catch((e) => note(`${key} › ${n.tab}`, 'probe crashed', false, e.message));
  }
}
for (const route of made) {
  const d = await call('DELETE', `${API}${route}`);
  note(route.split('/')[1], 'delete', d.status === 204 || d.status === 202 || d.status === 404, why(d));
}

const gaps = rows.filter((r) => !r.ok && !r.known);
if (args.includes('--json')) {
  console.log(JSON.stringify(rows));
} else {
  const areas = new Map();
  for (const r of rows) areas.set(r.area, [...(areas.get(r.area) ?? []), r]);
  for (const [area, xs] of areas) {
    const open = xs.filter((x) => !x.ok && !x.known);
    console.log(`${open.length ? 'GAP ' : 'OK  '} ${area}  ${xs.filter((x) => x.ok).length}/${xs.length}`);
    for (const g of open) console.log(`       - ${g.check}: ${g.detail}`);
    for (const g of xs.filter((x) => x.known)) console.log(`       KNOWN ${g.check}: ${g.known} (${g.detail.slice(0, 160)})`);
  }
  console.log(`\n${rows.filter((r) => r.ok).length}/${rows.length} checks ok, ${rows.filter((r) => r.known).length} known, ${gaps.length} gap(s)`);
}
process.exit(gaps.length ? 1 : 0);
