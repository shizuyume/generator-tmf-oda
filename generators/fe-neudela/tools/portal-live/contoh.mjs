// A fresh application with its examples: `run --seed` puts examples.yaml in through the API, so orders begin their
// processes, some wait for a manager and some for stock, and the first page has something to say to everybody. Done
// again it doubles nothing. Last, the list of processes when there are thousands.
import { BILL, CATALOG, FLOW, ORDER, PARTY, STOCK } from './kit.mjs';

export const seed = 'all';

export default async function run({ check, api, until, part, enter, settled, content, shot, stop, start, said, psql, base }) {
  const how = async () => Object.fromEntries(await Promise.all(Object.entries({
    organization: `${PARTY}/organization`, individual: `${PARTY}/individual`, category: `${CATALOG}/category`, price: `${CATALOG}/productOfferingPrice`, offering: `${CATALOG}/productOffering`, stock: `${STOCK}/productStock`, order: `${ORDER}/productOrder`,
  }).map(async ([name, at]) => [name, (await api('GET', `${at}/stats`)).count])));

  const before = await how();
  check('run --seed puts every example in through the API', JSON.stringify(before) === JSON.stringify({ organization: 8, individual: 5, category: 4, price: 12, offering: 12, stock: 10, order: 14 }) && !/ditolak|peringatan/.test(said), [before, said]);
  const runs = await until(() => api('GET', `${FLOW}/run?limit=100`), (all) => all.length === 14 && all.every((r) => ['completed', 'waiting'].includes(r.status)));
  const by = (test) => runs.filter(test).length;
  check('each order began its process: some are billed, some wait for a manager, some for stock, none is in trouble', runs.length === 14 && by((r) => r.status === 'waiting') === 3 && by((r) => r.ended?.as === 'stopped') === 2 && by((r) => r.ended?.as === 'completed') === 9, runs.map((r) => [r.about?.name, r.status, r.ended?.title, r.attention]));
  check('what was accepted has its bill', (await api('GET', `${BILL}/customerBill/stats`)).count === 9);
  const orders = await api('GET', `${ORDER}/productOrder?limit=100`);
  check('an order comes to what the catalog says', orders.every((o) => o.creationDate && o.orderTotalPrice?.[0]?.price.taxIncludedAmount.value > 0));

  await part('the first page of a fresh application', async () => {
    for (const [login, wanted] of [['rina', ['Nilai penjualan', 'Pesanan ditahan', 'Barang terlaris', 'Pelanggan terbesar', 'Kamera Luar Ruang 4MP', 'PT Samudra Logistik']], ['budi', ['Menunggu keputusan Anda', 'Persetujuan manajer', 'Periksa']]]) {
      const page = await enter(login);
      await settled(page);
      await page.waitForFunction((words) => words.every((w) => document.querySelector('.lab-content').textContent.includes(w)), wanted).catch(() => {});
      const text = await content(page);
      check(`it has something to say to ${login}`, wanted.every((w) => text.includes(w)) && !/Coba lagi|Belum ada/.test(text), text);
      await shot(page, `live-contoh-${login}`);
      await page.context().close();
    }
  });

  await part('the examples once more', async () => {
    await stop();
    const out = await start('--seed');
    const after = await how();
    check('--seed again doubles nothing, and says so', JSON.stringify(after) === JSON.stringify(before) && /8 sudah ada/.test(out) && /Pesanan: sudah ada isinya/.test(out) && !/ditolak/.test(out), [after, out]);
  });

  await part('five thousand processes', async () => {
    psql(`INSERT INTO "flow_run" OVERRIDING SYSTEM VALUE SELECT (jsonb_populate_record(NULL::"flow_run", to_jsonb(r) || jsonb_build_object('id', gen_random_uuid(), 'number', 1000 + n, 'event_id', NULL))).* FROM (SELECT * FROM "flow_run" WHERE "status" = 'completed' ORDER BY "number" LIMIT 1) r, generate_series(1, 5000) n; ANALYZE "flow_run";`);
    const page = await enter('agus', '/');
    const began = Date.now();
    await page.goto(`${base}/run?is.status=completed`);
    await page.locator('.lab-content').getByText(/1–25 dari 5\.0\d\d/).first().waitFor();
    const took = Date.now() - began;
    const asked = Date.now();
    await api('GET', `${FLOW}/run?status=completed&limit=25`);
    check(`the first page of 5000 is there in ${took} ms`, took < 3000 && Date.now() - asked < 1000, [took, Date.now() - asked]);
    await page.context().close();
  });
}
