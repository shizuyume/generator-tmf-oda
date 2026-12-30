#!/usr/bin/env node
/**
 * Combined views and simple actions (bff/v1): the example passes, and what cannot work is refused, with its
 * place and what to do about it.
 *
 *   node generators/shared/tools/bff-check.mjs            no install, no Go
 *   node generators/shared/tools/bff-check.mjs --update   records what the example becomes
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { GENERATORS, REPO } from '../paths.mjs';
import { define } from '../bff/define.mjs';

const yaml = createRequire(path.join(GENERATORS, 'package.json'))('js-yaml');
const BFF = path.join(GENERATORS, 'shared', 'bff');
const CONTRACT = path.join(REPO, 'docs', 'solution-engine', 'kontrak');
const text = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

let failures = 0, checks = 0;
function say(ok, label, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`FAIL  ${label}${detail === undefined ? '' : `\n        ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
}

if (fs.existsSync(CONTRACT)) {
  for (const [ours, theirs] of [['bff.schema.json', 'bff.schema.json'], ['testdata/example.bff.yaml', 'bff.example.yaml']]) {
    say(text(path.join(BFF, ours)) === text(path.join(CONTRACT, theirs)), `shared/bff/${ours} is docs/solution-engine/kontrak/${theirs}`);
  }
}

const capabilities = Object.fromEntries(JSON.parse(text(path.join(BFF, 'testdata', 'capabilities.json'))).map((l) => [l.component, l]));
const example = yaml.load(text(path.join(BFF, 'testdata', 'example.bff.yaml')));

// ── the example ──
const made = define(example, { capabilities });
say(!made.problems.length, 'the example is right', made.problems);
say(isDeepStrictEqual(made, define(structuredClone(example), { capabilities })), 'the same input gives the same output');
const recorded = path.join(BFF, 'testdata', 'example.defs.json');
const now = `${JSON.stringify({ views: made.views, actions: made.actions }, null, 2)}\n`;
if (process.argv.includes('--update')) fs.writeFileSync(recorded, now);
say(fs.existsSync(recorded) && text(recorded) === now, 'the example becomes testdata/example.defs.json (--update after an intended change)');
const [, summary] = made.views, [order] = made.actions;
say(isDeepStrictEqual(summary.read.map((r) => [r.name, r.after ?? []]), [['order', []], ['customer', ['order']], ['bills', ['order']]]), 'a read waits for the ones it needs', summary.read);
say(isDeepStrictEqual(order.read.map((r) => [r.name, r.after ?? [], r.required]), [['offer', [], true], ['price', ['offer'], true]]), 'what an action reads is required, in its order', order.read);
say(isDeepStrictEqual(order.rights, ['catalog:productOffering:list', 'catalog:productOfferingPrice:list', 'order:productOrder:create']), 'an action says which rights it takes', order.rights);
say(!define(example).problems.length, 'without the lists the shape is checked', define(example).problems);
const english = structuredClone(example);
english.actions[0].title = { id: 'Buat pesanan', en: 'Place an order' };
say(define(english, { capabilities, language: 'en' }).actions[0].title === 'Place an order', 'texts are in the language of the application');

// ── what cannot work ──
const refused = (what, change, at, says, fix) => {
  const broken = structuredClone(example);
  change(broken.actions[0], broken.views[0], broken);
  const { problems } = define(broken, { capabilities });
  const found = problems.find((p) => p.at === at && p.message.includes(says) && (!fix || p.fix?.includes(fix)));
  say(found && problems.length <= 2, `refuses ${what}`, problems.length ? problems : 'nothing was found');
};
const twoWrites = (a) => { a.write = [a.write, { action: 'bill.customerBill.issue', input: {} }]; };
refused('two writes', twoWrites, 'actions[0].write', 'hanya boleh menulis satu kali', 'alur (flow/v1)');
refused('an action that writes nothing', (a) => { delete a.write; }, 'actions[0]', 'tidak menulis apa pun', 'views');
refused('another way to write', (a) => { a.then = a.write; }, 'actions[0]', '"then" tidak dikenal');
refused('an unknown component', (a) => { a.read.offer.get = 'katalog.productOffering'; }, 'actions[0].read.offer', 'tidak ada di aplikasi ini', 'catalog.productOffering');
refused('a resource with a typing mistake', (_, v) => { v.read.bills.find = 'bill.customerBil'; }, 'views[0].read.bills', 'tidak ada di aplikasi ini', 'bill.customerBill');
refused('a condition on what cannot be searched', (_, v) => { v.read.orders.where = { total: 5 }; }, 'views[0].read.orders.where.total', 'tidak bisa dicari menurut', 'customer');
refused('a condition of another kind', (_, v) => { v.read.orders.where = { customer: 5 }; }, 'views[0].read.orders.where.customer', 'tidak cocok');
refused('a sort by nothing', (_, v) => { v.read.orders.sort = '-creationDat'; }, 'views[0].read.orders.sort', 'tidak punya isian', 'creationDate');
refused('a sum of what is no number', (_, v) => { v.read.ordered.sum = 'state'; }, 'views[0].read.ordered.sum', 'tidak bisa dihitung', 'total');
refused('a question nobody asks', (a) => { a.write.input.customer = { from: 'ask.costumer' }; }, 'actions[0].write.input.customer', 'tidak punya isian "costumer"', 'customer');
refused('a field a record does not have', (a) => { a.compute.total.of.times[1].from = 'item.price.prise'; }, 'actions[0].compute.total', 'tidak punya isian "prise"', 'price');
refused('a calculation with a text', (a) => { a.compute.total.of.times[1].from = 'item.offer.name'; }, 'actions[0].compute.total', 'bukan angka');
refused('several values where one is meant', (a) => { a.compute.total = { times: ['ask.items.quantity', 2] }; }, 'actions[0].compute.total', 'beberapa nilai', 'sum');
refused('a loop over what is no list', (a) => { a.read.offer.each = 'ask.customer'; }, 'actions[0].read.offer.each', 'bukan daftar');
refused('a list of references where one of them is meant', (a) => { a.read.price.id.from = 'item.offer.productOfferingPrice'; }, 'actions[0].read.price.id', 'bukan rujukan ke', 'item.offer.productOfferingPrice.this');
refused('reads that wait for each other', (_, __, d) => { d.views[1].read.order.id = { from: 'customer.id' }; d.views[1].read.customer.id = { from: 'order.customer' }; }, 'views[1].read', 'saling menunggu');
refused('an action that is not there', (a) => { a.write.action = 'order.productOrder.creat'; }, 'actions[0].write.action', 'tidak ada di aplikasi ini', 'order.productOrder.create');
refused('an action only the engine uses', (a) => { a.write.action = 'order.productOrder.undoHold'; a.write.input = {}; }, 'actions[0].write.action', 'tidak ada di aplikasi ini');
refused('a write to another system', (a) => { a.write = { action: 'courier.shipment.send', input: { to: 'x' } }; }, 'actions[0].write.action', 'sistem lain', 'alur');
refused('a required input that is missing', (a) => { delete a.write.input.total; }, 'actions[0].write.input', 'membutuhkan "total"');
refused('a required input of a row that is missing', (a) => { delete a.write.input.items.as.quantity; }, 'actions[0].write.input.items.as', 'membutuhkan "quantity"');
refused('an input the action does not have', (a) => { a.write.input.discount = 5; }, 'actions[0].write.input.discount', 'tidak punya isian');
refused('an input of another kind', (a) => { a.write.input.customer = { from: 'item.product' }; }, 'actions[0].write.input.customer', 'tidak ada "item"');
refused('a reference to another kind of record', (a) => { a.write.input.items.as.product = { from: 'ask.customer' }; }, 'actions[0].write.input.items.as.product', 'tidak cocok');
refused('a need about what was not asked', (a) => { a.need[0].at = 'offer'; }, 'actions[0].need[0].at', 'bukan isian');
refused('a question without a title', (a) => { delete a.ask.customer.title; }, 'actions[0].ask.customer', 'belum punya judul');
refused('two views with one name', (_, __, d) => { d.views[1].name = d.views[0].name; }, 'views[1]', 'dipakai dua kali');

console.log(failures ? `${failures} of ${checks} checks failed` : `PASS  ${checks} checks: the example works, and what cannot work is refused with its place`);
process.exit(failures ? 1 : 0);
