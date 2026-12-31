// The canvas over the flows of the second application (flow-live.mjs --app pengadaan). They have what the first one's has
// not: two rounds of approval, branches side by side, a loop that waits for a correction, a wait of days, and a flow that
// is run once for every row. All of it has to be drawn, told in sentences, tried, changed and published the same way.
import crypto from 'node:crypto';
import { stepOf, until } from '../neudela-flow-page.mjs';
import { seats } from './kit.mjs';

export const apart = 'supplier,inspection';

const API = '/api/flow/v1';
const BUY = '/api/procurement/v1';
const MAIN = 'pembelian-barang';
const PART = 'periksa-barang';

export default async function story({ live, check, part, same, title, api }, { visit, shot }) {
  const { refused, enter } = live.people({ visit });
  const at = seats(live, enter);

  const supplier = await api('POST', '/tmf-api/partyManagement/v5/organization', { '@type': 'Organization', name: 'PT Meja Kokoh', organizationType: 'Perabot kantor' });
  await api('POST', `${BUY}/item`, { code: 'MJA-9', name: 'Meja rapat', unit: 'buah', unitPrice: 5_000_000 }, crypto.randomUUID());
  const purchase = async (quantity) => (await api('POST', `${BUY}/purchaseOrder`, {
    purpose: `Uji ${quantity}`, totalAmount: quantity * 5_000_000, supplier: { id: supplier.id, name: supplier.name, '@referredType': 'Organization' }, line: [{ sku: 'MJA-9', itemName: 'Meja rapat', quantity, unitPrice: 5_000_000 }],
  }, crypto.randomUUID())).id;
  /** The process of a purchase once it is as wanted, in full. */
  async function run(id, wanted, ms = 30_000) {
    const all = await until(() => api('GET', `${API}/run?flow=${MAIN}&about=${encodeURIComponent(`procurement.purchaseOrder/${id}`)}`), ([r]) => r && wanted(r), ms);
    if (!all[0]) throw new Error(`there is no process about ${id}`);
    return api('GET', `${API}/run/${all[0].id}`);
  }
  const waitsAt = (step) => (r) => r.now?.some((n) => n.step === step);
  const decide = async (who, id, step, outcome, note) => {
    const task = await until(async () => (await api('GET', `${API}/task?status=open&limit=100`)).find((t) => t.about?.id === id && t.step === step) ?? (await api('GET', `${API}/task?status=open&limit=100`)).find((t) => t.about?.id === id), Boolean, 20_000);
    await who.call('POST', `${API}/task/${task.id}/decide`, { outcome, ...(note ? { note } : {}) });
  };

  title('what is there');
  const old = await purchase(5); // 25 million, with the version there is now
  await run(old, waitsAt('approve-head'));
  const dewi = await at('dewi', '/flow');
  await part('both flows are drawn', async () => {
    const { page } = dewi;
    await page.locator('.fw-flow', { hasText: 'Pemeriksaan barang' }).first().waitFor();
    await page.locator('.fw-flow', { hasText: 'Pembelian barang' }).getByRole('link').first().click();
    await page.locator('.fw-card').first().waitFor();
    const there = await page.locator('.fw-home .fw-card').evaluateAll((all) => all.map((c) => c.dataset.id));
    const document = await dewi.draft(MAIN);
    const lost = document.steps.filter((s) => s.type !== 'end').map((s) => s.id).filter((id) => !there.includes(id));
    same('every step is drawn, also those side by side and those for every row', lost, []);
    const words = await page.locator('.fw-home').innerText();
    check('and told in sentences', /50\.000\.000/.test(words) && /3 hari/.test(words) && !/undefined|\[object|steps\.|start\.|item\./.test(words), words.slice(0, 1500));
    await shot(page, 'flow-b-home');
    await dewi.go(`/flow/${PART}`);
    const inner = await page.locator('.fw-home').innerText();
    check('the flow inside it as well, with the records its author chose by name', inner.includes('Tugaskan pemeriksaan') && !/undefined|\[object|ver-terima-1/.test(inner), inner.slice(0, 900));
  });

  title('the limit of the director');
  await part('changed, tried and published', async () => {
    const { page, dialog, panel, button } = dewi;
    await dewi.build(MAIN);
    await dewi.card('large').locator('.fw-card__main').click();
    await dewi.field('branches.0.when').locator('input[inputmode]').fill('20000000');
    await dewi.kept();
    same('the new limit is with the engine', stepOf(await dewi.draft(MAIN), 'large').branches[0].when.all[0].moreThan, 20_000_000);
    check('nothing is wrong with it', await page.getByText('Siap diterbitkan').isVisible(), await page.locator('.fw-bar').innerText());

    await button('Coba').click();
    await panel.getByText(/Langkah 1 dari/).waitFor();
    await button('Sampai akhir').click();
    const end = await panel.locator('.fw-panel__head h2').textContent();
    check('a trial goes through waits, branches and the flow inside, to an end', ['Selesai', 'Pembelian tidak jadi'].includes(end), [end, await panel.innerText()]);
    await shot(page, 'flow-b-trial');

    await button('Kembali menyusun').click();
    await button('Terbitkan').click();
    await dialog.getByText('Terbitkan versi 2?').waitFor();
    await dialog.locator('.fw-skel').waitFor({ state: 'detached' });
    const words = await dialog.innerText();
    check('what changes is said before it is published', /20\.000\.000/.test(words) && /50\.000\.000/.test(words), words);
    await dialog.getByRole('button', { name: 'Terbitkan versi 2' }).click();
    await page.getByText('Versi 2 berlaku sekarang.').waitFor();
  });

  title('what comes of it');
  await part('the next purchase follows it', async () => {
    const [budi, hadi] = [await at('budi', '/task'), await at('hadi', '/task')];
    const next = await purchase(5);
    await run(next, waitsAt('approve-head'));
    for (const id of [old, next]) await decide(budi, id, 'approve-head', 'approved');
    const now = await run(next, waitsAt('approve-director'));
    same('25 million needs a director now', [now.flow.version, now.now.map((n) => n.step)], [2, ['approve-director']]);
    const before = await run(old, (r) => r.now?.length === 2);
    same('the one under way keeps its version: it is with the supplier, and somebody makes room', [before.flow.version, before.now.map((n) => n.step).sort()], [1, ['arrive', 'make-room']]);
    await decide(hadi, next, 'approve-director', 'approved');
    await run(next, (r) => r.now?.length === 2);
    check('and a director answers it', true);

    const agus = await at('agus', `/run/${before.id}`);
    await agus.page.getByText('Tunggu barang datang').first().waitFor();
    const text = await agus.page.locator('.lab-content').innerText();
    check('two branches at once are both on the page of the process', text.includes('Tunggu barang datang') && text.includes('Siapkan tempat di gudang'), text.slice(0, 1200));
    await shot(agus.page, 'flow-b-run');
    for (const v of [budi, hadi, agus]) await v.close();
  });

  await part('a wait is shortened', async () => {
    await dewi.build(MAIN);
    await dewi.card('complaints').locator('.fw-card__main').click();
    await dewi.field('for').locator('input').first().fill('1');
    await dewi.kept();
    same('three days are one now', stepOf(await dewi.draft(MAIN), 'complaints').for, '1d');
    await dewi.close();
  });
  check('no request was refused that the page could have known about', refused.length === 0, [...new Set(refused)].slice(0, 8));
}
