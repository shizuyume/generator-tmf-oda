#!/usr/bin/env node
/**
 * The tables of option `normal: full` (rules N1 to N8 of docs/solution-engine/06-eksekusi.md).
 *
 *   node be-nest/tools/normal-check.mjs            the rules on a small API; with documents/ also what holds
 *                                                  for every spec, the tables of five of them (golden), and
 *                                                  the list in docs/solution-engine/07-normalisasi-daftar.md
 *   node be-nest/tools/normal-check.mjs --update   writes the golden file and the list again
 */
import fs from 'node:fs';
import path from 'node:path';
import { BE_NEST, DOCUMENTS, GENERATORS, REPO } from '../../shared/paths.mjs';
import { loadSpec } from '../../shared/ingest/loadSpec.mjs';
import { buildIR } from '../../shared/ir/buildIR.mjs';
import { snake } from '../../shared/ir/naming.mjs';
import { resolveComponentInputs } from '../../shared/ir/component.mjs';
import { joinNames, normalPlans, normalReport } from '../emit/normalPlan.mjs';
import { FIVE as TITLES, listOfTables } from './normal-doc.mjs';

const GOLDEN = path.join(BE_NEST, 'golden', 'normal-tables.txt');
const LIST = path.join(REPO, 'docs', 'solution-engine', '07-normalisasi-daftar.md');
const FIVE = Object.keys(TITLES);
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : `\n     ${detail}`}`);
};
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`);

async function plansOf(spec, options) {
  const loaded = await loadSpec(spec);
  const ir = buildIR(loaded, { databaseType: 'postgres', tmfNumber: '999' });
  const planned = normalPlans(loaded.doc, ir, options);
  return { ...planned, ...normalReport(planned.plans, planned.names) };
}

/** Table -> its columns and what they lead to, each table once. */
function tablesOf({ plans, names }) {
  const tables = new Map();
  for (const e of plans.flatMap(p => p.entities)) {
    const table = names.get(e.key).tableName;
    if (tables.has(table)) continue;
    const columns = new Map(e.columns.map(c => [snake(c.name), `${c.column?.type ?? 'timestamptz'}${c.column?.length ? `(${c.column.length})` : ''}`]));
    for (const r of e.relations) {
      const to = names.get(r.targetKey).tableName;
      if (r.joinColumn) columns.set(r.joinColumn, `-> ${to}`);
    }
    tables.set(table, { entity: e, columns });
  }
  return tables;
}

/* ── the rules ───────────────────────────────────────────────────────── */

const small = await plansOf(path.join(GENERATORS, 'shared', 'ir', 'testdata', 'parcel.oas.yaml'));
const tables = tablesOf(small);
const column = (table, name) => tables.get(table)?.columns.get(name);
const entity = table => tables.get(table)?.entity;
const relation = (table, property, kind) => entity(table)?.relations.find(r => r.property === property && (!kind || r.kind === kind));

same('N1, N8: JSON only where the spec gives no attributes', small.exceptions.filter(e => !e.table.startsWith('parcel_value')).map(e => `${e.table}.${e.column}`), [
  'parcel.extra', 'product_ref_or_value_product_characteristic.value_object', 'product_ref_or_value_product_characteristic_value.value_object',
  'characteristic.value_object', 'characteristic_value.value_object']);
check('N8: every exception has its reason', small.exceptions.every(e => e.reason && e.path));
same('N2: an object in an object is a row', [column('parcel', 'price_row_id'), column('price', 'tax_included_amount_id'), column('money', 'value')], ['-> price', '-> money', 'float']);
same('N2: at any depth', column('item_price', 'price_id'), '-> price');
same('N3: one table for every form', ['trading_name', 'given_name', 'name', 'referred_type'].map(c => column('party_ref_or_value', c)), ['varchar(255)', 'varchar(255)', 'varchar(255)', 'varchar(100)']);
same('N3: forms that differ in the elements of a list', [column('party_ref_or_value_other_name', 'full_name'), column('party_ref_or_value_other_name', 'trading_name')], ['varchar(255)', 'varchar(255)']);
same('N3: what they allow, together', entity('party_ref_or_value').columns.find(c => c.name === 'status').enumValues, ['active', 'away', 'closed']);
same('N3: subtypes of a discriminator', [column('contact_medium', 'phone_number'), column('contact_medium', 'email_address')], ['varchar(255)', 'varchar(255)']);
same('N3: a value of several kinds has a column for each', ['value', 'value_number', 'value_boolean', 'value_object'].map(c => column('characteristic', c)), ['text', 'numeric', 'boolean', 'jsonb']);
check('N3: … and rows for its list form', entity('characteristic_value')?.list && relation('characteristic', 'valueList').wire === 'value');
same('N4: a list of itself is in the same table', [relation('parcel_item', 'item').kind, column('parcel_item', 'root_id')], ['self-many', '-> parcel_item']);
check('N4: … where a row inside of another one has no other owner', relation('parcel_item', 'owner').nullable && !relation('item_price', 'owner').nullable);
same('N4: also under a reference', [relation('product_ref_or_value', 'part').kind, column('product_ref_or_value', 'sort_order')], ['self-many', 'int']);
check('N4: a record is never a row inside of another one', !entity('depot').relations.some(r => r.kind === 'self-many') && relation('depot_near', 'near').kind === 'self-many');
same('N5: itself again through something else is a reference', [column('product_relationship', 'product_id'), relation('product_relationship', 'product').refused],
  ['-> product_ref', ['serialNumber', 'part', 'productRelationship', 'productCharacteristic', 'attachment']]);
same('N5: … also when what is between has no id', small.references.map(r => r.path), ['Parcel.item.product.productRelationship.product', 'Parcel.relatedParty.party.relatedParty.party']);
same('N6: a list of plain values is rows', [column('parcel_label', 'value'), column('parcel_label', 'sort_order'), column('parcel_reading', 'value'), column('parcel_label', 'owner_id')], ['varchar(255)', 'int', 'float', '-> parcel']);
same('N7: a reference to a record of this API is a row that is checked', [column('parcel', 'depot_id'), relation('parcel', 'depot').checks, column('depot_ref', 'name')], ['-> depot_ref', 'Depot', 'varchar(255)']);
check('a resource as a value is no reference', relation('parcel_search', 'criteria').checks === undefined && column('parcel_value', 'weight') === 'float');
same('names of the spec go before ours', ['price_id', 'price_row_id'].map(c => column('parcel', c)), ['varchar(100)', '-> price']);
same('… for the columns of rows as well', ['owner', 'owner_id', 'parent_id', 'parent_row_id', 'sort_order', 'row_order'].map(c => column('parcel_item', c)),
  ['varchar(255)', '-> parcel', '-> depot_ref', '-> parcel_item', 'int', 'int']);
same('names in JSON that are none in code', entity('parcel').columns.filter(c => c.expose && !c.expose.match(/^@(type|base|schema)/)).map(c => [c.name, c.expose]), [['nbIoT', 'NB-IoT'], ['atNote', '@note']]);
same('the content of a file has no limit', column('attachment', 'content'), 'text');
same('joined names say things once', [joinNames('ProductOrderItem', 'itemPrice'), joinNames('Price', 'price'), joinNames('Parcel', 'item')], ['ProductOrderItemPrice', 'PricePrice', 'ParcelItem']);

const one = await plansOf(path.join(GENERATORS, 'shared', 'ir', 'testdata', 'parcel.oas.yaml'), { only: ['ParcelSearch'] });
const all = new Map([...small.names].map(([k, n]) => [k, n.tableName]));
check('some of the resources: the same names, no check of what is not there', one.plans.length === 1
  && [...one.names].every(([k, n]) => all.get(k) === n.tableName) && one.plans[0].entities[0].relations.every(r => !r.checks));

/* ── every spec ──────────────────────────────────────────────────────── */

function problemsOf(planned) {
  const out = [...planned.errors.filter(e => !/over PostgreSQL's/.test(e))]; // the bridge shortens those
  const keys = new Map(planned.plans.flatMap(p => p.entities).map(e => [e.key, e]));
  const shapes = new Map();
  for (const e of keys.values()) {
    const { tableName, className } = planned.names.get(e.key);
    const columns = [...e.columns.map(c => snake(c.name)), ...e.relations.filter(r => r.joinColumn).map(r => r.joinColumn)];
    if (new Set(columns).size !== columns.length) out.push(`${tableName}: two columns of the same name`);
    if (e.kind === 'child' && e.relations.filter(r => r.kind === 'many-to-one-owner').length !== 1) out.push(`${tableName}: no owner`);
    if (e.columns.some(c => /json/.test(c.column?.type ?? '') && !c.reason)) out.push(`${tableName}: JSON without a reason`);
    for (const r of e.relations) if (!keys.has(r.targetKey)) out.push(`${e.key}.${r.property}: leads nowhere`);
    // whatever shares a table is the same, down to the last row below it
    const shape = JSON.stringify([columns, e.relations.map(r => [r.property, r.refused, planned.names.get(r.targetKey)?.className])]);
    if (shapes.has(className) && shapes.get(className) !== shape) out.push(`${tableName}: shared by what differs (${e.key})`);
    shapes.set(className, shape);
  }
  return out;
}

if (fs.existsSync(DOCUMENTS)) {
  let specs = 0;
  let most = [0];
  const reasons = new Map();
  const problems = [];
  const golden = [];
  const list = [];
  for (const api of fs.readdirSync(DOCUMENTS)) {
    for (const version of fs.readdirSync(path.join(DOCUMENTS, api))) {
      const at = `${api}/${version}`;
      let planned;
      try {
        planned = await plansOf(resolveComponentInputs(path.join(DOCUMENTS, api, version)).spec);
      } catch (err) {
        if (!/No spec file|Token "int"/.test(err.message)) problems.push(`${at}: ${err.message}`); // tmf685 is no valid YAML
        list.push({ at, error: err.message });
        continue;
      }
      specs++;
      problems.push(...problemsOf(planned).map(p => `${at} ${p}`));
      for (const e of planned.exceptions) reasons.set(e.reason, (reasons.get(e.reason) ?? 0) + 1);
      const found = tablesOf(planned);
      if (found.size > most[0]) most = [found.size, at];
      if (FIVE.includes(at)) golden.push([at, found, planned]);
      list.push({ at, tables: found.size, ...planned });
    }
  }
  check(`${specs} specs: every table has its place, and what shares one is the same`, specs > 100 && !problems.length, problems.slice(0, 10).join('\n     '));
  console.log(`     most tables: ${most[0]} (${most[1]}); JSON columns: ${[...reasons].map(([r, n]) => `${n} ${r}`).join('; ')}`);

  const text = golden.sort((a, b) => FIVE.indexOf(a[0]) - FIVE.indexOf(b[0])).map(([at, found, planned]) => [
    `# ${at}: ${found.size} tables, ${planned.exceptions.length} JSON columns`,
    ...[...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, t]) => `${name}: ${[...t.columns].map(([c, type]) => `${c} ${type}`).join(', ')}`),
    ...planned.exceptions.map(e => `JSON ${e.table}.${e.column}: ${e.path}`),
    ...planned.references.map(r => `reference ${r.path}: ${r.table}`), '',
  ].join('\n')).join('\n');
  for (const [file, now, what] of [[GOLDEN, text, `the tables of ${FIVE.join(', ')} == golden`], [LIST, listOfTables(list), 'the list of tables in docs/ is current']]) {
    if (process.argv.includes('--update')) {
      fs.writeFileSync(file, now);
      console.log(`written: ${path.relative(REPO, file)}`);
      continue;
    }
    const want = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n') : [];
    const got = now.split('\n');
    const differ = [...got.filter(l => !want.includes(l)).map(l => `+ ${l}`), ...want.filter(l => !got.includes(l)).map(l => `- ${l}`)];
    check(`${what} (else: --update)`, !differ.length, differ.slice(0, 12).map(l => l.slice(0, 200)).join('\n     '));
  }
} else console.log('SKIP every spec: no documents/');

console.log(failed ? `\n${failed} check(s) failed` : '\nall normal-form checks passed');
process.exit(failed ? 1 : 0);
