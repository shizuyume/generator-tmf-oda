// kit.mjs — what the parts of portal-live.mjs share besides ../portalLiveKit.mjs: the records and processes of Penjualan as
// its services have them, put there by an outside system, and the pages of the portal as people use them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sleep } from '../portalLiveKit.mjs';

export const PARTY = '/tmf-api/partyManagement/v5';
export const CATALOG = '/tmf-api/productCatalogManagement/v5';
export const ORDER = '/tmf-api/productOrdering/v5';
export const STOCK = '/tmf-api/stock/v4';
export const BILL = '/tmf-api/customerBill/v5';
export const PEOPLE = '/api/people/v1';
export const FLOW = '/api/flow/v1';
const FLOW_ID = 'pesanan-sampai-tagihan';

export function tools({ live, browser }) {
  const { base, values, check, part, psql, split } = live;
  const { shot } = browser;
  const { received, refused, open, signIn, enter } = live.people(browser);
  let faults = 0;

  // ── asked without a browser ──

  /** What an outside system does with its key. It throws when it is refused, unless `status` says that is what is wanted. */
  async function api(method, at, body, { key, status, headers = {} } = {}) {
    const res = await fetch(base + at, { method, headers: { 'Content-Type': 'application/json', 'X-API-Key': values.API_KEY, ...(key ? { 'Idempotency-Key': key } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const answer = await res.json().catch(() => null);
    if (status ? res.status !== status : !res.ok) throw new Error(`${method} ${at}: ${res.status} ${JSON.stringify(answer)}`);
    return answer;
  }
  /** Asks until it is so; gives what it was, or the last thing there was. */
  async function until(ask, ok, ms = 45_000) {
    let last;
    for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
      last = await ask();
      if (ok(last)) return last;
    }
    return last;
  }
  let count = 0;
  const named = (name) => `${name} ${crypto.randomBytes(2).toString('hex')}${count += 1}`;
  const customer = async (name = named('PT Uji')) => { const { id } = await api('POST', `${PARTY}/organization`, { '@type': 'Organization', name, organizationType: 'Kontraktor' }); return { id, name }; };
  /** Something that is sold, with its price, and so much of it in stock; `stock` null = none. */
  async function product({ name = named('Barang uji'), price = 850_000, stock = 100, least } = {}) {
    const dated = { lifecycleStatus: 'Active', lastUpdate: new Date().toISOString() };
    const cost = await api('POST', `${CATALOG}/productOfferingPrice`, { '@type': 'ProductOfferingPrice', name: `Harga ${name}`, priceType: 'oneTime', price: { unit: 'IDR', value: price }, ...dated });
    const { id } = await api('POST', `${CATALOG}/productOffering`, { '@type': 'ProductOffering', name, isSellable: true, productOfferingPrice: [{ '@type': 'ProductOfferingPriceRef', id: cost.id, name: cost.name }], ...dated });
    const shelf = stock === null ? null : await api('POST', `${STOCK}/productStock`, { name: `Gudang ${name}`, productStockStatusType: 'available', productStockLevel: { amount: stock, units: 'pcs' }, ...(least ? { minStockLevel: { amount: least, units: 'pcs' } } : {}), stockedProduct: { productOffering: { id, name } } });
    return { id, name, price, shelf: shelf?.id };
  }
  const level = async (thing) => (await api('GET', `${STOCK}/productStock/${thing.shelf}`)).productStockLevel.amount;
  /** An order as the API takes it; `total` null = nobody said what it comes to. */
  const orderOf = (who, thing, quantity, total = quantity * thing.price) => ({
    '@type': 'ProductOrder',
    relatedParty: [{ '@type': 'RelatedPartyRefOrPartyRoleRef', role: 'Customer', partyOrPartyRole: { '@type': 'PartyRef', '@referredType': 'Organization', ...who } }],
    productOrderItem: [{ '@type': 'ProductOrderItem', id: '1', action: 'add', quantity, productOffering: { '@type': 'ProductOfferingRef', id: thing.id, name: thing.name } }],
    ...(total === null ? {} : { orderTotalPrice: [{ '@type': 'OrderPrice', priceType: 'nonRecurring', price: { '@type': 'Price', taxIncludedAmount: { unit: 'IDR', value: total } } }] }),
  });
  const place = async (who, thing, quantity, total) => (await api('POST', `${ORDER}/productOrder`, orderOf(who, thing, quantity, total), { key: crypto.randomUUID() })).id;
  const orderAt = (id) => api('GET', `${ORDER}/productOrder/${id}`);
  const runsOf = (order) => api('GET', `${FLOW}/run?about=${encodeURIComponent(`order.productOrder/${order}`)}`);
  /** The process of an order in full, once it is in one of these statuses. */
  async function runOf(order, ...statuses) {
    const [line] = await until(() => runsOf(order), ([r]) => r && (!statuses.length || statuses.includes(r.status)));
    return line && api('GET', `${FLOW}/run/${line.id}`);
  }
  const taskOf = async (order, status = 'open', ms) => (await until(() => api('GET', `${FLOW}/task?status=${status}&limit=200`), (all) => all.some((t) => t.about?.id === order), ms)).find((t) => t.about?.id === order);
  const billsOf = async (who) => (await api('GET', `${BILL}/customerBill?limit=100&relatedParty.partyOrPartyRole.id=${who.id}`));

  /** A version of the flow of orders that is a little different, for the processes that begin from now on; the function it gives puts the old one back. */
  async function flowWith(change, note = 'Uji') {
    const now = await api('GET', `${FLOW}/flow/${FLOW_ID}`);
    const { document } = await api('GET', `${FLOW}/flow/${FLOW_ID}/version/${now.version.number}`);
    const saved = await fetch(`${base}${FLOW}/flow/${FLOW_ID}/draft`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-API-Key': values.API_KEY }, body: JSON.stringify({ document: change(structuredClone(document)) }) });
    const said = await saved.json();
    if (!saved.ok || said.problems.some((p) => p.level === 'error')) throw new Error(`the draft: ${saved.status} ${JSON.stringify(said)}`);
    await api('POST', `${FLOW}/flow/${FLOW_ID}/publish`, { note }, { headers: { 'If-Match': saved.headers.get('etag') }, key: crypto.randomUUID() });
    return () => api('POST', `${FLOW}/flow/${FLOW_ID}/publish`, { version: now.version.number, note: 'Kembali' }, { key: crypto.randomUUID() });
  }

  // ── in a browser ──

  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const dialog = (page) => page.getByRole('dialog');
  const rows = (page) => page.locator('.lt-table[aria-busy="false"] tbody tr');
  const heading = (page, name) => page.getByRole('heading', { level: 1, name });
  const content = (page) => page.locator('.lab-content').innerText();
  const settled = (page) => page.waitForFunction(() => !document.querySelector('.lab-content [aria-busy="true"]'));
  const go = async (page, route) => { await page.goto(base + route); await page.locator('.lab-shell').waitFor(); };
  const at = (page) => page.url().slice(base.length);
  const toast = (page) => page.locator('.lab-toast').first().innerText();
  /** Chooses from the picker of a group by a text: the option there is, as people read it. */
  const pick = async (page, group, text) => {
    const box = page.getByRole('group', { name: group }).getByRole('combobox').first();
    await box.click();
    await box.fill(text);
    const option = page.getByRole('option').filter({ hasText: text }).first();
    await option.waitFor();
    const said = await option.innerText();
    await option.click();
    return said;
  };
  /** One of the few there are to choose from, by its name. */
  const choose = async (page, group, name) => { await page.getByRole('group', { name: group }).locator('button, [tabindex]').first().click(); await page.getByRole('option', { name, exact: true }).click(); };
  return {
    base, values, check, sleep, psql, split, shot, api, until, named, customer, product, level, orderOf, place, orderAt, runsOf, runOf, taskOf, billsOf, flowWith,
    button, dialog, rows, heading, content, settled, go, at, toast, pick, choose, part, open, signIn, enter,
    /** After every part: nothing was refused that should not have been, and the console is clean. */
    after(name) {
      check(`${name}: no request was refused that the portal could have known about, and none went to another site`, refused.length === 0, [...new Set(refused)].slice(0, 12));
      refused.length = 0;
      const news = [...new Set(browser.faults.slice(faults))];
      faults = browser.faults.length;
      check(`${name}: no error in the browser`, news.length === 0, news.join(' | '));
    },
    /** At the end: what browsers got, and what the portal was built into. */
    received(dist, hidden, out) {
      if (!fs.existsSync(dist)) return; // it never got so far
      const leaks = received.filter(([, text]) => hidden.some((s) => text.includes(s)) || /\beyJ[\w-]{8,}\.eyJ/.test(text) || /postgres(ql)?:\/\//.test(text)).map(([at_]) => at_);
      const files = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
      const built = files.filter((f) => { const text = fs.readFileSync(f, 'latin1'); return hidden.some((s) => text.includes(s)) || text.includes(out) || text.includes(out.split(path.sep).join('/')); });
      check(`no secret, no token and no address of the database in ${received.length} answers and ${files.length} files`, received.length > 20 && !leaks.length && !built.length, [...new Set(leaks), ...built]);
    },
  };
}
