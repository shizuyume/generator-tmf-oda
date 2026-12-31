// kit.mjs — what the parts of portal-live.mjs share: a browser of its own for everybody, what an outside system puts
// there with its API key, and the records and processes of Penjualan as its services have them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PARTY = '/tmf-api/partyManagement/v5';
export const CATALOG = '/tmf-api/productCatalogManagement/v5';
export const ORDER = '/tmf-api/productOrdering/v5';
export const STOCK = '/tmf-api/stock/v4';
export const BILL = '/tmf-api/customerBill/v5';
export const PEOPLE = '/api/people/v1';
export const FLOW = '/api/flow/v1';
const FLOW_ID = 'pesanan-sampai-tagihan';

export function tools({ base, values, check, browser, sleep, psql, split }) {
  const received = []; // what browsers got, to look for secrets in it
  let refused = []; // requests that were answered with an error nobody expected
  let faults = 0;
  const { visit, shot } = browser;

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
  /** What goes wrong in a part of the story is one failure; the next part goes on. */
  const part = async (name, run) => {
    try { await run(); } catch (e) { check(name, false, e.message.split('\n').slice(0, 6).join(' ')); }
  };
  /** A browser of its own, at the page where one signs in; `expected` = errors that belong to what is tried. */
  async function open(route = '/', { expected = [], ...options } = {}) {
    const page = await visit(base, options);
    page.context().on('response', async (res) => {
      const url = res.url().slice(base.length);
      if (!res.url().startsWith(base)) { refused.push(`another site: ${res.url()}`); return; }
      // before anybody has signed in the portal has to ask who they are
      if (res.status() >= 400 && !(res.status() === 401 && url === `${PEOPLE}/access`) && !expected.some((x) => url.includes(x))) refused.push(`${res.status()} ${res.request().method()} ${decodeURIComponent(url)}`);
      const body = await res.text().catch(() => '');
      received.push([url, `${body}\n${JSON.stringify(res.headers())}`]);
    });
    await page.goto(base + route);
    await page.getByLabel('Nama login').waitFor();
    return page;
  }
  async function signIn(page, login, password = values.SEED_PASSWORD) {
    await page.getByLabel('Nama login').fill(login);
    await page.getByLabel('Kata sandi', { exact: true }).fill(password);
    await button(page, 'Masuk').click();
  }
  const enter = async (login, route = '/', given = {}) => { const page = await open(route, given); await signIn(page, login); await page.locator('.lab-shell').waitFor(); return page; };

  return {
    base, values, check, sleep, psql, split, shot, api, until, named, customer, product, level, orderOf, place, orderAt, runsOf, runOf, taskOf, billsOf, flowWith,
    button, dialog, rows, heading, content, settled, go, at, toast, pick, choose, part, open, signIn, enter,
    /** After every part: nothing was refused that should not have been, and the console is clean. */
    after(name) {
      check(`${name}: no request was refused that the portal could have known about, and none went to another site`, refused.length === 0, [...new Set(refused)].slice(0, 12));
      refused = [];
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
