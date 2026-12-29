#!/usr/bin/env node
/**
 * Does the mock API of a portal answer as the application does? Without a browser: the dev server of
 * golden/portal/penjualan on a free port of this computer, asked the way the app asks. What is compared: who may do
 * what (docs/solution-engine/kontrak/access.example.json), a component that does not answer, the steps of a record,
 * and the numbers for charts (kontrak/bff-api.md, 4).
 *
 *   node fe-neudela/tools/portal-mock-check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { NEUDELA_LAB, REPO } from '../../shared/paths.mjs';
import { startPortal } from './portalE2eKit.mjs';

if (!fs.existsSync(path.join(NEUDELA_LAB, 'node_modules', 'vite'))) {
  console.log('SKIP  neudela-lab has no node_modules (npm ci in results/fe-neudela/neudela-lab)');
  process.exit(0);
}
let failures = 0;
const check = (label, ok, info = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || info === '' ? '' : ` — ${typeof info === 'string' ? info : JSON.stringify(info).slice(0, 700)}`}`);
};
const contract = JSON.parse(fs.readFileSync(path.join(REPO, 'docs', 'solution-engine', 'kontrak', 'access.example.json'), 'utf8'));

const portal = await startPortal('penjualan');
const AT = Object.fromEntries(Object.entries(portal.spec.app.components).map(([id, c]) => [id, c.api.basePath]));
/** One request; `cookie` = of whom. */
async function ask(method, address, { cookie, body, headers = {} } = {}) {
  const res = await fetch(`${portal.base}${address}`, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let said;
  try { said = text ? JSON.parse(text) : undefined; } catch { said = text; }
  return { status: res.status, body: said, headers: res.headers };
}
async function signIn(login) {
  const res = await fetch(`${portal.base}/__mock/enter`, { method: 'POST', body: JSON.stringify({ login }) });
  return { cookie: res.headers.get('set-cookie').split(';')[0], access: await res.json() };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  const orders = `${AT.order}/productOrder`;
  // ── who asks ──
  const nobody = await ask('GET', orders);
  const { status, body } = contract.refusals.session;
  check('nobody signed in: 401 session, as in the contract', nobody.status === status && nobody.body.problem === body.problem && Object.keys(body).every((k) => k in nobody.body), nobody);
  const budi = await signIn('budi');
  const rina = await signIn('rina');
  const agus = await signIn('agus');
  const dewi = await signIn('dewi');
  const nita = await signIn('nita');
  const example = contract.answers['GET /access'].body;
  check('signing in answers who it is and what they may do everywhere', Object.keys(example).every((k) => k in budi.access), Object.keys(example).filter((k) => !(k in budi.access)));
  check('a role by its name and by its id', same(budi.access.roles, ['Manajer penjualan']) && same(budi.access.roleIds, ['manajer-penjualan']), budi.access);
  check('every component is there, those without rights with an empty list', Object.keys(AT).every((id) => budi.access.components[id]) && same(budi.access.components.people.person, []), budi.access.components);
  check('the right to read lists as well', same(budi.access.components.order.productOrder.filter((a) => ['list', 'read'].includes(a)), ['list', 'read']), budi.access.components.order);
  check('a step is a right of its own', budi.access.components.order.cancelProductOrder.includes('create') && !agus.access.components.order.cancelProductOrder.includes('create'), agus.access.components.order);
  check('processes are read by whoever was given that', same(budi.access.components.flow.run, ['read', 'start']) && same(rina.access.components.flow.run, []), [budi.access.components.flow, rina.access.components.flow]);
  check('somebody without a role may do nothing', Object.values(nita.access.components).every((c) => Object.values(c).every((a) => a.length === 0)), nita.access.components);
  const again = await ask('GET', `${AT.people}/access`, budi);
  check('GET /access says the same', same(again.body.components, budi.access.components), again.body);
  const denied = await ask('POST', orders, { ...budi, body: {} });
  check('without the right: 403', denied.status === 403 && denied.body['@type'] === 'Error', denied);

  // ── one matrix ──
  const matrix = await ask('GET', `${AT.people}/role/admin-penjualan/matrix`, dewi);
  const row = matrix.body.rows?.find((r) => r.feature === 'order-productOrder');
  check('the matrix has the pages of every component, by component', !!row && row.group === 'Pesanan' && matrix.body.rows.some((r) => r.feature === 'flow-run'), matrix.body.rows?.map((r) => [r.group, r.name]));
  check('with a button for each step', row?.buttons.some((b) => b.label === 'Batalkan pesanan' && b.allowed), row);
  await ask('PUT', `${AT.people}/role/admin-penjualan/matrix`, { ...dewi, body: { rows: [{ feature: 'order-productOrder', rights: { read: false, create: false }, buttons: {} }] } });
  const taken = await ask('GET', orders, rina);
  check('what is taken away there counts at the next request', taken.status === 403, taken);
  await ask('PUT', `${AT.people}/role/admin-penjualan/matrix`, { ...dewi, body: { rows: [{ feature: 'order-productOrder', rights: { read: true, create: true }, buttons: {} }] } });
  check('and so does what is given back', (await ask('GET', orders, rina)).status === 200);

  // ── records ──
  const list = await ask('GET', `${orders}?limit=5&sort=-creationDate`, rina);
  check('records are as the API has them', list.status === 200 && list.body.length === 5 && !!list.body[0].relatedParty?.[0]?.partyOrPartyRole?.id && !!list.body[0].orderTotalPrice?.[0]?.price?.taxIncludedAmount?.value, list.body?.[0]);
  const held = await ask('GET', `${orders}?limit=1&filter=${encodeURIComponent("$[?(@.state=='held')]")}`, rina);
  const party = held.body[0].relatedParty[0].partyOrPartyRole.id;
  const theirs = await ask('GET', `${orders}?limit=50&filter=${encodeURIComponent(`relatedParty[?(@.role=='Customer' && @.partyOrPartyRole.id=='${party}')]`)}`, rina);
  check('found by what is in a row of a list', theirs.body.length > 1 && theirs.body.every((o) => o.relatedParty.some((p) => p.partyOrPartyRole.id === party)), theirs.body.length);

  // ── steps ──
  const { id } = held.body[0];
  const can = await ask('GET', `${orders}/${id}/actions`, rina);
  check('what can be done with a record on hold', can.body.includes('approve') && can.body.includes('cancel') && !can.body.includes('hold'), can);
  const twice = await ask('POST', `${orders}/${id}/hold`, { ...rina, body: { reason: 'x' } });
  check('a step that does not fit the status: 409 status', twice.status === 409 && twice.body.problem === 'status', twice);
  const cancel = await ask('POST', `${AT.order}/cancelProductOrder`, { ...rina, body: { productOrder: { id }, cancellationReason: 'Contoh' } });
  const after = await ask('GET', `${orders}/${id}`, rina);
  check('a step with a request of its own changes the record it is about', cancel.status === 201 && cancel.body.state === 'done' && after.body.state === 'cancelled', [cancel, after.body.state]);
  const gone = await ask('POST', `${AT.order}/cancelProductOrder`, { ...rina, body: { productOrder: { id: 'nothing' }, cancellationReason: 'x' } });
  check('about a record that is not there: 422', gone.status === 422, gone);
  const last = (await ask('GET', `${orders}?limit=1&sort=-id`, rina)).body[0].id;
  const made = await ask('POST', orders, { ...rina, body: { relatedParty: [{ role: 'Customer', partyOrPartyRole: { id: 'org-1', name: 'PT Maju Jaya', '@referredType': 'Organization' } }], productOrderItem: [{ id: '1', quantity: 1, productOffering: { id: 'off-1' } }] } });
  check('a new one gets the next number and its first status', made.status === 201 && made.body.id > last && made.body.state === 'acknowledged' && !!made.body.creationDate, [last, made.body]);

  // ── numbers ──
  const stats = async (query) => (await ask('GET', `${orders}/stats?${query}`, rina)).body;
  const whole = await stats('');
  const total = Number((await ask('GET', `${orders}?limit=1`, rina)).headers.get('x-total-count'));
  check('how many there are', whole.count === total, [whole, total]);
  const byState = await stats('by=state');
  const sum = (l) => l.reduce((n, g) => n + g.count, 0);
  check('per value, with the rest and those without one', sum(byState.groups) + byState.rest.count + byState.empty.count === byState.count, byState);
  const month = await stats('sum=total&date=creationDate&per=day&last=30');
  check('per day, those without any as well', month.periods.length === 30 && month.periods.reduce((n, p) => n + p.count, 0) === month.count && month.unit === 'IDR', { ...month, periods: month.periods.length });
  check('against the time before', month.before.sum > 0 && month.before.until < month.periods[0].from, month.before);
  const best = await stats('by=customer&sum=total&limit=3');
  check('by a relation: its name, and what kind it is', best.groups.length === 3 && best.groups[0].sum >= best.groups[1].sum && !!best.groups[0].name && ['Organization', 'Individual'].includes(best.groups[0].type), best.groups);
  const sold = await stats('by=productOrderItem.productOffering&sum=productOrderItem.quantity&limit=5');
  check('by what is in the rows of a list', sold.groups.length === 5 && sold.groups[0].name && sold.groups[0].sum >= sold.groups[4].sum, sold.groups);
  const some = await stats(`filter=${encodeURIComponent("$[?(@.state=='completed')]")}`);
  check('with the filters of the list', some.count > 0 && some.count < whole.count, some);

  // ── a component that does not answer ──
  await ask('POST', '/__mock/state', { body: { down: ['stock'] } });
  const down = await ask('GET', `${AT.stock}/productStock`, rina);
  const wanted = contract.refusals['component-down'];
  check('503 component-down says which one', down.status === wanted.status && Object.keys(wanted.body).every((k) => (k === 'message' ? /^stock does not answer$/.test(down.body.message) : down.body[k] === wanted.body[k])) && down.headers.get('retry-after') === '1', down);
  check('the others go on', (await ask('GET', orders, rina)).status === 200);
  await ask('POST', '/__mock/state', { body: { down: [] } });
  check('until it is back', (await ask('GET', `${AT.stock}/productStock`, rina)).status === 200);
  const unknown = await ask('GET', `${AT.order}/nothing`, rina);
  check('an address nobody knows: 404, not the app', unknown.status === 404 && typeof unknown.body === 'object', unknown);
} catch (err) {
  check('the check itself', false, err.stack);
} finally {
  portal.stop();
}
console.log(failures ? `${failures} failure(s)` : 'all portal mock checks passed');
process.exit(failures ? 1 : 0);
