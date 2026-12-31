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

/** What GET /catalog answers for these three: the parts of the app, its roles, its flows, and the types of step as the engine describes them. */
export const CATALOG = { ...JSON.parse(fs.readFileSync(path.join(TESTDATA, 'catalog.json'), 'utf8')), steps: JSON.parse(fs.readFileSync(path.join(GENERATORS, 'shared', 'flow', 'steps.json'), 'utf8')).id };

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

// ── what the app to look at begins with ──

const at = (d, id) => d.steps.find((s) => s.id === id);
const changed = (d, change) => { const x = structuredClone(d); change(x, (id) => at(x, id)); return x; };
const [ORDER, PURCHASE, INSPECT] = FLOWS;
const SARI = { id: 'usr-sari', name: 'Sari Wulandari' };
const limit = (value) => ({ all: [{ field: 'start.total', atLeast: { value: { value, unit: 'IDR' } } }] });
const flow = (name, title, more) => ({ apiVersion: 'flow/v1', kind: 'Flow', name, title, ...more });

/** Flows in every state: in force with older versions, with a newer one offered, paused, broken, and never published. */
export const SEEDS = [
  {
    document: ORDER,
    versions: [
      { document: changed(ORDER, (d, s) => { s('big-order').branches = [{ title: 'Di atas 5 juta', when: limit(5_000_000), next: 'approve' }]; s('approve').due = '2d'; delete s('reserve').refused; d.steps = d.steps.filter((x) => !['hold-order', 'held'].includes(x.id)); }), publishedAt: '2026-11-03T02:00:00Z', note: null },
      { document: changed(ORDER, (d, s) => { s('big-order').branches = [{ title: 'Di atas 5 juta', when: limit(5_000_000), next: 'approve' }]; s('approve').due = '2d'; }), publishedAt: '2026-11-21T03:30:00Z', publishedBy: SARI, note: 'Pesanan ditahan bila stok kurang.' },
      { document: ORDER, publishedAt: '2026-12-12T07:05:00Z', publishedBy: SARI, note: 'Batas pesanan besar menjadi Rp 10.000.000.' },
    ],
    runs: { running: 4, waiting: 12, attention: 1 },
  },
  { document: PURCHASE, versions: [{ document: PURCHASE, publishedAt: '2026-10-14T04:00:00Z' }], offered: changed(PURCHASE, (d, s) => { s('approve-head').due = '1d'; }), runs: { waiting: 2 } },
  { document: INSPECT, versions: [{ document: INSPECT, publishedAt: '2026-10-14T04:00:00Z' }], paused: true, runs: { held: 2, waiting: 1 } },
  {
    document: flow('ingatkan-pembayaran', 'Ingatkan pembayaran', {
      description: 'Mengingatkan pelanggan tujuh hari sesudah tagihan terbit.',
      start: { event: 'bill.customerBill.created', next: 'tunggu' },
      steps: [
        { id: 'tunggu', title: 'Tunggu tujuh hari', type: 'wait', for: '7d', next: 'ingatkan' },
        { id: 'ingatkan', title: 'Kirim pengingat', type: 'action', action: 'bill.customerBill.remind', input: { record: { from: 'start' } }, next: 'selesai' },
        { id: 'selesai', title: 'Selesai', type: 'end' },
      ],
    }),
  },
  {
    unpublished: true, origin: 'canvas',
    document: flow('retur-barang', 'Retur barang', {
      description: 'Barang yang dikembalikan pelanggan masuk ke stok lagi.',
      start: { next: 'selesai' }, steps: [{ id: 'selesai', title: 'Selesai', type: 'end' }],
    }),
  },
];

const money = (value) => ({ priceType: 'nonRecurring', price: { taxIncludedAmount: { value, unit: 'IDR' }, '@type': 'Price' }, '@type': 'OrderPrice' });
const order = (n, state, customer, items, total, day) => ({
  id: `ORD-202612-000${n}`, state, creationDate: `2026-12-${day}T0${n % 9}:12:00Z`, '@type': 'ProductOrder',
  relatedParty: [{ role: 'Customer', partyOrPartyRole: { id: customer[0], name: customer[1], '@referredType': 'Organization' } }],
  productOrderItem: items.map(([id, name, quantity, price], i) => ({ id: String(i + 1), quantity, state, productOffering: { id, name }, itemPrice: [money(price)] })),
  ...(total ? { orderTotalPrice: [money(total)] } : {}),
});
const [MAJU, SINAR, KARYA, BAROKAH] = [['org-7', 'Toko Maju Jaya'], ['org-8', 'CV Sinar Abadi'], ['org-9', 'PT Karya Mandiri'], ['org-10', 'Toko Barokah']];
const [CHAIR, TABLE, LAMP, SHELF] = [['off-1', 'Kursi kerja'], ['off-2', 'Meja rapat'], ['off-3', 'Lampu meja'], ['off-4', 'Lemari arsip']];
const named = (rows) => rows.map(([id, name]) => ({ id, name }));

/** Records of the other parts of the app, by the address they are read at. */
export const RECORDS = {
  'order.productOrder': [
    order(42, 'acknowledged', MAJU, [[...CHAIR, 2, 2_500_000], [...TABLE, 1, 7_500_000]], 12_500_000, 26),
    order(41, 'acknowledged', SINAR, [[...LAMP, 4, 800_000]], 3_200_000, 26),
    order(40, 'inProgress', KARYA, [[...SHELF, 9, 3_100_000]], 27_900_000, 25),
    order(39, 'held', BAROKAH, [[...TABLE, 2, 7_550_000]], 15_100_000, 25),
    order(38, 'acknowledged', MAJU, [[...LAMP, 1, 800_000]], 0, 24),
    ...Array.from({ length: 12 }, (_, i) => order(37 - i, i % 3 ? 'completed' : 'acknowledged', [MAJU, SINAR, KARYA, BAROKAH][i % 4], [[...[CHAIR, TABLE, LAMP, SHELF][i % 4], 1 + (i % 5), 1_000_000]], 1_000_000 * (1 + (i % 5)), 23 - i)),
  ],
  'party.organization': named([MAJU, SINAR, KARYA, BAROKAH]),
  'party.individual': [{ id: 'per-1', fullName: 'Dewi Lestari' }, { id: 'per-2', fullName: 'Budi Santoso' }],
  'catalog.productOffering': named([CHAIR, TABLE, LAMP, SHELF]),
  'procurement.purchase-orders': [{ id: 'po-7', number: 'PO-7', status: 'submitted', supplier: { id: 'sup-1', name: 'PT Sumber Kayu' }, totalAmount: 60_000_000, line: [{ sku: 'KYU-1', quantity: 10, unitPrice: 6_000_000 }] }, { id: 'po-6', number: 'PO-6', status: 'approved', totalAmount: 12_000_000, line: [{ sku: 'LMP-2', quantity: 20, unitPrice: 600_000 }] }],
  'inspection.sites': named([['site-a', 'Gedung A'], ['site-b', 'Gedung B']]),
  'inspection.sheet-versions': named([['ver-door-1', 'Lembar periksa pintu'], ['ver-goods-1', 'Lembar periksa barang']]),
};

/** Processes as the service answers them (GET /run/{id}), one for each thing the picture can say. */
const RUN_FILES = path.join(TESTDATA, 'runs');
export const RUNS = Object.fromEntries((fs.existsSync(RUN_FILES) ? fs.readdirSync(RUN_FILES) : []).filter((f) => f.endsWith('.json')).sort().map((f) => {
  const run = JSON.parse(fs.readFileSync(path.join(RUN_FILES, f), 'utf8'));
  return [f.slice(0, -5), { ...run, document: run.document ?? FLOWS.find((d) => d.name === run.flow.id) }];
}));
