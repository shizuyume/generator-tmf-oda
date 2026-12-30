/**
 * bff/v1: combined views and simple actions (docs/solution-engine/kontrak/bff-api.md, 3).
 *
 * `define` checks a file and turns it into what the service carries out (platform/bff, Definitions) and the
 * portal makes forms of: in the language of the application, reads in the order they need each other. Without
 * the lists of what the components can do it only checks the shape; with them everything that is named.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { GENERATORS } from '../paths.mjs';

const need = createRequire(path.join(GENERATORS, 'package.json'));
const Ajv = need('ajv/dist/2020').default;
const schema = JSON.parse(fs.readFileSync(path.join(GENERATORS, 'shared', 'bff', 'bff.schema.json'), 'utf8'));
let compiled;
const fits = (doc) => { compiled ??= new Ajv({ allErrors: true, strict: false }).compile(schema); return compiled(doc) ? [] : compiled.errors; };

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (v === undefined || v === null ? [] : [v].flat());
const OPERATIONS = ['times', 'plus', 'minus'];
const NUMBERS = ['number', 'integer', 'money', 'quantity'];
const PARTS = {
  money: { value: 'number', unit: 'text' }, quantity: { amount: 'number', units: 'text' },
  period: { startDateTime: 'datetime', endDateTime: 'datetime' }, reference: { id: 'text', name: 'text', '@referredType': 'text' },
};
const FLOW = 'Pekerjaan yang mengubah lebih dari satu hal, menunggu, atau harus bisa dibatalkan ditulis sebagai alur (flow/v1).';

/** The steps of a path without what chooses a row: relatedParty[role=Customer].id → relatedParty, id. */
const stepsOf = (text) => [...String(text).matchAll(/([@A-Za-z_][@A-Za-z0-9_-]*)((?:\[[^\]]*\])?)(?:\.|$)/g)].map(([, key, row]) => ({ key, one: /\[[^\]]+\]/.test(row) }));

/** Every path in a value, a condition or a calculation. */
function paths(x, out = []) {
  if (Array.isArray(x)) for (const v of x) paths(v, out);
  if (!isObject(x) || 'value' in x) return out;
  for (const key of ['from', 'each', 'field', 'some', 'every', 'none', 'sum']) if (typeof x[key] === 'string') out.push(x[key]);
  if (typeof x.text === 'string') for (const [, p] of x.text.matchAll(/\{([^{}]+)\}/g)) out.push(p);
  for (const [key, v] of Object.entries(x)) {
    if (OPERATIONS.includes(key) || key === 'of') for (const part of list(v)) if (typeof part === 'string') out.push(part);
    if (isObject(v) || Array.isArray(v)) paths(v, out);
  }
  return out;
}

/**
 * @param {object} doc one file of bff/v1
 * @param {{ language?: string, capabilities?: Record<string, object> }} [given] capabilities by component
 * @returns {{ views: object[], actions: object[], problems: { at: string, message: string, fix?: string }[] }}
 */
export function define(doc, { language = 'id', capabilities } = {}) {
  const problems = [];
  const say = (at, message, fix) => { problems.push({ at, message, ...(fix ? { fix } : {}) }); };
  for (const [i, action] of list(doc?.actions).entries()) {
    if (Array.isArray(action?.write)) say(`actions[${i}].write`, `${action.name ?? 'aksi ini'} menulis ${action.write.length} kali; aksi BFF hanya boleh menulis satu kali.`, FLOW);
    else if (isObject(action) && !action.write) say(`actions[${i}]`, `${action.name ?? 'aksi ini'} tidak menulis apa pun.`, 'Tambahkan `write`, atau jadikan tampilan (`views`) bila hanya membaca.');
  }
  if (!problems.length) {
    for (const e of fits(doc)) {
      const at = e.instancePath.slice(1).split('/').reduce((p, s) => (/^\d+$/.test(s) ? `${p}[${s}]` : p ? `${p}.${s}` : s), '');
      if (['anyOf', 'oneOf', 'if'].includes(e.keyword)) continue; // what is inside of them says more
      say(at || 'file', e.keyword === 'additionalProperties' ? `"${e.params.additionalProperty}" tidak dikenal di sini.` : `bentuknya tidak sesuai: ${e.message}.`);
    }
    if (!problems.length && fits(doc).length) say('file', 'bentuknya tidak sesuai bff.schema.json.');
  }
  if (problems.length) return { views: [], actions: [], problems };

  const has = (name) => { const [component, resource] = name.split('.'); return capabilities?.[component]?.resources?.[resource]; };
  const label = (l) => (typeof l === 'string' ? l : l?.[language] ?? Object.values(l ?? {})[0]);

  /** A question with everything a form needs, its name first. A view is asked by a page and not by a form. */
  const question = (name, q, at, form) => {
    const to = list(q.to);
    if (capabilities) for (const target of to) if (!has(target)) say(`${at}.to`, `${target} tidak ada di aplikasi ini.`, near(target, resources()));
    const title = label(q.title) ?? (to.length === 1 ? has(to[0])?.title : undefined);
    if (form && !title && (capabilities || q.type !== 'reference')) say(at, `isian "${name}" belum punya judul.`, 'Tambahkan `title`.');
    const out = { name, type: q.type, title: title ?? name };
    if (q.help) out.help = label(q.help);
    for (const key of ['required', 'default', 'min', 'max', 'maxLength', 'maxRows']) if (q[key] !== undefined) out[key] = q[key];
    if (q.options) out.options = q.options.map((o) => ({ value: o.value, title: label(o.title) }));
    if (to.length) out.to = to;
    if (q.of) out.of = Object.entries(q.of).map(([n, inner]) => question(n, inner, `${at}.of.${n}`, form));
    return out;
  };
  const resources = () => Object.entries(capabilities ?? {}).flatMap(([c, l]) => Object.keys(l.resources ?? {}).map((r) => `${c}.${r}`));

  // ── what a path leads to ──
  const value = (type, more = {}) => ({ type, ...more });
  // one that is not there was said already; what is made of it is not wrong as well
  const record = (names) => (names.every(has) ? { type: 'record', names } : value('any'));
  const asked = (questions) => ({ type: 'object', fields: Object.fromEntries(questions.map((q) => [q.name, q.type === 'list' ? { type: 'list', of: asked(q.of) } : value(q.type, { to: q.to })])) });
  const typed = (f) => (f.type === 'list' ? { type: 'list', of: { type: 'object', fields: Object.fromEntries(Object.entries(f.of).map(([k, v]) => [k, typed(v)])) } } : value(f.type, { to: list(f.to) }));
  const inside = (node, key) => {
    if (node.type === 'list') return inside(node.of, key);
    if (node.type === 'object') return node.fields[key];
    if (node.type === 'record') {
      if (key === 'id') return value('text');
      if (node.extra?.[key]) return node.extra[key];
      const f = node.names.map((n) => has(n)?.fields?.[key]).find(Boolean);
      return f && typed(f);
    }
    const part = PARTS[node.type]?.[key];
    return part && value(part);
  };
  /** The value at a path, and whether there may be several. undefined, and it was said, when there is none. */
  const at = (scope, text, where) => {
    const steps = stepsOf(text);
    let node = scope[steps[0]?.key], many = false, so = steps[0]?.key;
    if (!node) { say(where, `"${text}": tidak ada "${so ?? text}" di sini.`, `Yang bisa dipakai: ${Object.keys(scope).join(', ')}.`); return undefined; }
    if (node.type === 'any') return { node, many };
    for (const { key, one } of steps.slice(1)) {
      many ||= node.type === 'list';
      const next = inside(node, key);
      if (!next) { say(where, `"${text}": "${so}" tidak punya isian "${key}".`, near(key, keysOf(node))); return undefined; }
      node = one && next.type === 'list' ? next.of : next;
      so = `${so}.${key}`;
      if (node.type === 'any') return { node, many };
    }
    return { node, many: many || node.type === 'list' };
  };
  const keysOf = (node) => {
    if (node.type === 'list') return keysOf(node.of);
    if (node.type === 'object') return Object.keys(node.fields);
    if (node.type === 'record') return ['id', ...Object.keys(node.extra ?? {}), ...node.names.flatMap((n) => Object.keys(has(n)?.fields ?? {}))];
    return Object.keys(PARTS[node.type] ?? {});
  };

  /** Checks a value and gives its type; undefined when nothing can be said. */
  const typeOf = (scope, v, where) => {
    if (!isObject(v)) return value({ number: 'number', boolean: 'boolean' }[typeof v] ?? 'text', { plain: true });
    if ('from' in v) {
      const got = at(scope, v.from, where);
      if (got && ['count'].includes(v.take)) return value('integer');
      if (got?.many && !v.take && got.node.type !== 'list') say(where, `"${v.from}" bisa berisi beberapa nilai.`, 'Pilih satu dengan `take`: first, last, sum, min, atau max.');
      return got?.node;
    }
    if ('text' in v) { for (const p of paths(v)) at(scope, p, where); return value('text'); }
    if ('each' in v) {
      const got = at(scope, v.each, where);
      if (!got) return undefined;
      if (got.node.type !== 'list') { say(where, `"${v.each}" bukan daftar.`); return undefined; }
      const inner = { ...scope, item: got.node.of };
      if (v.when) condition(inner, v.when, `${where}.when`);
      if (isObject(v.as) && !['from', 'text', 'value', 'each'].some((k) => k in v.as)) return { type: 'list', of: { type: 'object', fields: Object.fromEntries(Object.entries(v.as).map(([k, x]) => [k, typeOf(inner, x, `${where}.as.${k}`) ?? value('any')])) } };
      return { type: 'list', of: typeOf(inner, v.as, `${where}.as`) ?? value('any') };
    }
    return value('any');
  };
  const condition = (scope, c, where) => {
    for (const part of [...list(c.all), ...list(c.any)]) condition(scope, part, where);
    const rows = c.some ?? c.every ?? c.none;
    if (rows) {
      const got = at(scope, rows, where);
      if (got && got.node.type !== 'list') say(where, `"${rows}" bukan daftar.`);
      else if (got) condition({ ...scope, item: got.node.of }, c.where, where);
    }
    if (c.field) at(scope, c.field, where);
    for (const side of Object.values(c)) for (const x of list(side)) if (isObject(x) && 'from' in x) typeOf(scope, x, where);
  };
  const number = (scope, x, where) => {
    const is = (got, what) => { if (got && got.node.type !== 'any' && !NUMBERS.includes(got.node.type)) say(where, `"${what}" bukan angka.`); else if (got?.many) say(where, `"${what}" bisa berisi beberapa nilai.`, 'Jumlahkan dengan { sum: <daftar>, of: … }.'); };
    if (typeof x === 'number') return;
    if (typeof x === 'string') { is(at(scope, x, where), x); return; }
    if ('from' in x) { const node = typeOf(scope, x, where); if (node) is({ node, many: false }, x.from); return; }
    if ('sum' in x) {
      const got = at(scope, x.sum, where);
      if (!got) return;
      if (got.node.type !== 'list') { say(where, `"${x.sum}" bukan daftar.`); return; }
      const inner = { ...scope, item: got.node.of };
      if (x.when) condition(inner, x.when, where);
      number(inner, x.of, where);
      return;
    }
    for (const op of OPERATIONS) for (const part of list(x[op])) number(scope, part, where);
  };
  const alike = (given, wanted) => {
    if (wanted?.type === 'reference' && wanted.to?.length && !wanted.to.every(has)) return true;
    if (!given || !wanted || given.type === 'any' || wanted.type === 'any') return true;
    if (given.type === 'record') given = value('reference', { to: given.names });
    if (wanted.type === 'reference' && given.type === 'reference') return !given.to?.length || !wanted.to?.length || given.to.some((t) => wanted.to.includes(t));
    if (NUMBERS.includes(wanted.type)) return NUMBERS.includes(given.type);
    if (wanted.type === 'reference') return given.type === 'text' && !given.plain;
    if (['text', 'choice'].includes(wanted.type)) return ['text', 'choice'].includes(given.type) || given.plain;
    if (['date', 'datetime'].includes(wanted.type)) return ['date', 'datetime'].includes(given.type) || given.plain;
    return given.type === wanted.type;
  };

  // ── reads, in the order they need each other ──
  const reads = (given, scope, must, where) => {
    const names = Object.keys(given ?? {});
    const each = (n) => given[n].each;
    const needs = (n) => {
      const own = given[n], used = new Set();
      for (const p of [...(own.each ? [own.each] : []), ...paths([own.id, own.where].filter(isObject)), ...Object.values(own.where ?? {}).flatMap((v) => paths(v))]) {
        const [root, next] = stepsOf(p);
        if (names.includes(root?.key) && root.key !== n) used.add(root.key);
        if (root?.key === 'item' && own.each && names.includes(next?.key) && each(next.key) === own.each && next.key !== n) used.add(next.key);
      }
      return [...used];
    };
    const order = [], after = Object.fromEntries(names.map((n) => [n, needs(n)]));
    for (let left = names; left.length;) {
      const now = left.filter((n) => after[n].every((o) => order.includes(o)));
      if (!now.length) { say(where, `bacaan ${left.join(', ')} saling menunggu.`); break; }
      order.push(...now);
      left = left.filter((n) => !now.includes(n));
    }
    const all = { ...scope }, lost = new Set();
    const out = order.map((n) => {
      const own = given[n], here = `${where}.${n}`, r = { name: n, required: own.required ?? must };
      if (after[n].length) r.after = after[n];
      const about = [...list(own.get), own.find, own.stats].filter(Boolean);
      if (capabilities) for (const name of about) if (!has(name)) say(here, `${name} tidak ada di aplikasi ini.`, near(name, resources()));
      if (own.get) {
        r.get = list(own.get);
        r.id = own.id;
        let inner = all;
        if (own.each && lost.has(own.each)) { r.each = own.each; return r; }
        if (own.each) {
          r.each = own.each;
          const rows = capabilities && at(all, own.each, `${here}.each`);
          inner = { ...all, item: value('any') };
          if (rows && rows.node.type !== 'list') {
            say(`${here}.each`, `"${own.each}" bukan daftar.`);
            lost.add(own.each);
          } else if (rows) {
            inner = { ...all, item: rows.node.of };
            const row = rows.node.of, extra = record(r.get);
            if (row.type === 'object') row.fields[n] = extra; else row.extra = { ...row.extra, [n]: extra };
          }
        }
        if (capabilities) {
          const id = typeOf(inner, own.id, `${here}.id`);
          if (id && !alike(id, value('reference', { to: r.get }))) say(`${here}.id`, `bukan rujukan ke ${r.get.join(' atau ')}.`, id.of?.fields?.this ? `Barisnya sendiri yang rujukan: tulis ${own.id.from}.this.` : undefined);
        }
        if (!own.each) all[n] = record(r.get);
        return r;
      }
      const name = own.find ?? own.stats, [component] = name.split('.');
      r[own.find ? 'find' : 'stats'] = name;
      for (const key of ['where', 'sort', 'limit', 'sum', 'by', 'date', 'per', 'last']) if (own[key] !== undefined) r[key] = own[key];
      const query = capabilities?.[component]?.queries?.[`${name}.find`], fields = has(name)?.fields ?? {};
      if (capabilities && has(name)) {
        if (!query) say(here, `${name} tidak bisa dicari.`);
        for (const [key, v] of Object.entries(own.where ?? {})) {
          const got = typeOf(all, v, `${here}.where.${key}`);
          if (key === 'id') continue;
          if (!fields[key]) say(`${here}.where.${key}`, `${name} tidak punya isian "${key}".`, near(key, query?.filters ?? []));
          else if (query && !query.filters.includes(key)) say(`${here}.where.${key}`, `${name} tidak bisa dicari menurut "${key}".`, `Yang bisa: ${query.filters.join(', ')}.`);
          else if (!alike(got, typed(fields[key]))) say(`${here}.where.${key}`, `jenis nilainya tidak cocok dengan "${key}".`);
        }
        const sorted = own.sort?.replace(/^-/, '');
        if (sorted && !fields[sorted]) say(`${here}.sort`, `${name} tidak punya isian "${sorted}".`, near(sorted, Object.keys(fields)));
        for (const [key, types] of [['sum', NUMBERS], ['by', ['choice', 'text', 'boolean', 'reference']], ['date', ['date', 'datetime']]]) {
          if (!own[key]) continue;
          const [first, second] = own[key].split('.');
          const f = fields[own[key]] ?? (second ? fields[first]?.of?.[second] : undefined);
          if (!f || !types.includes(f.type)) say(`${here}.${key}`, `${name} tidak bisa dihitung menurut "${own[key]}".`, near(own[key], Object.keys(fields).filter((k) => types.includes(fields[k].type))));
        }
      }
      all[n] = own.find ? { type: 'list', of: record([name]) } : value('any');
      return r;
    });
    return { out, scope: all };
  };

  const twice = (items, where) => { for (const [i, x] of items.entries()) if (items.findIndex((o) => o.name === x.name) < i) say(`${where}[${i}]`, `nama "${x.name}" dipakai dua kali.`); };
  const base = (questions) => ({ ask: asked(questions), by: { type: 'object', fields: { id: value('text'), name: value('text') } }, now: value('datetime') });
  const rights = (reading, action) => [...new Set([...reading.flatMap((r) => [...list(r.get), r.find, r.stats].filter(Boolean)).map((n) => capabilities?.[n.split('.')[0]]?.queries?.[`${n}.find`]?.permission),
    action && capabilities?.[action.split('.')[0]]?.actions?.[action]?.permission].filter(Boolean))].sort();

  const views = list(doc.views).map((v, i) => {
    const here = `views[${i}]`;
    const ask = Object.entries(v.ask ?? {}).map(([n, q]) => question(n, q, `${here}.ask.${n}`, false));
    const { out } = reads(v.read, base(ask), false, `${here}.read`);
    return { name: v.name, ...(v.title ? { title: label(v.title) } : {}), ask, read: out, ...(capabilities ? { rights: rights(out) } : {}) };
  });
  twice(views, 'views');

  const actions = list(doc.actions).map((a, i) => {
    const here = `actions[${i}]`;
    const ask = Object.entries(a.ask ?? {}).map(([n, q]) => question(n, q, `${here}.ask.${n}`, true));
    const { out: read, scope } = reads(a.read, base(ask), true, `${here}.read`);
    const need = list(a.need).map((n, k) => {
      if (capabilities) condition(scope, n.when, `${here}.need[${k}]`);
      if (n.at && !n.at.startsWith('ask.')) say(`${here}.need[${k}].at`, `"${n.at}" bukan isian.`, 'Tulis ask.<isian>.');
      return { when: n.when, else: label(n.else), ...(n.at ? { at: n.at } : {}) };
    });
    const computed = {};
    scope.computed = { type: 'object', fields: computed };
    const compute = Object.entries(a.compute ?? {}).map(([name, how]) => {
      if (capabilities) number(scope, how, `${here}.compute.${name}`);
      computed[name] = value('any');
      return { name, how };
    });
    if (capabilities) write(a, scope, `${here}.write`);
    return { name: a.name, title: label(a.title), ...(a.hint ? { hint: label(a.hint) } : {}), ...(a.icon ? { icon: a.icon } : {}), ask, read, need, compute, write: a.write, ...(capabilities ? { rights: rights(read, a.write.action) } : {}) };
  });
  twice(actions, 'actions');

  function write(a, scope, where) {
    const [component, resource] = a.write.action.split('.');
    const can = capabilities[component], action = can?.actions?.[a.write.action];
    if (!action || action.hidden) {
      say(`${where}.action`, `${a.write.action} tidak ada di aplikasi ini.`, near(a.write.action, Object.values(capabilities).flatMap((l) => Object.keys(l.actions ?? {}).filter((n) => !l.actions[n].hidden))));
      return;
    }
    if (can.server) say(`${where}.action`, `${component} adalah sistem lain, yang jawabannya bisa hilang di jalan.`, FLOW);
    if (action.retired) say(`${where}.action`, `${a.write.action} sudah pensiun.`, action.retired.instead ? `Pakai ${action.retired.instead}.` : undefined);
    inputs(a.write.input, action.input, scope, `${where}.input`, `${resource}: ${action.title}`);
  }
  function inputs(given, wanted, scope, where, what) {
    for (const [key, v] of Object.entries(given)) {
      const got = typeOf(scope, v, `${where}.${key}`);
      if (!wanted[key]) { say(`${where}.${key}`, `"${what}" tidak punya isian "${key}".`, near(key, Object.keys(wanted))); continue; }
      if (wanted[key].type === 'list' && got?.type === 'list' && got.of?.type === 'object' && isObject(v.as)) {
        // the rows are written here, so what is in them is checked by name
        inputs(v.as, wanted[key].of, { ...scope, item: at(scope, v.each, `${where}.${key}`)?.node.of ?? value('any') }, `${where}.${key}.as`, wanted[key].title);
      } else if (!alike(got, typed(wanted[key]))) say(`${where}.${key}`, `jenis nilainya tidak cocok dengan "${wanted[key].title}".`);
    }
    for (const [key, f] of Object.entries(wanted)) if (f.required && f.default === undefined && !(key in given)) say(where, `"${what}" membutuhkan "${key}" (${f.title}).`);
  }

  const seen = new Set(); // rows of a list are looked at twice
  return { views, actions, problems: problems.filter((p) => { const k = `${p.at} ${p.message}`; return !seen.has(k) && seen.add(k); }) };
}

/** What somebody may have meant. */
function near(name, all) {
  const distance = (a, b) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) for (let j = 1, last = i - 1, x = (row[0] = i); j <= b.length; j++) { x = Math.min(row[j] + 1, row[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1)); last = row[j]; row[j] = x; }
    return row[b.length];
  };
  const best = [...new Set(all)].map((o) => [distance(name.toLowerCase(), o.toLowerCase()), o]).sort(([a], [b]) => a - b)[0];
  if (best && best[0] <= Math.max(2, name.length / 3)) return `mungkin maksudnya ${best[1]}`;
  return all.length && all.length <= 12 ? `yang ada: ${[...new Set(all)].join(', ')}` : undefined;
}
