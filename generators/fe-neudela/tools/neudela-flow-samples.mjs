// neudela-flow-samples.mjs — flows to test with: the ones of the contract, and random ones. The random ones come from a
// fixed seed, so a fault can be looked at again.
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { FE_NEUDELA, GENERATORS } from '../../shared/paths.mjs';

/** What only these tests need: a catalog, answers of the service, sentences that were read and found right. */
export const TESTDATA = path.join(FE_NEUDELA, 'testdata', 'flow');

/** The three flows of the contract: an order that becomes a bill, a purchase, and an inspection. */
export const FLOWS = yaml.loadAll(fs.readFileSync(path.join(GENERATORS, 'shared', 'flow', 'testdata', 'examples.flow.yaml'), 'utf8'));

/** What GET /catalog answers for these three: the parts of the app, its roles, its flows. */
export const CATALOG = JSON.parse(fs.readFileSync(path.join(TESTDATA, 'catalog.json'), 'utf8'));

export function randomly(seed) {
  let now = seed;
  return () => {
    now = (now * 1103515245 + 12345) & 0x7fffffff;
    return now / 0x7fffffff;
  };
}

/**
 * A flow of about this many steps: chains with refusals, decisions of one to three branches of which three in four
 * come back, and approvals that lead to an undo. `together` = with ways that go on at the same time, and with what
 * is done for every line of a list, inside each other as well.
 */
export function randomFlow(rnd, size, { together = false } = {}) {
  const pick = (n) => Math.floor(rnd() * n);
  const steps = [];
  let n = 0;
  const add = (step) => {
    const id = `s${n}`;
    n += 1;
    steps.push({ id, title: `Step ${n}`, ...step });
    return id;
  };
  const way = (room, after, deep, join) => {
    let next = after;
    let left = room;
    while (left > 0) {
      const kind = rnd();
      if (kind < 0.62 || deep > 4 || left < 3) {
        const refused = rnd() < 0.16 ? { refused: { x: join || rnd() < 0.5 ? (join ?? 'done') : add({ type: 'action', next: 'done' }) } } : {};
        next = add({ type: 'action', next, ...refused });
        left -= refused.refused ? 2 : 1;
      } else if (together && kind > 0.86) {
        const each = rnd() < 0.5;
        const meet = next === 'done' ? add({ type: 'action', next }) : next;
        const part = () => {
          const r = pick(Math.max(1, Math.floor(left / 2)));
          left -= r;
          return way(r, meet, deep + 1, meet);
        };
        next = each ? add({ type: 'each', rows: 'start.x', do: part(), join: meet }) : add({ type: 'parallel', branches: Array.from({ length: 2 + pick(2) }, (_, i) => ({ title: `Part ${i + 1}`, next: part() })), join: meet });
        left -= 1;
      } else if (kind < 0.82) {
        const count = 1 + pick(3);
        const back = next;
        const branches = Array.from({ length: count }, (_, i) => {
          const r = pick(Math.max(1, Math.floor(left / (count + 1))));
          left -= r;
          return { title: `Branch ${i + 1}`, next: way(r, join || rnd() < 0.75 ? back : 'done', deep + 1, join) };
        });
        const r = pick(Math.max(1, Math.floor(left / 3)));
        left -= r;
        next = add({ type: 'decision', otherwise: { title: 'Else', next: way(r, back, deep + 1, join) }, branches });
        left -= 1;
      } else {
        const undo = join ? join : add({ type: 'undo', next: 'done' });
        next = add({ type: 'approval', outcomes: [{ id: 'a', title: 'Yes', next }, { id: 'b', title: 'No', next: undo }], overdue: { next: undo } });
        left -= 2;
      }
    }
    return next;
  };
  const first = way(size, 'done', 0);
  return { apiVersion: 'flow/v1', kind: 'Flow', name: 'random', start: { event: 'order.productOrder.created', next: first === 'done' ? add({ type: 'action', next: 'done' }) : first }, steps: [...steps, { id: 'done', title: 'Done', type: 'end' }] };
}
