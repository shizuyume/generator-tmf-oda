#!/usr/bin/env node
/**
 * What a generated app can enter and what it shows, over every IR in the cache.
 *
 *   node fe-neudela/tools/neudela-coverage.mjs [--verbose] [--only tmf620]
 *
 * Create: every attribute the API requires has a form control. A resource where one is missing gets
 * no create button; it must be in NOT_CREATABLE with the reason.
 * Record page: every attribute of the response is shown, down to the attributes of list entries;
 * lists inside entries are shown as text. What is not must be in NOT_SHOWN.
 */
import fs from 'node:fs';
import path from 'node:path';
import { IR_CACHE } from '../../shared/paths.mjs';
import { emitNeudelaSpec } from '../src/emitSpec.mjs';

const VERBOSE = process.argv.includes('--verbose');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';

/** `Resource.attribute` (required, no control) → why. */
const NOT_CREATABLE = {
  'IotDevice.category': 'the OAS declares a list of an empty schema (CategoryType): nothing says what an element holds',
};
/** `Resource.attribute` or `Resource.list.attribute` never shown → why. */
const NOT_SHOWN = {};

const wire = (f) => f.expose ?? f.name;
/** Every attribute path a config reads: `price`, `validFor.startDateTime` → `validFor`, `@valueSchemaLocation`. */
function pathsRead(value, out = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => (typeof v === 'string' ? out.add(v.split('.')[0]) : pathsRead(v, out)));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && ['path', 'count', 'dateTime', 'relativeTime', 'yesNo', 'oneOf', 'summary', 'join', 'refOf', 'key', 'source'].includes(k)) out.add(v.split('.')[0]);
      else pathsRead(v, out);
    }
  }
  return out;
}

const totals = { resources: 0, creatable: 0, attributes: 0, shown: 0 };
const problems = [];
const excused = [];
const report = (list, key, message, where) => {
  if (list[key]) excused.push(`${where} ${key}: ${list[key]}`);
  else problems.push(`${where} ${message}`);
};

for (const file of fs.readdirSync(IR_CACHE).filter((f) => f.endsWith('.ir.json') && f.startsWith(only)).sort()) {
  const ir = JSON.parse(fs.readFileSync(path.join(IR_CACHE, file), 'utf8'));
  const { spec } = emitNeudelaSpec(ir);
  const tmf = file.split('-')[0];
  for (const r of ir.resources) {
    const page = spec.app.pages[r.camelName];
    if (!page) continue;
    const { form, detail, list } = page.config;

    if (r.operations.create) {
      totals.resources += 1;
      const missing = (r.createShape?.required ?? []).filter((k) => !(k in form.payload));
      if (!missing.length) totals.creatable += 1;
      for (const k of missing) report(NOT_CREATABLE, `${r.name}.${k}`, `${r.name}: required ${k} has no form control`, tmf);
      if (!!list.card.primaryAction !== !missing.length) problems.push(`${tmf} ${r.name}: the create button does not match what can be entered`);
    }

    // a record without a page of its own (the hub of the Go service) is its row in the list
    const shown = pathsRead(detail ? { header: detail.header, overview: detail.overview } : list.rowFrom);
    if (detail) [detail.header.title, detail.header.description, detail.header.recordId].forEach((k) => shown.add(k));
    const technical = (n) => !detail && /^@|^href$/.test(n);
    const see = (names, seen, prefix) => {
      for (const n of names) {
        totals.attributes += 1;
        if (seen.has(n)) totals.shown += 1;
        else report(NOT_SHOWN, `${prefix}.${n}`, `${prefix}.${n} is not on the record page`, tmf);
      }
    };
    see([...r.fields.map(wire), ...(r.flattenedRefs ?? []).map((x) => x.name), ...(r.resourceRefs ?? []).map((x) => x.name)].filter((n) => !technical(n)), shown, r.name);
    for (const s of r.subResources ?? []) {
      const c = detail?.collections.find((x) => x.source === s.propertyName);
      if (!c) {
        if (!(detail?.nested ?? []).some((n) => n.tab === s.propertyName)) problems.push(`${tmf} ${r.name}.${s.propertyName} has no tab`);
        continue;
      }
      const inCard = pathsRead(c.card);
      const own = s.fields.filter((f) => !['refId', 'referredType'].includes(f.name)).map(wire);
      see([...own, ...(s.flattenedRefs ?? []).map((x) => x.name), ...(s.children ?? []).map((x) => x.propertyName)], inCard, `${r.name}.${s.propertyName}`);
    }
  }
}

console.log(`create       ${totals.creatable} of ${totals.resources} resources can be created from the app`);
console.log(`record page  ${totals.shown} of ${totals.attributes} response attributes are shown`);
if (VERBOSE || problems.length) for (const x of excused) console.log(`  known  ${x}`);
for (const p of problems.slice(0, VERBOSE ? Infinity : 30)) console.log(`  FAIL   ${p}`);
if (problems.length > 30 && !VERBOSE) console.log(`  … ${problems.length - 30} more (--verbose)`);
console.log(problems.length ? `${problems.length} gap(s)` : 'coverage OK');
process.exit(problems.length ? 1 : 0);
