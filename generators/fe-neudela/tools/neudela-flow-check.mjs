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
import { CATALOG, FLOWS, RECORDS, RUNS, SEEDS, TESTDATA, randomFlow, randomly } from './neudela-flow-samples.mjs';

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
  // what the service finds where the canvas does not look is shown while the flow is as the service saw it
  const { problemsOf } = await runtime('flow/check.ts');
  const theirs = [{ step: null, field: 'stop.0.next', code: 'step-missing', level: 'error' }, { step: 'approve', field: 'branches.1.next', code: 'no-join', level: 'error' }];
  const shown = (d, about) => problemsOf(ctxOf(d), theirs, about).map((p) => p.code);
  same('what only the service finds is shown', [shown(order, order), shown({ ...order, title: 'x' }, order)], [['step-missing', 'no-join'], []]);
  const lacks = structuredClone(order);
  delete lacks.steps.find((s) => s.id === 'make-bill').input.customer;
  same('…and what both find only once', problemsOf(ctxOf(lacks), [{ step: 'make-bill', field: 'input.customer', code: 'input-required', level: 'error' }], lacks).map((p) => p.code), ['input-required']);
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

// ── changes ──

parts.changes = async () => {
  const { graphOf } = await runtime('flow/graph.ts');
  const { arrange } = await runtime('flow/arrange.ts');
  const C = await runtime('flow/change.ts');
  const { START } = await runtime('flow/types.ts');
  const { exitsOf, stepOf } = await runtime('flow/kinds.ts');
  const { default: Ajv } = await import('ajv/dist/2020.js');
  const fits = new Ajv({ allErrors: true, strict: false }).compile(JSON.parse(text(path.join(GENERATORS, 'shared', 'flow', 'flow.schema.json'))));
  const actions = CATALOG.components.flatMap((c) => Object.entries(c.actions)).filter(([, a]) => !a.hidden);
  const lost = (d) => { const { reached } = graphOf(d); return d.steps.filter((s) => !reached.has(s.id)).map((s) => s.id); };
  const open = (d) => d.steps.flatMap((s) => exitsOf(s).filter((e) => !e.to || (!d.steps.some((x) => x.id === e.to) && !['undo', 'attention'].includes(e.to))).map((e) => `${s.id}.${e.name}`));

  // any changes, one after the other
  const rnd = randomly(5);
  const pick = (all) => all[Math.floor(rnd() * all.length)];
  let done = 0;
  const wrong = [];
  for (let run = 0; run < 500; run += 1) {
    let d = structuredClone(run % 4 ? FLOWS[run % 3] : C.blank('baru', 'Baru'));
    const past = [];
    let clip;
    for (let i = 0; i < 12; i += 1) {
      const p = arrange(graphOf(d), { heightOf: () => 72 });
      if (d.steps.length === 0) break; // everything is undone at once: nothing left to change
      const spots = [...p.lines.map(C.onLine), ...p.trunks.map((t) => C.onTrunk(p, t))];
      const spot = pick(spots);
      const id = d.steps.filter((s) => s.type !== 'end').length ? pick(d.steps.filter((s) => s.type !== 'end')).id : undefined;
      const before = JSON.stringify(d);
      const what = pick(['add', 'add', 'add', 'move', 'move', 'remove', 'connect', 'copy', 'paste', 'way', 'drop', 'order']);
      let next = null;
      if (what === 'add') {
        const [name, action] = pick(actions);
        const choice = pick([{ type: 'action', name, action }, { type: 'decision' }, { type: 'approval' }, { type: 'wait' }, { type: 'waitEvent' }, { type: 'parallel' }, { type: 'each' }, { type: 'find' }, { type: 'flow', name: 'periksa-barang', title: 'Pemeriksaan barang' }, { type: 'undo' }, { type: 'end' }]);
        // the steps left on a way that ends now go; not too often
        if (choice.type !== 'end' || rnd() < 0.3) next = C.insert(d, spot, choice, CATALOG).document;
      } else if (id && what === 'move') next = C.move(d, id, spot)?.document;
      else if (id && what === 'remove') next = C.remove(d, id, pick([undefined, ...C.waysOn(d, id).map((w) => w.to)])).document;
      else if (what === 'connect') next = C.connect(d, spot, pick(d.steps).id).document;
      else if (id && what === 'copy') clip = C.copy(d, id, rnd() < 0.5);
      else if (clip && what === 'paste') next = C.paste(d, spot, clip).document;
      else if (what === 'way') { const s = d.steps.find((x) => ['decision', 'parallel', 'approval'].includes(x.type)); if (s) next = C.addWay(d, s.id); } else if (what === 'drop') { const s = d.steps.find((x) => ['decision', 'approval'].includes(x.type) && (x.branches ?? x.outcomes).length > 1); if (s) next = C.dropWay(d, s.id, [s.type === 'decision' ? 'branches' : 'outcomes', 0]).document; } else if (what === 'order') { const s = d.steps.find((x) => x.type === 'decision' && x.branches.length > 1); if (s) next = C.moveWay(d, s.id, 'branches', 0, 1); }
      if (JSON.stringify(d) !== before) wrong.push(`${what} changed the flow it was given`);
      if (!next) continue;
      past.push([d, before]);
      done += 1;
      if (!fits(next)) wrong.push(`${what}: ${JSON.stringify(fits.errors[0])}`);
      if (lost(next).length) wrong.push(`${what}: nothing leads to ${lost(next)} (run ${run}, ${i})`);
      if (open(next).length) wrong.push(`${what}: ${open(next)} leads nowhere (run ${run}, ${i})`);
      if (new Set(next.steps.map((s) => s.id)).size !== next.steps.length) wrong.push(`${what}: two steps with one name`);
      arrange(graphOf(next), { heightOf: () => 72 });
      d = next;
    }
    for (const [was, text] of past) if (JSON.stringify(was) !== text) wrong.push('taking it back would not give the flow as it was');
  }
  check(`${done} random changes: every flow fits the schema, no step is left behind, and going back gives it as it was`, wrong.length === 0 && done > 2500, `${done} changes, ${wrong.length} faults: ${[...new Set(wrong)].slice(0, 6).join('\n        ')}`);

  // the changes somebody makes to the first example
  const [order, purchase] = FLOWS;
  const steps = (d) => d.steps.map((s) => s.id);
  const spotOf = (d, from, name = 'next') => { const p = arrange(graphOf(d), { heightOf: () => 72 }); return C.onLine(p.lines.find((l) => l.from === from && l.exits.some((e) => e.name === name))); };
  const trunkOf = (d, to) => { const p = arrange(graphOf(d), { heightOf: () => 72 }); return C.onTrunk(p, p.trunks.find((t) => t.to === to)); };
  const more = C.insert(order, spotOf(order, 'reserve'), { type: 'wait' }, CATALOG);
  same('a step on a line is between the two it joined', [stepOf(more.document, 'reserve').next, stepOf(more.document, more.id).next, more.id], ['tunggu', 'big-order', 'tunggu']);
  const both = C.insert(order, trunkOf(order, 'accept-order'), { type: 'wait' }, CATALOG).document;
  same('a step where ways meet is for all that come by', [stepOf(both, 'big-order').otherwise.next, stepOf(both, 'approve').outcomes[0].next, stepOf(both, 'tunggu').next], ['tunggu', 'tunggu', 'accept-order']);
  const less = C.remove(order, 'approve');
  same('without the approval both rules lead on, and what only it led to is gone', [stepOf(less.document, 'big-order').branches.map((b) => b.next), less.gone.map((s) => s.id).sort()], [['accept-order', 'accept-order'], ['approve']]);
  const { defaults: _none, ...bare } = order;
  same('…but what refusals fall back to stays; without them it goes too', C.remove(bare, 'approve').gone.map((s) => s.id).sort(), ['approve', 'cancel-order', 'put-back', 'refused']);
  const moved = C.move(order, 'make-bill', spotOf(order, 'reserve'));
  same('a card dropped on another line changes its place in the order', [stepOf(moved.document, 'reserve').next, stepOf(moved.document, 'make-bill').next, stepOf(moved.document, 'accept-order').next], ['make-bill', 'big-order', 'done']);
  same('a step cannot go into its own branch', C.move(order, 'big-order', spotOf(order, 'approve', 'outcomes.0')), null);
  const whole = C.move(purchase, 'prepare', spotOf(purchase, 'complaints'));
  same('ways that go on together move as a whole, and meet at the new place', [stepOf(whole.document, 'accept').next, stepOf(whole.document, 'complaints').next, stepOf(whole.document, 'prepare').join, stepOf(whole.document, 'arrive').next, stepOf(whole.document, 'make-room').outcomes[0].next], ['latest', 'prepare', 'close', 'close', 'close']);
  const twin = C.paste(order, spotOf(order, 'make-bill'), C.copy(order, 'big-order', true));
  check('a branch is copied with all that is only its own', twin.document.steps.some((s) => s.id === 'pesanan-besar' && s.branches[0].next === 'persetujuan-manajer') && stepOf(twin.document, 'persetujuan-manajer').outcomes[0].next === 'done', JSON.stringify(twin.document.steps.slice(-6)));
  same('names of steps are made of letters, once each', [C.idFor(order, 'Tahan pesanan'), C.idFor(order, 'Ça va? 100%'), C.idFor(order, 'Undo'), C.idFor(order, 'Reserve'), C.idFor(order, '…')], ['tahan-pesanan', 'ca-va-100', 'undo-2', 'reserve-2', 'step']);
  const swapped = C.moveWay({ ...order, view: { straight: { 'big-order': 'branches.0' } } }, 'big-order', 'branches', 0, 1);
  same('the way straight on stays the same way when their order changes', [swapped.view.straight, stepOf(swapped, 'big-order').branches.map((b) => b.title)], [{ 'big-order': 'branches.1' }, ['Nilainya belum diisi', 'Di atas 10 juta']]);
  check('the folded and the straight ones of a step that is gone are forgotten', !JSON.stringify(C.remove({ ...order, view: { straight: { approve: 'overdue' }, folded: ['approve'] } }, 'approve').document.view).includes('approve'));
  same('what nobody knows is kept', C.write({ ...order, extra: { a: 1 } }, START, ['title'], 'X').extra, { a: 1 });
  same('a way of a decision goes with its steps', C.dropWay(C.dropWay(order, 'big-order', ['branches', 1]).document, 'big-order', ['branches', 0]).gone.map((s) => s.id), ['approve']);
  check('a new decision has two ways, each of them a line of its own', (() => { const d = C.insert(order, spotOf(order, 'accept-order'), { type: 'decision' }, CATALOG); const p = arrange(graphOf(d.document), { heightOf: () => 72 }); return p.lines.filter((l) => l.from === d.id).length === 2; })());
  void steps;
};

// ── two versions, and two people ──

parts.versions = async () => {
  const { contextOf } = await runtime('flow/check.ts');
  const { clashWords, differenceWords, differences, equal, merge, noteOf, settle } = await runtime('flow/compare.ts');
  const C = await runtime('flow/change.ts');
  const { arrange } = await runtime('flow/arrange.ts');
  const { graphOf } = await runtime('flow/graph.ts');
  const { stepOf } = await runtime('flow/kinds.ts');
  const [order] = FLOWS;
  const more = { kinds: new Map(), currency: 'IDR' };
  const said = (was, now) => differences(was, now).map((d) => differenceWords(contextOf(CATALOG, now, more), contextOf(CATALOG, was, more), d));
  const spotOf = (d, from, name = 'next') => { const p = arrange(graphOf(d), { heightOf: () => 72 }); return C.onLine(p.lines.find((l) => l.from === from && l.exits.some((e) => e.name === name))); };

  same('nothing has changed', differences(order, structuredClone(order)), []);
  same('how it is shown is no change', differences(order, C.straighten(order, 'big-order', 'branches.0')), []);
  let now = C.write(order, 'big-order', ['branches', 0, 'when'], { all: [{ field: 'start.total', atLeast: { value: { value: 25000000, unit: 'IDR' } } }] });
  now = C.write(now, 'approve', ['due'], '2d');
  same('a limit and a time', said(order, now), ['Syarat di atas 10 juta: nilai pesanan paling sedikit Rp\u00a025.000.000, dulu nilai pesanan paling sedikit Rp\u00a010.000.000.', 'Batas waktu: 2 hari, dulu 1 hari.']);
  const whole = contextOf(CATALOG, now, more);
  same('another version keeps its own steps', [contextOf(CATALOG, order, whole).graph.document === order, whole.graph.document === now], [true, true]);
  same('…as a note', noteOf(contextOf(CATALOG, now, more), contextOf(CATALOG, order, more), differences(order, now)), 'Pesanan besar?, syarat di atas 10 juta: nilai pesanan paling sedikit Rp\u00a025.000.000, dulu nilai pesanan paling sedikit Rp\u00a010.000.000. Persetujuan manajer, batas waktu: 2 hari, dulu 1 hari.');
  const moved = C.move(order, 'make-bill', spotOf(order, 'reserve')).document;
  same('a step that was moved is not gone and new', said(order, moved), ['“Terbitkan tagihan” dipindah ke sesudah “Pesan stok”.']);
  same('a new step says where it is', said(order, C.insert(order, spotOf(order, 'reserve'), { type: 'wait' }, CATALOG).document), ['“Tunggu” baru ditambahkan, sesudah “Pesan stok”.']);
  same('a step that is gone', said(order, C.remove(order, 'accept-order').document), ['“Terima pesanan” dihapus.']);
  const elsewhere = C.connect(order, { ways: [{ from: 'reserve', at: ['refused', 'no-stock'] }], joins: [], to: 'hold-order' }, 'undo').document;
  same('a way that leads elsewhere', said(order, elsewhere), ['Barang ini belum punya stok: sekarang ke “Batalkan semuanya”, dulu ke “Tahan pesanan karena stok kurang”.']);

  // somebody else at the same time
  const mine = C.write(order, 'approve', ['due'], '2d');
  const theirs = C.write(order, 'hold-order', ['title'], 'Tahan pesanan');
  const quiet = merge(order, mine, theirs);
  same('changes in two places are both there', [quiet.clashes.length, stepOf(quiet.document, 'approve').due, stepOf(quiet.document, 'hold-order').title, quiet.took.length], [0, '2d', 'Tahan pesanan', 1]);
  const loud = merge(order, mine, C.write(theirs, 'approve', ['due'], '3d'));
  same('only what is really the same is asked about', loud.clashes.map((c) => [c.step, c.at.join('.'), c.mine, c.theirs]), [['approve', 'due', '2d', '3d']]);
  same('…in words', clashWords(contextOf(CATALOG, loud.document, more), contextOf(CATALOG, theirs, more), loud.clashes[0]), { what: 'Persetujuan manajer: batas waktu', mine: '2 hari', theirs: '3 hari' });
  same('…and the answer is put in', stepOf(settle(loud.document, loud.clashes[0], 'theirs'), 'approve').due, '3d');
  const [a, b] = [C.insert(order, spotOf(order, 'reserve'), { type: 'wait' }, CATALOG).document, C.insert(order, spotOf(order, 'make-bill'), { type: 'wait' }, CATALOG).document];
  const twins = merge(order, a, b);
  same('two new steps of the same name stay two', [twins.clashes.length, stepOf(twins.document, 'reserve').next, stepOf(twins.document, 'make-bill').next], [0, 'tunggu-2', 'tunggu']);
  const gone = merge(order, C.remove(order, 'accept-order').document, C.write(order, 'accept-order', ['title'], 'Terima'));
  same('a step one took out while the other changed it is asked about', [gone.clashes.length, gone.clashes[0].gone, stepOf(gone.document, 'approve').outcomes[0].next], [1, 'mine', 'accept-order']);
  check('…it goes when that is the answer', !stepOf(settle(gone.document, gone.clashes[0], 'mine'), 'accept-order') && stepOf(settle(gone.document, gone.clashes[0], 'mine'), 'approve').outcomes[0].next === 'make-bill');
  same('…and stays with the new name otherwise', stepOf(settle(gone.document, gone.clashes[0], 'theirs'), 'accept-order').title, 'Terima');

  // any two sets of changes to words and times: nothing is lost
  const rnd = randomly(11);
  const pick = (all) => all[Math.floor(rnd() * all.length)];
  const places = order.steps.filter((s) => s.type !== 'end').flatMap((s) => [[s.id, ['title']], [s.id, ['note']]]).concat([['approve', ['due']], ['reserve', ['retry']], ['make-bill', ['input', 'subject']], ['big-order', ['branches', 0, 'title']], ['big-order', ['branches', 1, 'title']]]);
  let missed = 0;
  for (let i = 0; i < 400; i += 1) {
    const change = (d, who) => { const at = Array.from({ length: 3 }, () => pick(places)); return [at.reduce((x, [id, place]) => C.write(x, id, place, place[0] === 'retry' ? { for: who === 'a' ? '2h' : '3h' } : `${who}${i}`), d), at]; };
    const [m, mineAt] = change(order, 'a');
    const [t, theirsAt] = change(order, 'b');
    const { document, clashes } = merge(order, m, t);
    const value = (d, [id, place]) => place.reduce((x, k) => x?.[k], stepOf(d, id));
    const clash = ([id, place]) => clashes.some((c) => c.step === id && (c.at.join('.') === place.join('.') || place.join('.').startsWith(`${c.at.join('.')}.`) || c.at.join('.').startsWith(`${place.join('.')}.`)));
    for (const x of mineAt) if (!equal(value(document, x), value(m, x))) missed += 1;
    for (const x of theirsAt) if (!equal(value(document, x), value(t, x)) && !clash(x)) missed += 1;
  }
  check('400 pairs of changes brought together: nothing is lost without a question', missed === 0, `${missed} lost`);
};

// ── how a draft is kept ──

parts.keeping = async () => {
  const { Keeping } = await runtime('flow/keeping.ts');
  const { ApiError } = await runtime('service/api.ts');
  const C = await runtime('flow/change.ts');
  const { stepOf } = await runtime('flow/kinds.ts');
  const [order] = FLOWS;
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  /** A service in memory: one draft with a version. `slow` = how long a save takes. */
  const world = ({ slow = 0 } = {}) => {
    const w = { document: order, version: 0, saves: 0, busy: 0, most: 0, down: false, copy: null, seen: new WeakMap() };
    w.service = {
      read: async () => { if (w.down) throw new ApiError('network', 'x'); const draft = { document: w.document, changedBy: { id: 'usr-sari', name: 'Sari' } }; w.seen.set(draft, w.version); return draft; },
      write: async (document, seen) => {
        w.busy += 1;
        w.most = Math.max(w.most, w.busy);
        await wait(slow);
        w.busy -= 1;
        if (w.down) throw new ApiError('network', 'x');
        if (w.refuse) throw w.refuse;
        if (w.seen.get(seen) !== w.version) throw new ApiError('modified', 'x', { status: 412, problem: 'changed' });
        w.document = document;
        w.version += 1;
        w.saves += 1;
        const answer = { differs: true, problems: [] };
        w.seen.set(answer, w.version);
        if (w.lose) { w.lose = false; throw new ApiError('timeout', 'x'); }
        return answer;
      },
    };
    w.store = { get: () => w.copy, set: (copy) => { w.copy = copy; } };
    w.open = async () => new Keeping({ draft: await w.service.read(), service: w.service, store: w.store, pause: 5, again: 20 });
    return w;
  };
  const due = (d, span) => C.write(d, 'approve', ['due'], span);

  let w = world({ slow: 30 });
  let k = await w.open();
  k.show(due(order, '2d'));
  check('a copy is on this device while it is not sent', w.copy?.mine.steps.length === order.steps.length);
  const first = k.flush();
  // changed three times more while the first save is on its way
  for (const span of ['3d', '4d', '5d']) { k.show(due(order, span)); void k.flush(); }
  await first;
  await k.flush();
  check('one request at a time, and the last word gets there', w.most === 1 && stepOf(w.document, 'approve').due === '5d' && w.saves === 2 && k.state.kind === 'kept' && w.copy === null, JSON.stringify({ most: w.most, saves: w.saves, state: k.state.kind, copy: !!w.copy }));

  w = world();
  k = await w.open();
  w.down = true;
  k.show(due(order, '2d'));
  await k.flush();
  check('without a connection it is kept here', k.state.kind === 'unreachable' && w.copy !== null);
  w.down = false;
  await wait(40);
  check('…and sent by itself once there is one', k.state.kind === 'kept' && stepOf(w.document, 'approve').due === '2d' && w.copy === null, k.state.kind);

  w = world();
  k = await w.open();
  const brought = [];
  k.brought = (document, took, who) => brought.push([stepOf(document, 'hold-order').title, took.length, who.name]);
  w.document = C.write(order, 'hold-order', ['title'], 'Tahan');
  w.version += 1;
  k.show(due(order, '2d'));
  await k.flush();
  same('what somebody else changed elsewhere is brought in', [brought, stepOf(w.document, 'hold-order').title, stepOf(w.document, 'approve').due, k.state.kind], [[['Tahan', 1, 'Sari']], 'Tahan', '2d', 'kept']);

  w = world();
  k = await w.open();
  w.document = due(order, '3d');
  w.version += 1;
  k.show(due(order, '2d'));
  await k.flush();
  check('the same place in another way is asked about, and nothing is sent', k.state.kind === 'clash' && w.saves === 0 && stepOf(w.document, 'approve').due === '3d');
  k.settle(due(order, '2d'));
  await k.flush();
  same('…until it was answered', [k.state.kind, stepOf(w.document, 'approve').due], ['kept', '2d']);

  w = world();
  k = await w.open();
  w.lose = true;
  k.show(due(order, '2d'));
  await k.flush();
  await wait(40);
  await k.flush();
  check('a lost answer is no change of somebody else', k.state.kind === 'kept' && stepOf(w.document, 'approve').due === '2d' && k.dirty === false, k.state.kind);

  w = world();
  k = await w.open();
  w.refuse = new ApiError('forbidden', 'x', { status: 403 });
  k.show(due(order, '2d'));
  await k.flush();
  check('whoever may no longer change it is told, and keeps what they wrote', k.state.kind === 'refused' && k.state.right && w.copy !== null);
  k.stop();
};

// ── the mock API ──

parts.mock = async () => {
  const http = await import('node:http');
  const { flowMock } = await runtime('../mock/flow.ts');
  const C = await runtime('flow/change.ts');
  const { default: Ajv } = await import('ajv/dist/2020.js');
  const fits = new Ajv({ allErrors: true, strict: false }).compile(JSON.parse(text(path.join(GENERATORS, 'shared', 'flow', 'flow.schema.json'))));
  for (const s of SEEDS) check(`${s.document.name}: what the app begins with fits the schema`, [s.document, ...(s.versions ?? []).map((v) => v.document), ...(s.offered ? [s.offered] : [])].every((d) => fits(d)), JSON.stringify(fits.errors?.slice(0, 2)));

  let who = { user: { id: 'usr-budi', name: 'Budi' } };
  const layers = [];
  flowMock({ basePath: '/api/flow/v1', access: '/access', catalog: CATALOG, flows: SEEDS, latencyMs: 0 }).configureServer({ middlewares: { use: (f) => layers.push(f) }, config: { logger: { error: (m) => check('no fault in the mock API', false, m) } } });
  const server = http.createServer((req, res) => {
    if (req.url === '/access') { res.writeHead(who ? 200 : 401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(who ?? { problem: 'session' })); return; }
    const go = (i) => (layers[i] ? layers[i](req, res, () => go(i + 1)) : (res.writeHead(418), res.end('{"next":true}')));
    go(0);
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const base = `http://127.0.0.1:${server.address().port}/api/flow/v1`;
  const ask = async (method, at, body, headers = {}) => {
    const r = await fetch(`${base}${at}`, { method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const words = await r.text();
    return { status: r.status, etag: r.headers.get('ETag'), total: r.headers.get('X-Total-Count'), text: words, body: /json/.test(r.headers.get('Content-Type') ?? '') ? JSON.parse(words) : undefined };
  };
  const [order, purchase] = FLOWS;
  const id = `/flow/${order.name}`;

  let r = await ask('GET', '/flow');
  same('five flows, in every state there is', [r.status, r.total, r.body.map((f) => f.state)], [200, '5', ['active', 'active', 'paused', 'broken', 'draft']]);
  same('a flow says what the contract says', Object.keys(r.body[0]).sort(), ['description', 'draft', 'id', 'offered', 'origin', 'problems', 'runs', 'start', 'state', 'title', 'version']);
  same('…the ones of the app, or a page of them', [(await ask('GET', '/flow?origin=canvas')).body.length, (await ask('GET', '/flow?limit=2&offset=4')).body.length, (await ask('GET', '/flow?start=manual')).body[0].id, (await ask('GET', '/flow?q=tagihan')).body.length], [1, 1, 'periksa-barang', 2]);
  r = await ask('GET', '/catalog');
  check('the catalog has parts, roles and flows', r.body.components.length === 7 && r.body.roles.length > 3 && r.body.flows.some((f) => f.ask) && !!r.etag);
  same('…and is not sent twice', (await ask('GET', '/catalog', undefined, { 'If-None-Match': r.etag })).status, 304);
  check('what is used is known', (await ask('GET', '/catalog/used')).body.actions.includes('stock.productStock.reserve'));

  let draft = await ask('GET', `${id}/draft`);
  same('without a draft its version comes, as number 0', [draft.etag, draft.body.basedOn, draft.body.newest, draft.body.document.steps.length], ['"0"', 3, 3, order.steps.length]);
  const edited = C.write(draft.body.document, 'approve', ['due'], '2d');
  const looks = C.fold(draft.body.document, 'big-order', true);
  r = await ask('PUT', `${id}/draft`, { document: looks }, { 'If-Match': '"0"' });
  same('how it is shown makes no draft', [r.status, r.body.differs, (await ask('GET', id)).body.draft, (await ask('GET', `${id}/draft`)).body.document.view.folded], [200, false, null, ['big-order']]);
  same('…and without a draft the number is still 0', [r.etag, (await ask('GET', `${id}/draft`)).etag], ['"0"', '"0"']);
  r = await ask('PUT', `${id}/draft`, { document: edited }, { 'If-Match': r.etag });
  same('a change makes one', [r.status, r.body.differs, r.body.problems, (await ask('GET', id)).body.draft.changedBy.name], [200, true, [], 'Budi']);
  const kept = r.etag;
  same('a save on old ground is refused', [(await ask('PUT', `${id}/draft`, { document: edited }, { 'If-Match': '"0"' })).body.problem], ['changed']);
  same('what has no shape is refused', (await ask('PUT', `${id}/draft`, { document: { ...edited, steps: [{ id: 'A B', type: 'x' }] } }, { 'If-Match': kept })).body.problem, 'shape');
  const half = C.write(edited, 'approve', ['who'], undefined);
  const wrong = await ask('PUT', `${id}/draft`, { document: half }, { 'If-Match': kept });
  same('half a flow is kept, with what it lacks', wrong.body.problems.map((p) => [p.step, p.code]), [['approve', 'who-missing']]);
  same('…and not published', (await ask('POST', `${id}/publish`, { note: 'x' }, { 'If-Match': wrong.etag })).body.problem, 'problems');
  const right = await ask('PUT', `${id}/draft`, { document: edited }, { 'If-Match': wrong.etag });
  same('checked without being kept', [(await ask('POST', `${id}/draft/check`)).body.ok, (await ask('POST', `${id}/draft/check`, { document: half })).body.ok], [true, false]);
  const tried = await ask('POST', `${id}/draft/try`, { document: edited, start: RECORDS['order.productOrder'][0], answers: { approve: { overdue: true } } });
  same('tried with what is on screen', [tried.body.end.step, tried.body.steps.at(-1).after], ['refused', 'P2D']);
  const lines = (t) => t.body.steps.map((s) => `${s.kind} ${s.step} ${s.result} ${s.after}`);
  same('what is taken back is a line of its own, before the step that asks for it is over', lines(tried).slice(2), ['do approve overdue P2D', 'undo reserve done P2D', 'do put-back done P2D', 'do cancel-order done P2D']);
  const plainOrder = { ...edited, defaults: {}, steps: edited.steps.map(({ refused: _refused, ...s }) => s) };
  const alone = await ask('POST', `${id}/draft/try`, { document: plainOrder, start: RECORDS['order.productOrder'][0], answers: { reserve: { refused: 'no-stock' } } });
  same('a refusal nobody thought of: everything is undone, and there is no step it ends at', [alone.body.end.step, alone.body.end.as], [null, 'undone']);
  const silent = await ask('POST', `${id}/draft/try`, { document: edited, start: RECORDS['order.productOrder'][0], answers: { reserve: { failed: true } } });
  same('no answer: somebody has to look at it, after the time it is asked again', [silent.body.end, silent.body.problems.map((p) => [p.step, p.code]), lines(silent)], [null, [['reserve', 'no-answer']], ['do reserve stuck PT1H']]);
  const key = { 'If-Match': right.etag, 'Idempotency-Key': 'k-1' };
  r = await ask('POST', `${id}/publish`, { note: 'Dua hari' }, key);
  same('published as the next version, once for the same key', [r.status, r.body.number, (await ask('POST', `${id}/publish`, { note: 'Dua hari' }, key)).body.number, (await ask('GET', id)).body.version.number, (await ask('GET', id)).body.draft], [201, 4, 4, 4, null]);
  draft = await ask('GET', `${id}/draft`);
  same('the same again is nothing new', (await ask('POST', `${id}/publish`, { note: '' }, { 'If-Match': draft.etag })).body.problem, 'unchanged');
  r = await ask('PUT', `${id}/draft`, { document: C.write(draft.body.document, 'approve', ['due'], '3d') }, { 'If-Match': draft.etag });
  await ask('POST', `${id}/publish`, { version: 2, note: 'Kembali' });
  const behind = await ask('POST', `${id}/publish`, { note: 'x' }, { 'If-Match': r.etag });
  same('somebody was faster', [behind.status, behind.body.problem, behind.body.errors[0].params.newest], [409, 'behind', 5]);
  same('…and mine goes on top when I say so', (await ask('POST', `${id}/publish`, { note: 'x', over: 5 }, { 'If-Match': r.etag })).body.number, 6);
  same('the versions, the newest first', [(await ask('GET', `${id}/version`)).body.map((v) => v.number), (await ask('GET', `${id}/version/2`)).body.document.steps.length], [[6, 5, 4, 3, 2, 1], order.steps.length]);
  check('a version as YAML', /^apiVersion: flow\/v1/.test((await ask('GET', `${id}/version/2/export`)).text));
  same('a newer one from the app can be looked at', (await ask('GET', `/flow/${purchase.name}/version/2`)).body.source, 'yaml');
  same('paused, and going on', [(await ask('POST', `${id}/pause`)).body.state, (await ask('POST', `${id}/resume`, { held: 'drop' })).body.problem, (await ask('POST', `${id}/resume`)).body.state], ['paused', 'reason', 'active']);
  r = await ask('POST', '/flow', { title: 'Pesanan khusus', from: { flow: order.name, version: 2 } });
  same('a flow made from another', [r.status, r.body.id, r.body.state, (await ask('GET', '/flow/pesanan-khusus/draft')).body.document.title], [201, 'pesanan-khusus', 'draft', 'Pesanan khusus']);
  same('…not twice', (await ask('POST', '/flow', { title: 'Pesanan khusus', from: 'empty' })).body.problem, 'exists');
  same('a draft that is thrown away', [(await ask('DELETE', '/flow/pesanan-khusus/draft')).status, (await ask('GET', '/flow/pesanan-khusus')).status], [204, 404]);

  who = { user: { id: 'usr-rina', name: 'Rina' }, components: { flow: { flow: ['read', 'update', 'publish'] }, stock: { reserveProductStock: [] }, bill: { customerBill: ['create'] } } };
  draft = await ask('GET', `${id}/draft`);
  r = await ask('PUT', `${id}/draft`, { document: C.write(draft.body.document, 'approve', ['due'], '5d') }, { 'If-Match': draft.etag });
  const rights = await ask('POST', `${id}/publish`, { note: '' }, { 'If-Match': r.etag });
  same('nobody publishes what they may not do themselves', [rights.status, rights.body.problem, rights.body.errors.map((e) => e.path)], [403, 'rights', ['reserve']]);
  who = { user: { id: 'usr-rina', name: 'Rina' }, components: { flow: { flow: ['read'] } } };
  same('whoever may only look', [(await ask('GET', id)).status, (await ask('PUT', `${id}/draft`, { document: order }, { 'If-Match': r.etag })).status, (await ask('POST', `${id}/pause`)).status], [200, 403, 403]);
  who = null;
  same('nobody is signed in', [(await ask('GET', id)).status, (await ask('GET', id)).body.problem], [401, 'session']);
  same('everything else is for somebody else', [(await ask('GET', '/run')).status, (await ask('GET', '/task?mine=true')).status, (await ask('GET', '/flowers')).status], [418, 418, 418]);
  server.close();
};

// ── a process, on the picture of its flow ──

parts.runs = async () => {
  /** Every status a process has (flow-api.md, 4), and every state of a step. */
  const STATUS = ['held', 'running', 'waiting', 'attention', 'undoing', 'completed', 'undone', 'cancelled'];
  const STATE = ['ready', 'working', 'waiting', 'done', 'refused', 'stuck', 'skipped', 'stopped', 'undone'];
  const all = Object.entries(RUNS);
  same('there is an example of every status', STATUS.filter((x) => !all.some(([, r]) => r.status === x)), []);
  for (const [name, run] of all) {
    const known = new Map(run.document.steps.map((x) => [x.id, x]));
    const wrong = [
      ...(STATUS.includes(run.status) ? [] : [run.status]),
      ...run.steps.flatMap((x) => [...(known.get(x.step)?.type === x.type ? [] : [`${x.step} is no ${x.type}`]), ...(STATE.includes(x.state) ? [] : [`${x.step}: ${x.state}`]), ...(x.decided && !known.get(x.step).outcomes.some((o) => o.id === x.decided.outcome) ? [`${x.step}: ${x.decided.outcome}`] : [])]),
      ...(['now', 'attention', 'startedAt', 'endedAt', 'startedBy', 'ended', 'about', 'may'].filter((k) => !(k in run))),
    ];
    same(`a process as the contract has it: ${name}`, wrong, []);
  }
  for (const lang of ['id', 'en']) {
    const { exitsTaken, stateOf, visitsOf } = await runtime('flow/progress.ts', lang);
    const { graphOf } = await runtime('flow/graph.ts', lang);
    const silent = all.flatMap(([name, run]) => [...visitsOf(run)].map(([id, own]) => [`${name} ${id}`, stateOf(own)]).filter(([, { is, words }]) => !is || !words?.trim() || /undefined|null|NaN|\bP\d|PT\d/.test(words)).map(([at, w]) => `${at}: ${JSON.stringify(w)}`));
    same(`how every step is, in words (${lang})`, silent, []);
    // the ways it took are ways of the flow, and lead to where it was next
    const lost = all.flatMap(([name, run]) => {
      const g = graphOf(run.document);
      return [...visitsOf(run)].flatMap(([id, own]) => [...exitsTaken(run, id, own)].filter((n) => !g.exits.get(id).some((e) => e.name === n)).map((n) => `${name} ${id}: ${n}`));
    });
    same(`the ways a process took are ways of its flow (${lang})`, lost, []);
  }
  const { exitsTaken, stateOf, visitsOf } = await runtime('flow/progress.ts');
  const way = (name, step) => [...exitsTaken(RUNS[name], step, visitsOf(RUNS[name]).get(step))];
  same('which way it took', [way('refused', 'reserve'), way('waiting', 'big-order'), way('completed', 'big-order'), way('undone', 'approve'), way('overdue', 'approve'), way('waiting', 'approve')], [['refused.not-enough'], ['branches.0'], ['otherwise'], ['outcomes.1'], ['overdue'], []]);
  same('the same step more than once', stateOf(visitsOf(RUNS.parallel).get('approve-head')).words.replace(/^.*?\(/, '('), '(2 kali)');
  same('a step for every line', stateOf(visitsOf(RUNS.each).get('check-lines')), { is: 'stuck', words: '12 dari 20 baris, 1 bermasalah' });
};

// ── in a portal ──

parts.portal = async () => {
  const { inputOf, portalOf } = await import('./portalKit.mjs');
  const { catalogOf } = await import('../src/portal/flows.mjs');
  const { checkFlow } = await runtime('../mock/flowCheck.ts');
  const { capabilities, documents } = inputOf('penjualan');
  const { files, spec } = portalOf('penjualan');
  const catalog = catalogOf(spec, capabilities);
  same('a portal can put flows together from its own components', [catalog.components.map((c) => c.component), catalog.roles.length > 2], [['party', 'catalog', 'order', 'stock', 'bill', 'people'], true]);
  same('its flows are right for them', documents.map((d) => [d.name, checkFlow(d, catalog).map((p) => `${p.step} ${p.code}`)]), [['pesanan-sampai-tagihan', []]]);
  check('they are in its mock API, and behind its menu', /flowMock\(/.test(files.get('vite.config.ts')) && files.has('mock/flows.ts') && /page: FlowPage/.test(files.get('src/app/shell.tsx')));

  const without = portalOf('directory');
  same('an application without flows has nothing of them', [without.spec.app.flow, [...without.files].filter(([rel, text2]) => /(^|\/)flow/i.test(rel) || /from '[^']*\/flow['/]/.test(text2)).map(([rel]) => rel)], [undefined, []]);

  // the part is the same in every portal: nothing of one application is in it
  const own = ['order', 'stock', 'bill', 'party', 'procurement', 'inspection', 'productOrder', 'customerBill', 'productStock', 'penjualan'];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const said = walk(PART).flatMap((file) => fs.readFileSync(file, 'utf8').split('\n').flatMap((line, i) => {
    const code = line.replace(/\/\/.*$|^\s*\*.*$|\/\*.*?\*\//g, '');
    return new RegExp(`['"\`](?:${own.join('|')})[.'"\`]`).test(code) ? [`${path.relative(PART, file)}:${i + 1} ${code.trim().slice(0, 100)}`] : [];
  }));
  same('nothing of an application is written into the part', said, []);
};

// ── when a flow with a schedule begins next: the cases of be-go/internal/flow/rules/schedule_test.go ──

parts.schedule = async () => {
  const { nextOf } = await runtime('../mock/schedule.ts');
  const { scheduleWords } = await runtime('flow/say.ts');
  const local = (d) => d && new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' ');
  for (const [name, schedule, from, wanted] of [
    ['later today', { every: 'day', at: '07:00' }, '2026-12-31 06:59', '2026-12-31 07:00'],
    ['at the moment itself it is the next one', { every: 'day', at: '07:00' }, '2026-12-31 07:00', '2027-01-01 07:00'],
    ['the next of several days', { every: 'week', on: ['mon', 'fri'], at: '08:30' }, '2026-12-29 10:00', '2027-01-01 08:30'],
    ['the week after', { every: 'week', on: ['thu'], at: '08:30' }, '2026-12-31 08:30', '2027-01-07 08:30'],
    ['a day of the month', { every: 'month', on: [1, 15], at: '00:00' }, '2027-01-02 00:00', '2027-01-15 00:00'],
    ['a month without that day has its last one', { every: 'month', on: [31], at: '23:59' }, '2027-01-31 23:59', '2027-02-28 23:59'],
    ['and only once', { every: 'month', on: [29, 30, 31], at: '23:59' }, '2027-02-28 23:59', '2027-03-29 23:59'],
    ['no days at all', { every: 'week', at: '07:00' }, '2026-12-31 07:00', null],
  ]) same(name, local(nextOf(schedule, new Date(from.replace(' ', 'T')))), wanted);
  same('it is told in words', scheduleWords({ every: 'week', on: ['mon', 'fri'], at: '07:30' }), 'Setiap Senin dan Jumat pukul 07.30');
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
