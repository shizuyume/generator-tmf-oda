// kit.mjs — what the parts of portal-live.mjs --app pengadaan share besides ../pages.mjs: suppliers, goods and purchases as
// the services have them, put there by an outside system, and what people do about them without a browser.
import crypto from 'node:crypto';
import { sleep } from '../../portalLiveKit.mjs';
import { askingOf, endings, pagesOf } from '../pages.mjs';

export const SUPPLIER = '/tmf-api/partyManagement/v5';
export const BUY = '/api/procurement/v1';
export const CHECK = '/api/inspection/v1';
export const FLOW = '/api/flow/v1';

export function tools({ live, browser }) {
  const { base, values, check, part, psql, split } = live;
  const { shot } = browser;
  const { received, refused, open, signIn, enter } = live.people(browser);
  const { api, until } = askingOf({ base, values });

  let count = 0;
  const named = (name) => `${name} ${crypto.randomBytes(2).toString('hex')}${count += 1}`;
  const supplier = async (name = named('CV Uji')) => { const { id } = await api('POST', `${SUPPLIER}/organization`, { '@type': 'Organization', name, organizationType: 'Perabot kantor' }); return { id, name }; };
  const good = async ({ name = named('Barang uji'), price = 850_000 } = {}) => {
    const code = `U${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const { id } = await api('POST', `${BUY}/item`, { code, name, unit: 'buah', unitPrice: price }, { key: crypto.randomUUID() });
    return { id, code, name, price };
  };
  const stock = async (thing) => Number((await api('GET', `${BUY}/item/${thing.id}`)).stock);
  /** A purchase as an outside system asks for it. */
  const purchase = async (from, thing, quantity, purpose = named('Keperluan')) => {
    const made = await api('POST', `${BUY}/purchaseOrder`, {
      purpose, totalAmount: quantity * thing.price, supplier: { ...from, '@referredType': 'Organization' }, line: [{ sku: thing.code, itemName: thing.name, quantity, unitPrice: thing.price }],
    }, { key: crypto.randomUUID() });
    return { id: made.id, name: made.name, purpose };
  };
  const purchaseAt = (id) => api('GET', `${BUY}/purchaseOrder/${id}`);
  const inStatus = (id, status) => until(() => purchaseAt(id), (p) => p.status === status);
  const taskOf = async (id, title) => (await until(() => api('GET', `${FLOW}/task?status=open&limit=200`), (all) => all.some((t) => t.about?.id === id && t.title === title))).find((t) => t.about?.id === id && t.title === title);

  const cookies = new Map();
  /** What somebody does with a program of their own: signed in as them, without a page. */
  async function as(login, method, at, body, headers = {}) {
    if (!cookies.has(login)) {
      const res = await fetch(`${base}${CHECK}/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: values.SEED_PASSWORD }) });
      if (!res.ok) throw new Error(`${login} cannot sign in: ${res.status}`);
      cookies.set(login, res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '));
    }
    const res = await fetch(base + at, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies.get(login), 'Idempotency-Key': crypto.randomUUID(), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const answer = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${login}: ${method} ${at}: ${res.status} ${JSON.stringify(answer)}`);
    return answer;
  }
  /** Somebody answers the task of a purchase. */
  const decide = async (login, id, title, outcome, note) => { const task = await taskOf(id, title); await as(login, 'POST', `${FLOW}/task/${task.id}/decide`, { outcome, ...(note ? { note } : {}) }); };
  /** A purchase that has come in, with the two people who check it still to go. */
  const arrived = async (from, thing, quantity) => {
    const order = await purchase(from, thing, quantity);
    await decide('budi', order.id, 'Persetujuan kepala bagian', 'approved');
    await inStatus(order.id, 'sent');
    await as('joko', 'POST', `${BUY}/purchaseOrder/${order.id}/receive`);
    await decide('joko', order.id, 'Siapkan tempat di gudang', 'ready');
    await until(() => as('dewi', 'GET', `${CHECK}/inspection?limit=100`), (all) => all.some((x) => x.subject?.includes(thing.code)));
    return order;
  };

  return {
    base, values, check, sleep, psql, split, shot, api, until, named, supplier, good, stock, purchase, purchaseAt, inStatus, taskOf, as, decide, arrived,
    ...pagesOf(base), part, open, signIn, enter,
    ...endings({ live, browser, received, refused }),
  };
}
