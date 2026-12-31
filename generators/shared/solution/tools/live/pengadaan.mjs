/**
 * The story of the application Pengadaan for solution-live.mjs: somebody asks for goods, their head and for large sums a
 * director agree, the goods come in and add to the stock, an officer checks them where they are, and the purchase is
 * closed once nobody has complained. Nearly everything in it is done by people who have signed in; the outside system
 * only keeps the suppliers and the goods.
 */

/** What runs in processes of its own in the other shape: the owner of what purchases name, and where people sign in. */
export const split = ['supplier', 'inspection'];

/** Two rows are checked at once, so either of their checks can be the first. */
export const races = ['PRK'];

/** What the outside system may do (RBAC_FILE). */
export const rights = ['supplier:*:*', 'procurement:*:*'];

const SUPPLIER = '/tmf-api/partyManagement/v5';
const BUY = '/api/procurement/v1';
const CHECK = '/api/inspection/v1';
const FLOW = '/api/flow/v1';
const MAIN = 'pembelian-barang';

const keyOf = (name) => `live-${name.replaceAll(' ', '-')}`;

export async function story(t) {
  const purchase = (id) => `${BUY}/purchaseOrder/${id}`;
  const runsOf = (id, who) => t.ask('GET', `${FLOW}/run?about=${encodeURIComponent(`procurement.purchaseOrder/${id}`)}`, { who });
  const status = (id) => t.ask('GET', purchase(id)).then((r) => r.body.status);

  /** Waits until the process of a purchase is at a step that is called so, or has ended, and gives it. */
  const at = (name, id, ...titles) => t.until(`the process of ${name} is at ${titles.join(' or ')}`, async () => {
    const res = await runsOf(id);
    const run = Array.isArray(res.body) ? res.body.find((r) => r.flow.id === MAIN) : null;
    const where = run && [run.status, ...(run.now ?? []).map((n) => n.title)];
    return { ok: where?.some((w) => titles.includes(w)), value: run, status: res.status, body: res.body };
  });
  /** The open task of somebody about a purchase. */
  const taskOf = (who, name, id, title) => t.until(`${name}: "${title}" is a task of ${who}`, async () => {
    const res = await t.ask('GET', `${FLOW}/task?mine=true&status=open`, { who });
    const task = Array.isArray(res.body) ? res.body.find((x) => x.about?.id === id && x.title === title) : null;
    return { ok: task, value: task, status: res.status, body: res.body };
  });
  let decisions = 0;
  const decide = async (who, name, id, title, outcome, note) => {
    const task = await taskOf(who, name, id, title);
    decisions += 1;
    t.called(task.id, `task ${decisions}: ${title} of ${name}`);
    await t.step(`what ${who} sees of ${name} (${decisions})`, 200, 'GET', `${FLOW}/task/${task.id}`, { who });
    return t.step(`${who} decides about ${name}: ${outcome} (${decisions})`, 200, 'POST', `${FLOW}/task/${task.id}/decide`, { who, body: { outcome, ...(note ? { note } : {}) }, key: keyOf(`decision ${decisions}`) });
  };

  // ── the application starts, with its people, places and forms ──
  await t.start('--seed', 'people');
  await t.settled();
  for (const who of ['sinta', 'budi', 'hadi', 'joko', 'cika', 'wawan', 'agus', 'nita']) await t.signIn(who, `${CHECK}/session`);
  await t.step('the outside system has nothing to do with people', 403, 'GET', `${CHECK}/person`);

  // ── from whom, and what ──
  const seller = { id: '', name: 'CV Kursi Nyaman' };
  seller.id = t.called((await t.step('the supplier', 201, 'POST', `${SUPPLIER}/organization`, { body: { '@type': 'Organization', name: seller.name, organizationType: 'Perabot kantor' } })).id, 'supplier');
  const good = async (code, name, unitPrice) => t.called((await t.step(`the good ${code}`, 201, 'POST', `${BUY}/item`, { body: { code, name, unit: 'buah', unitPrice }, key: keyOf(code) })).id, code);
  const chair = await good('KRS-01', 'Kursi kerja', 1250000);
  const desk = await good('MJA-01', 'Meja kerja', 2750000);
  await t.step('a second good with that code', 409, 'POST', `${BUY}/item`, { body: { code: 'KRS-01', name: 'Kursi lain', unit: 'buah', unitPrice: 1 } });
  const stock = (id) => t.ask('GET', `${BUY}/item/${id}`).then((r) => Number(r.body.stock));

  // ── what is not there is not stored, and a purchase is not made by hand past the engine ──
  const line = [{ sku: 'KRS-01', itemName: 'Kursi kerja', quantity: 1, unitPrice: 1250000 }];
  await t.step('a purchase from a supplier who is not there', 422, 'POST', `${BUY}/purchaseOrder`, {
    body: { purpose: 'Uji', totalAmount: 1250000, supplier: { id: 'org-none', name: 'Tidak ada', '@referredType': 'Organization' }, line }, is: (body) => body.errors?.[0]?.path === 'supplier' && body.errors[0].code === 'reference',
  });
  await t.step('a purchase without goods', 400, 'POST', `${BUY}/purchaseOrder`, { body: { purpose: 'Uji', totalAmount: 1, supplier: { id: seller.id } } });

  /** Sinta asks for goods at the front door, which knows what they cost. */
  const asked = async (name, items, total) => {
    const body = { supplier: { id: seller.id }, purpose: name, items: items.map(([id, quantity]) => ({ good: { id }, quantity })) };
    const made = await t.step(`${name} is asked for`, 201, 'POST', '/bff/do/order-goods', { who: 'sinta', body, key: keyOf(name), is: (b) => Number(b.computed?.total) === total });
    return t.called(made.record.id, name);
  };

  // ── a small one: sent back once, agreed to, sent, received, checked, and closed ──
  const small = await asked('small purchase', [[chair, 10], [desk, 2]], 18000000);
  await t.step('it is submitted, and names its supplier', 200, 'GET', purchase(small), { who: 'budi', is: (b) => b.status === 'submitted' && b.supplier?.name === seller.name && b.line.length === 2 });
  await t.step('sinta may not decide about it', 403, 'POST', `${purchase(small)}/approve`, { who: 'sinta' });
  await t.step('nor change it any more', 409, 'PATCH', purchase(small), { who: 'sinta', body: { purpose: 'Lain' }, is: (b) => b.problem === 'status' });
  await decide('budi', 'the small purchase', small, 'Persetujuan kepala bagian', 'revise', 'Kursinya cukup delapan');
  await at('the small purchase', small, 'Tunggu perbaikan');
  await t.step('it has to be corrected, and says what', 200, 'GET', purchase(small), { who: 'sinta', is: (b) => b.status === 'revision' && b.revisionNote === 'Kursinya cukup delapan' });
  await t.step('sinta corrects it', 200, 'PATCH', purchase(small), {
    who: 'sinta', body: { totalAmount: 15500000, line: [{ sku: 'KRS-01', itemName: 'Kursi kerja', quantity: 8, unitPrice: 1250000 }, { sku: 'MJA-01', itemName: 'Meja kerja', quantity: 2, unitPrice: 2750000 }] },
  });
  await t.step('and submits it again', 200, 'POST', `${purchase(small)}/resubmit`, { who: 'sinta', key: keyOf('resubmit') });
  const again = await taskOf('budi', 'the small purchase', small, 'Persetujuan kepala bagian');
  const seen = await t.ask('GET', `${FLOW}/task/${again.id}`, { who: 'budi' });
  t.check('budi sees what it is now, not what it was', JSON.stringify(seen.body).includes('15500000') && !JSON.stringify(seen.body.show ?? seen.body).includes('18000000'), seen.body);
  await decide('budi', 'the small purchase', small, 'Persetujuan kepala bagian', 'approved');
  await at('the small purchase', small, 'Tunggu barang datang');
  t.check('the small purchase: sent to the supplier', await status(small) === 'sent', await status(small));

  await t.step('budi may not receive goods', 403, 'POST', `${purchase(small)}/receive`, { who: 'budi' });
  await t.step('joko receives them', 200, 'POST', `${purchase(small)}/receive`, { who: 'joko', key: keyOf('receive'), is: (b) => b.status === 'received' && !!b.receivedAt });
  t.check('what came in is in stock', await stock(chair) === 8 && await stock(desk) === 2, [await stock(chair), await stock(desk)]);
  await t.step('received again with the same key: the same answer', 200, 'POST', `${purchase(small)}/receive`, { who: 'joko', key: keyOf('receive') });
  t.check('and nothing is added twice', await stock(chair) === 8, await stock(chair));
  await decide('joko', 'the small purchase', small, 'Siapkan tempat di gudang', 'ready');

  // ── an officer checks each kind of good, where it is ──
  const jobs = await t.until('wawan has a job for each of the two', async () => {
    const res = await t.ask('GET', `${CHECK}/inspection?sort=subject`, { who: 'wawan' });
    const mine = Array.isArray(res.body) ? res.body.filter((x) => x.subject?.includes(' · ')) : [];
    return { ok: mine.length === 2, value: mine, status: res.status, body: res.body };
  });
  t.check('each says what is to be checked', jobs.map((j) => j.subject.split(' · ')[1]).sort().join() === 'KRS-01,MJA-01', jobs.map((j) => j.subject));
  for (const job of jobs) {
    const code = job.subject.split(' · ')[1];
    const one = `${CHECK}/inspection/${t.called(job.id, `check of ${code}`)}`;
    const begun = await t.step(`wawan begins with ${code}`, 200, 'POST', `${one}/start`, { who: 'wawan', key: keyOf(`start ${code}`) });
    await t.step(`${code}: not everything is answered`, 400, 'POST', `${one}/submit`, { who: 'wawan', headers: { 'If-Match': begun.round.revision }, body: { answers: { sesuai: 'pass' } }, is: (b) => b.problem === 'answers' });
    await t.step(`${code}: sent`, 200, 'POST', `${one}/submit`, { who: 'wawan', headers: { 'If-Match': begun.round.revision }, body: { answers: { sesuai: 'pass', jumlah: code === 'KRS-01' ? '8' : '2' } }, key: keyOf(`submit ${code}`) });
    await t.step(`${code}: wawan may not check his own work`, 403, 'POST', `${one}/approve`, { who: 'wawan', body: {} });
    await t.step(`${code}: cika agrees`, 200, 'POST', `${one}/approve`, { who: 'cika', body: { note: 'Sesuai' }, key: keyOf(`approve ${code}`) });
    // the next one is only checked when the process of this one has ended: both shapes then hear of them in the same order
    await t.until(`the process of checking ${code} has ended`, async () => {
      const res = await t.ask('GET', `${FLOW}/run?flow=periksa-barang&status=completed`, { who: 'agus' });
      return { ok: Array.isArray(res.body) && res.body.length > jobs.indexOf(job), status: res.status, body: res.body };
    });
  }
  await at('the small purchase', small, 'Masa keluhan');
  t.comes('complaints');
  let run = await at('the small purchase', small, 'completed', 'attention');
  t.check('the small purchase: its process ends well', run.status === 'completed' && run.ended?.as !== 'stopped', run);
  await t.step('and it is closed', 200, 'GET', purchase(small), { is: (b) => b.status === 'closed' });

  // ── a large one: one of the directors has to agree, and it cannot be who agreed before ──
  const large = await asked('large purchase', [[desk, 20]], 55000000);
  await decide('budi', 'the large purchase', large, 'Persetujuan kepala bagian', 'approved', 'Untuk kantor baru');
  await at('the large purchase', large, 'Persetujuan direktur');
  const none = await t.ask('GET', `${FLOW}/task?mine=true&status=open`, { who: 'budi' });
  t.check('budi has no task about it any more', !none.body.some((x) => x.about?.id === large), none.body);
  await decide('hadi', 'the large purchase', large, 'Persetujuan direktur', 'rejected', 'Tahun depan saja');
  run = await at('the large purchase', large, 'completed', 'undone', 'attention');
  t.check('the large purchase: its process ends, and says that it did not go through', run.ended?.as === 'stopped' || run.status === 'undone', run);
  await t.step('and it is cancelled', 200, 'GET', purchase(large), { who: 'sinta', is: (b) => b.status === 'cancelled' && b.cancelReason === 'Tidak disetujui' });

  // ── cancelled while somebody is asked: the task goes away ──
  const regret = await asked('regretted purchase', [[chair, 1]], 1250000);
  await taskOf('budi', 'the regretted purchase', regret, 'Persetujuan kepala bagian');
  await t.step('sinta cancels it', 200, 'POST', `${purchase(regret)}/cancel`, { who: 'sinta', body: { cancelReason: 'Salah pesan' }, key: keyOf('regret') });
  run = await at('the regretted purchase', regret, 'undone', 'completed', 'cancelled', 'attention');
  t.check('the regretted purchase: its process ends', run.status === 'undone', run);
  const left = await t.ask('GET', `${FLOW}/task?mine=true&status=open`, { who: 'budi' });
  t.check('and nobody is asked about it any more', !left.body.some((x) => x.about?.id === regret), left.body);

  // ── nobody answers: whoever looks after the processes sees it, and asks again ──
  const slow = await asked('forgotten purchase', [[chair, 2]], 2500000);
  await taskOf('budi', 'the forgotten purchase', slow, 'Persetujuan kepala bagian');
  t.comes('approve-head');
  await at('the forgotten purchase', slow, 'attention');
  const stuck = await t.until('agus sees that it waits for somebody', async () => {
    const res = await t.ask('GET', `${FLOW}/run?mine=true&status=attention`, { who: 'agus' });
    const one = Array.isArray(res.body) ? res.body.find((r) => r.about?.id === slow) : null;
    return { ok: one, value: one, status: res.status, body: res.body };
  });
  t.called(stuck.id, 'process of the forgotten purchase');
  await t.step('agus has budi asked again', 200, 'POST', `${FLOW}/run/${stuck.id}/retry`, { who: 'agus', key: keyOf('retry') });
  await decide('budi', 'the forgotten purchase', slow, 'Persetujuan kepala bagian', 'rejected', 'Sudah tidak perlu');
  await at('the forgotten purchase', slow, 'completed', 'undone');
  t.check('the forgotten purchase is cancelled', await status(slow) === 'cancelled', await status(slow));

  // ── who sees what ──
  await t.step('nita, who has no role, sees no purchases', 403, 'GET', `${BUY}/purchaseOrder`, { who: 'nita' });
  await t.step('nor suppliers', 403, 'GET', `${SUPPLIER}/organization`, { who: 'nita' });
  await t.step('wawan sees no purchases either', 403, 'GET', `${BUY}/purchaseOrder`, { who: 'wawan' });
  await t.step('sinta sees no checks', 403, 'GET', `${CHECK}/inspection`, { who: 'sinta' });
  await t.step('a supplier with what was bought there', 200, 'GET', `/bff/view/supplier-summary?supplier=${seller.id}`, { who: 'sinta', is: (b) => b.supplier?.name === seller.name && b.purchases?.length === 4 });
  await t.settled();

  // ── the owner of the suppliers is away: nothing new names one, and what is there goes on ──
  const late = { purpose: 'Pembelian susulan', totalAmount: 1250000, supplier: { id: seller.id, name: seller.name, '@referredType': 'Organization' }, line };
  if (t.apart) {
    await t.down('supplier');
    await t.step('while supplier is away: a new purchase', 503, 'POST', `${BUY}/purchaseOrder`, { alone: true, body: late, key: keyOf('late'), is: (b, headers) => b.problem === 'component-down' && b.component === 'supplier' && headers['retry-after'] !== undefined });
  }
  await t.step('an old purchase is still there', 200, 'GET', purchase(small));
  await t.settled();
  await t.stop();
  await t.start();
  const waited = t.called((await t.step('a purchase of the outside system, once everything is back', 201, 'POST', `${BUY}/purchaseOrder`, { body: late, key: keyOf('late') })).id, 'late purchase');
  await decide('budi', 'the late purchase', waited, 'Persetujuan kepala bagian', 'rejected', 'Sudah dibeli');
  await at('the late purchase', waited, 'completed', 'undone');
  await t.settled();

  // ── generated again, with what is in the database ──
  await t.stop();
  const kept = t.tables();
  const made = t.generate();
  t.need('generating again writes nothing', made.code === 0 && /backend\/\s+ditulis 0,.*dihapus 0/.test(made.out) && /deploy\/\s+ditulis 0,.*dihapus 0/.test(made.out), made.out);
  await t.start();
  await t.step('the small purchase is as it was', 200, 'GET', purchase(small), { is: (b) => b.status === 'closed' });
  t.unchanged('and nothing in the database has changed', kept);
}
