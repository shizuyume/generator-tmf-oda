#!/usr/bin/env node
/**
 * The flow part of a portal (template/parts/flow) without a browser: where everything is drawn, what a change
 * does to a flow, its sentences in both languages, the conditions, and what is still missing.
 *
 *   node generators/fe-neudela/tools/neudela-flow-check.mjs
 *   node generators/fe-neudela/tools/neudela-flow-check.mjs --only picture,words
 *   node generators/fe-neudela/tools/neudela-flow-check.mjs --update      writes the sentences of the examples again
 */
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { GENERATORS, REPO } from '../../shared/paths.mjs';
import { PART, runtime } from './neudela-flow-runtime.mjs';
import { CATALOG, FLOWS, TESTDATA, randomFlow, randomly } from './neudela-flow-samples.mjs';

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
let failures = 0;
const check = (label, ok, info = '') => {
  if (!ok) failures += 1;
  if (!ok || process.argv.includes('--all')) console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : `\n        ${String(info).slice(0, 1200)}`}`);
};
const parts = {};

// ── where everything is drawn ──

parts.picture = async () => {
  const { graphOf } = await runtime('flow/graph.ts');
  const { CARD, arrange } = await runtime('flow/arrange.ts');
  const plain = { heightOf: () => 72 };
  /** Cards on top of each other, lines through a card, and what goes into a frame without belonging to it. */
  const faults = (p, g) => {
    const boxes = [...p.places].map(([id, n]) => ({ id, l: n.x - (n.kind === 'step' ? CARD / 2 : 50), r: n.x + (n.kind === 'step' ? CARD / 2 : 50), t: n.y, b: n.y + n.h }));
    let over = 0;
    let through = 0;
    let framed = 0;
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) over += 1;
      }
    }
    for (const line of p.lines) {
      for (let i = 1; i < line.points.length; i += 1) {
        const [[x1, y1], [x2, y2]] = [line.points[i - 1], line.points[i]];
        const [l, r, t, b] = [Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2)];
        if (b < t || Number.isNaN(l + r + t + b)) through += 1;
        for (const box of boxes) if (box.id !== line.from && box.id !== line.to && l < box.r - 1 && box.l + 1 < r && t < box.b - 1 && box.t + 1 < b) through += 1;
      }
      if (line.points.at(-1)[1] < line.points[0][1]) through += 1; // no line goes up
    }
    for (const f of p.frames) {
      const join = g.steps.get(f.of).join;
      const hangs = (id) => { for (let x = id; x; x = p.owner.get(x)) if (p.owner.get(x) === f.of) return x !== join && !x.startsWith(`${join}@`); return false; };
      for (const box of boxes) if (box.l < f.x + f.w && f.x < box.r && box.t < f.y + f.h && f.y < box.b && !hangs(box.id)) framed += 1;
    }
    return { over, through, framed };
  };

  const none = { over: 0, through: 0, framed: 0 };
  const sum = { ...none };
  const times = [];
  let moved = 0;
  let stood = 0;
  let count = 0;
  const rounds = [
    { seed: 7, sizes: [[6, 60], [30, 60], [120, 40], [250, 12]] },
    { seed: 91, sizes: [[30, 60], [120, 40]] },
    { seed: 23, together: true, sizes: [[8, 80], [30, 80], [90, 40]] },
  ];
  for (const { seed, together, sizes } of rounds) {
    const rnd = randomly(seed);
    for (const [size, many] of sizes) {
      for (let i = 0; i < many; i += 1) {
        const d = randomFlow(rnd, size, { together });
        const g = graphOf(d);
        const began = performance.now();
        const p = arrange(g, plain);
        times.push({ ms: performance.now() - began, steps: d.steps.length });
        const found = faults(p, g);
        for (const k of Object.keys(sum)) sum[k] += found[k];
        if (JSON.stringify(found) !== JSON.stringify(none) && process.argv.includes('--all')) console.log(`      seed ${seed}, size ${size}, flow ${i}: ${JSON.stringify(found)}`);
        count += 1;
        const again = arrange(graphOf(structuredClone(d)), plain);
        if (JSON.stringify([...again.places]) !== JSON.stringify([...p.places])) check(`the same flow gives the same picture (seed ${seed}, size ${size}, ${i})`, false);
        // one more step on the first line: how many of the others go to another column?
        const line = p.lines.find((l) => l.main && l.from !== '@start' && d.steps.find((s) => s.id === l.from)?.next === l.to);
        if (line) {
          const more = structuredClone(d);
          more.steps.find((s) => s.id === line.from).next = 'one-more';
          more.steps.push({ id: 'one-more', type: 'wait', next: line.to });
          const q = arrange(graphOf(more), plain);
          for (const [id, n] of p.places) if (q.places.has(id)) { stood += 1; if (q.places.get(id).x !== n.x) moved += 1; }
        }
      }
    }
  }
  check(`no card lies on another in ${count} random flows`, sum.over === 0, `${sum.over} times`);
  check('no line runs through a card', sum.through === 0, `${sum.through} times`);
  check('nothing else lies in the frame of a list', sum.framed === 0, `${sum.framed} times`);
  const big = times.filter((t) => t.steps >= 100 && t.steps <= 150);
  const mean = big.reduce((a, t) => a + t.ms, 0) / big.length;
  check('arranging about 120 steps takes at most 10 ms', mean <= 10, `${mean.toFixed(1)} ms`);
  check('one more step moves at most 6% of the others aside', moved / stood <= 0.06, `${((100 * moved) / stood).toFixed(1)}%`);

  for (const d of FLOWS) {
    const g = graphOf(d);
    const p = arrange(g, plain);
    check(`${d.name}: every step is drawn once`, d.steps.filter((s) => s.type !== 'end').every((s) => p.places.get(s.id)?.kind === 'step'), d.steps.filter((s) => s.type !== 'end' && !p.places.has(s.id)).map((s) => s.id).join(', '));
    check(`${d.name}: nothing lies on anything else`, JSON.stringify(faults(p, g)) === JSON.stringify(none), JSON.stringify(faults(p, g)));
  }
  const [order, purchase] = FLOWS;
  const first = arrange(graphOf(order), plain);
  const column = (p, id) => p.places.get(id)?.x / 280;
  check('the way straight on is the one the view names', ['reserve', 'big-order', 'accept-order', 'make-bill', 'done@make-bill'].every((id) => column(first, id) === 0), JSON.stringify([...first.places].map(([id, n]) => [id, n.x / 280])));
  check('two reasons that lead to the same step are one line', first.lines.filter((l) => l.from === 'reserve' && l.to === 'hold-order').length === 1 && first.lines.find((l) => l.to === 'hold-order').exits.length === 2);
  check('ways that end alone have ends of their own', first.places.has('refused@cancel-order') && first.places.has('held@hold-order'));
  const second = arrange(graphOf(purchase), plain);
  check('a way back is drawn as an end that says where it leads', second.places.get('approve-head<revised')?.kind === 'again');
  check('what goes on together meets below all of it', second.trunks.some((t) => t.to === 'latest' && t.joins.includes('prepare')) && ['send', 'arrive', 'make-room'].every((id) => second.places.get(id).y < second.places.get('latest').y));
  check('what is done for every line has a frame', second.frames.length === 1 && second.frames[0].of === 'check-lines');
  const folded = arrange(graphOf(order), { ...plain, folded: new Set(['big-order']) });
  check('a folded step shows only the way straight on', !folded.places.has('approve') && folded.places.get('+big-order')?.kind === 'folded' && folded.places.has('make-bill'));
  if (process.argv.includes('--all')) console.log(`      ${count} flows, about 120 steps in ${mean.toFixed(1)} ms (longest ${Math.max(...big.map((t) => t.ms)).toFixed(1)}), ${((100 * moved) / stood).toFixed(1)}% moved aside`);
};

const same = (label, got, wanted) => check(label, isDeepStrictEqual(got, wanted), `wanted ${JSON.stringify(wanted)}\n        got    ${JSON.stringify(got)}`);
const text = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const LANGS = ['id', 'en'];

// ── conditions: the same answers as the services ──

parts.rules = async () => {
  const shared = path.join(GENERATORS, 'shared', 'flow');
  check('src/flow/rules.mjs is generators/shared/flow/rules.mjs: copy it again', text(path.join(PART, 'src', 'flow', 'rules.mjs')) === text(path.join(shared, 'rules.mjs')));
  const { holds, resolve, valueOf } = await runtime('flow/rules.mjs');
  const { data, zone, cases, paths, values } = JSON.parse(text(path.join(shared, 'vectors.json')));
  const scope = { data, zone };
  for (const c of cases) same(`condition: ${c.title}`, holds(c.when, scope), c.holds);
  for (const p of paths) same(`path: ${p.path}`, resolve(data, p.path), p.gives);
  for (const v of values) same(`value: ${v.title}`, valueOf(v.value, scope), v.unclear ? null : v.gives);
};

// ── words ──

/** Codes in a table of the contract: `| \`loop\`, \`no-end\` | … |`. */
const codesIn = (section) => {
  const api = text(path.join(REPO, 'docs', 'solution-engine', 'kontrak', 'flow-api.md'));
  const part = api.slice(api.indexOf(`\n## ${section}.`)).split('\n## ')[1];
  return [...part.matchAll(/^\| ((?:`[a-z-]+`(?:, )?)+) \|/gm)].flatMap((m) => m[1].match(/[a-z-]+/g));
};

parts.words = async () => {
  for (const lang of LANGS) {
    const { graphOf } = await runtime('flow/graph.ts', lang);
    const { arrange } = await runtime('flow/arrange.ts', lang);
    const { problemWords, story, storyText, subWords, whenWords } = await runtime('flow/say.ts', lang);
    const { WORDS } = await runtime('flow/text.ts', lang);
    const { START, OPERATORS } = await runtime('flow/types.ts', lang);
    const ctxOf = (d, step = START) => ({ catalog: CATALOG, graph: graphOf(d), step, kinds: new Map(), currency: 'IDR' });

    const file = path.join(TESTDATA, `story.${lang}.txt`);
    const told = `${FLOWS.map((d) => { const ctx = ctxOf(d); return `# ${d.name}\n\n${storyText(story(ctx, arrange(ctx.graph, { heightOf: () => 72 })))}`; }).join('\n\n')}\n`;
    if (process.argv.includes('--update')) fs.writeFileSync(file, told);
    const wanted = fs.existsSync(file) ? text(file) : '';
    check(`the examples in sentences (${lang}): testdata/flow/story.${lang}.txt`, told === wanted, told.split('\n').map((l, i) => (l === wanted.split('\n')[i] ? '' : `line ${i + 1}: ${l}`)).filter(Boolean).slice(0, 6).join('\n        '));

    const ctx = ctxOf(FLOWS[0], 'big-order');
    const codes = codesIn(6);
    check(`flow-api.md 6 names its codes`, codes.length >= 46, codes.join(' '));
    for (const code of codes) {
      const bare = problemWords(ctx, { step: 'big-order', code, level: 'error' });
      const full = problemWords(ctx, { step: 'reserve', code, level: 'error', params: { title: 'Nilai pesanan', step: 'approve', steps: ['reserve', 'approve'], refusals: ['not-enough'], action: 'stock.productStock.reserve', instead: 'stock.productStock.release', why: 'Karena.', most: '30d' } });
      check(`${code} has a sentence (${lang})`, code in WORDS.wrong.code && /^[^{}]{10,}[.”]$/.test(bare) && !/undefined|\[object/.test(full + bare), `${bare} | ${full}`);
    }
    for (const problem of ['shape', 'rights', 'exists', 'problems', 'unchanged', 'behind', 'changed']) check(`the refusal ${problem} has a sentence (${lang})`, !!WORDS.refused[problem]);
    const fields = { filled: 'start.total', is: 'start.state', isNot: 'start.state', in: 'start.state', notIn: 'start.state', contains: 'start.priority', before: 'start.creationDate', after: 'start.creationDate', on: 'start.creationDate' };
    const sides = { filled: true, is: 'held', isNot: 'held', in: ['held', 'pending'], notIn: ['held'], contains: 'x', between: [1, 2], before: '2026-12-26', after: { from: 'now', minus: '3d' }, on: '2026-12-26' };
    for (const op of OPERATORS) {
      const words = whenWords(ctx, { field: fields[op] ?? 'start.total', [op]: sides[op] ?? { value: { value: 1000, unit: 'IDR' } } });
      check(`${op} is read as a clause (${lang})`, !/undefined|start\.|held|pending/.test(words) && words.split(' ').length > 2, words);
    }
    for (const d of FLOWS) for (const s of d.steps) check(`${d.name}, ${s.id}: what it does (${lang})`, !/undefined|steps\.|start\./.test(subWords(ctxOf(d), s)) && subWords(ctxOf(d), s).length > 3, subWords(ctxOf(d), s));
  }
};

// ── what an input can be filled with ──

parts.sources = async () => {
  const { graphOf } = await runtime('flow/graph.ts');
  const { calledAt, fieldAt, filled, fits, named, sourcesFor } = await runtime('flow/sources.ts');
  const { knownAt } = await runtime('flow/graph.ts');
  const [order, purchase, inspect] = FLOWS;
  const here = (d, step) => ({ catalog: CATALOG, graph: graphOf(d), step });
  const inputs = (action) => CATALOG.components.flatMap((c) => Object.entries(c.actions)).find(([n]) => n === action)[1].input;

  same('“Pesan stok” fills itself in, line by line', filled(here(order, 'reserve'), inputs('stock.productStock.reserve')), order.steps[0].input);
  same('of “Terbitkan tagihan” only what is certain is filled in', filled(here(order, 'make-bill'), inputs('bill.customerBill.issue')), { customer: { from: 'start.customer' } });
  same('“Batalkan pesanan” is about the order that started it', filled(here(order, 'cancel-order'), inputs('order.productOrder.cancel')), { order: { from: 'start' } });

  const known = (d, id) => { const { sure, maybe } = knownAt(graphOf(d), id); return { sure: [...sure].sort(), maybe: [...maybe].sort() }; };
  same('small orders do not come past the approval', known(order, 'accept-order'), { sure: ['reserve'], maybe: ['approve'] });
  same('without stock there is no reservation', known(order, 'hold-order'), { sure: [], maybe: [] });
  same('where ways meet that went on together, all of them are done', known(purchase, 'latest').sure, ['accept', 'approve-head', 'arrive', 'make-room', 'send']);
  same('what is done for each line is not known after it', known(purchase, 'complaints').sure.includes('check-line'), false);

  const amount = sourcesFor(here(order, 'make-bill'), inputs('bill.customerBill.issue').amount);
  const all = amount.flatMap((g) => g.all);
  check('for money the value of the order is offered first', all[0].path === 'start.total', JSON.stringify(amount));
  check('…and the prices of the lines, added up', all.some((s) => s.path === 'start.productOrderItem.itemPrice.price' && s.take === 'sum' && s.name === 'Harga, dijumlahkan' && s.plate === 'Barang di pesanan'), JSON.stringify(all.map((s) => [s.plate, s.name, s.path, s.take])));
  check('a number is shown with the reason why it is none', all.some((s) => s.not === 'Jumlah: ini angka, bukan uang'), JSON.stringify(all.filter((s) => s.not)));
  const director = sourcesFor(here(order, 'accept-order'), { type: 'text', title: 'Alasan' }).flatMap((g) => g.all).find((s) => s.path === 'steps.approve.note');
  same('data of a step one may have gone past says so', director?.skipped, 'approve');
  check('no path of the examples leads nowhere', FLOWS.every((d) => {
    const g = graphOf(d);
    const paths = (v, step, extra) => (Array.isArray(v) ? v.flatMap((x) => paths(x, step, extra)) : typeof v === 'object' && v ? [...(typeof v.from === 'string' ? [[v.from, step, extra]] : []), ...(typeof v.field === 'string' ? [[v.field, step, extra]] : []), ...Object.entries(v).flatMap(([k, x]) => (k === 'as' && v.each ? paths(x, step, { rows: v.each }) : k === 'when' && v.event ? paths(x, step, { event: v.event }) : paths(x, step, extra)))] : []);
    return d.steps.every((s) => paths(s, s.id, {}).every(([p, step, extra]) => fieldAt({ catalog: CATALOG, graph: g, step, ...extra }, p) || !console.log(`      ${d.name}, ${step}: ${p}`)));
  }));
  same('a record inside of a result has the names of its own', calledAt(here(inspect, 'result'), 'steps.plan.record.id'), { plate: 'Jadwalkan pemeriksaan', name: 'Pemeriksaan' });
  check('money is no number, and a record only what it is asked for', !fits({ type: 'number', title: '' }, { type: 'money', title: '' }) && !fits(inputs('order.productOrder.cancel').order, { type: 'reference', title: '', to: 'bill.customerBill' }));
  const raw = { id: 'ORD-1', state: 'acknowledged', relatedParty: [{ role: 'Seller', partyOrPartyRole: { id: 'x' } }, { role: 'Customer', partyOrPartyRole: { id: 'par-1', name: 'Toko Maju Jaya' } }], orderTotalPrice: [{ priceType: 'recurring', price: { taxIncludedAmount: { value: 1, unit: 'IDR' } } }, { priceType: 'nonRecurring', price: { taxIncludedAmount: { value: 12500000, unit: 'IDR' } } }], productOrderItem: [{ quantity: 2, productOffering: { id: 'off-1', name: 'Kursi kerja' }, itemPrice: [{ price: { taxIncludedAmount: { value: 5, unit: 'IDR' } } }] }] };
  same('a record is read by the names of the catalog', named(raw, CATALOG.components[0].resources.productOrder.fields), { id: 'ORD-1', number: 'ORD-1', state: 'acknowledged', customer: { id: 'par-1', name: 'Toko Maju Jaya' }, total: { value: 12500000, unit: 'IDR' }, productOrderItem: [{ id: undefined, productOffering: { id: 'off-1', name: 'Kursi kerja' }, quantity: 2, itemPrice: { price: { value: 5, unit: 'IDR' } } }] });
};

// ── what is still empty ──

parts.empty = async () => {
  const { contextOf, fixesOf, missing } = await runtime('flow/check.ts');
  const ctxOf = (d) => contextOf(CATALOG, d, { kinds: new Map(), currency: 'IDR' });
  const found = (d, change) => { const x = structuredClone(d); change(x, (id) => x.steps.find((s) => s.id === id)); return missing(ctxOf(x)).filter((p) => p.level === 'error').map((p) => `${p.step ?? '-'} ${p.field} ${p.code}`); };
  const [order, purchase] = FLOWS;
  for (const d of FLOWS) same(`${d.name}: nothing is empty`, found(d, () => {}), []);
  same('an input inside of a list', found(order, (d, s) => { delete s('reserve').input.items.as.quantity; }), ['reserve input.items.as.quantity input-required']);
  same('a sentence without words', found(order, (d, s) => { s('make-bill').input.subject = { text: ' ' }; }), ['make-bill input.subject input-required']);
  same('a condition without a value', found(order, (d, s) => { s('big-order').branches[0].when = { all: [{ field: 'start.total', atLeast: '' }] }; }), ['big-order branches.0.when input-required']);
  same('a way that leads nowhere', found(order, (d, s) => { delete s('make-bill').next; }), ['make-bill next next-missing']);
  same('nobody decides', found(order, (d, s) => { s('approve').who = { role: '' }; }), ['approve who who-missing']);
  same('nothing starts it', found(order, (d) => { delete d.start.event; }), ['- start start-missing']);
  same('one way alone is no parallel', found(purchase, (d, s) => { s('prepare').branches.pop(); }), ['prepare branches branch-missing']);
  same('an action that is gone', found(order, (d, s) => { s('hold-order').action = 'order.productOrder.mark-short'; }), ['hold-order action action-gone']);
  const gone = structuredClone(order);
  gone.steps.find((s) => s.id === 'hold-order').action = 'order.productOrder.mark-short';
  const ctx = ctxOf(gone);
  const [fix] = fixesOf(ctx, missing(ctx)[0]);
  same('…offers the one most like it, and keeps what still fits', [fix.label, fix.change(gone).steps.find((s) => s.id === 'hold-order')], ['Pakai “Tahan pesanan”', order.steps.find((s) => s.id === 'hold-order')]);
  const without = contextOf(null, order, { kinds: new Map(), currency: 'IDR' });
  same('without a catalog nothing is said to be gone', missing(without), []);
};

for (const [name, run] of Object.entries(parts)) {
  if (only && !only.includes(name)) continue;
  try {
    await run();
  } catch (e) {
    check(name, false, e.stack);
  }
}
console.log(failures ? `${failures} failed` : 'PASS  flows are drawn, changed, checked, and put into words as they should be');
process.exit(failures ? 1 : 0);
