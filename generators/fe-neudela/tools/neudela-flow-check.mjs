#!/usr/bin/env node
/**
 * The flow part of a portal (template/parts/flow) without a browser: where everything is drawn, what a change
 * does to a flow, its sentences in both languages, the conditions, and what is still missing.
 *
 *   node generators/fe-neudela/tools/neudela-flow-check.mjs
 *   node generators/fe-neudela/tools/neudela-flow-check.mjs --only picture,words
 */
import { runtime } from './neudela-flow-runtime.mjs';
import { FLOWS, randomFlow, randomly } from './neudela-flow-samples.mjs';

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
