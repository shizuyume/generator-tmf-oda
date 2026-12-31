#!/usr/bin/env node
/**
 * Does the mock API of a portal answer as the application does? Without a browser: the dev server of
 * golden/portal/penjualan on a free port of this computer, asked the way the app asks. What is compared: who may do
 * what (docs/solution-engine/kontrak/access.example.json), a component that does not answer, the steps of a record,
 * the numbers for charts (kontrak/bff-api.md, 4), and the processes and tasks of the orchestrator (kontrak/flow-api.md,
 * 4 and 5): which plugin answers which address, and in which shape.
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

  // ── the front door: what it works out, and the one thing it writes (kontrak/bff-api.md, 3) ──
  {
  const basket = { customer: { id: 'org-1', '@referredType': 'Organization' }, items: [{ product: { id: 'off-1' }, quantity: 2 }, { product: { id: 'off-3' }, quantity: 1 }] };
  const door = (more, given = basket, headers = {}) => ask('POST', `/bff/do/place-order${more}`, { cookie: rina.cookie, body: given, headers });
  const trying = await door('?try=1');
  check('what an order would cost, from the prices of the catalog', trying.status === 200 && same(trying.body, { computed: { total: { value: 4_050_000, unit: 'IDR' } } }), trying);
  check('nothing is written without a key', (await door('')).body.problem === 'key');
  const wrong = await door('?try=1', { customer: basket.customer, items: [{ product: { id: 'off-1' }, quantity: 0 }], more: 1 });
  check('what is wrong is said at its question', wrong.status === 400 && wrong.body.problem === 'input' && same(wrong.body.errors.map((e) => [e.path, e.code]), [['more', 'unknown'], ['items[0].quantity', 'min']]), wrong);
  const gone = await door('?try=1', { ...basket, items: [{ product: { id: 'off-none' }, quantity: 1 }] });
  check('and a record that is not there', gone.status === 422 && same(gone.body.errors.map((e) => [e.path, e.code]), [['items[0].product', 'reference']]), gone);
  const keyed = { 'Idempotency-Key': 'mock-check-door' };
  const placed = await door('', basket, keyed);
  check('it makes the order, with the sum it worked out itself', placed.status === 201 && placed.body.record?.resource === 'order.productOrder' && placed.body.computed.total.value === 4_050_000, placed);
  check('the same request with the same key is that order', same((await door('', basket, keyed)).body, placed.body));
  const kept = await ask('GET', `${orders}/${placed.body.record.id}`, { cookie: rina.cookie });
  check('and the order has its customer, its rows and its value', kept.body.relatedParty?.[0].partyOrPartyRole.id === 'org-1' && kept.body.productOrderItem?.length === 2 && kept.body.orderTotalPrice?.[0].price.taxIncludedAmount.value === 4_050_000, kept.body);
  // cancelled while its process is about to accept it: the step is refused, and the order stays cancelled
  await ask('POST', `${AT.order}/cancelProductOrder`, { cookie: rina.cookie, body: { productOrder: { id: placed.body.record.id }, cancellationReason: 'x' } });
  await new Promise((r) => { setTimeout(r, 4000); });
  const after = await ask('GET', `${orders}/${placed.body.record.id}`, { cookie: rina.cookie });
  check('a process that is overtaken does not bring a cancelled order back', after.body.state === 'cancelled', after.body.state);
  }

  // ── one matrix ──
  const matrix = await ask('GET', `${AT.people}/role/admin-penjualan/matrix`, dewi);
  const row = matrix.body.rows?.find((r) => r.feature === 'order-productOrder');
  check('the matrix has the pages of every component, by component', !!row && row.group === 'Pesanan' && matrix.body.rows.some((r) => r.feature === 'flow-run'), matrix.body.rows?.map((r) => [r.group, r.name]));
  check('and what making one is odd without', row?.needs?.some((n) => n.for === 'create' && same(n.any, ['party-individual', 'party-organization'])) && !matrix.body.rows.some((r) => r.feature === 'flow-run' && r.needs), row?.needs);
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

  // ── processes and tasks (kontrak/flow-api.md, 4 and 5) ──
  const FLOW = AT.flow;
  const sari = await signIn('sari');
  const word = async (path, who = agus) => { const r = await ask('GET', `${FLOW}${path}`, who); return { ...r, part: r.headers.get('x-mock-part') }; };
  const ours = ['run', 'task?mine=true', 'absence?mine=true', 'event', 'engine'];
  const answered = await Promise.all(ours.map((w) => word(`/${w}`)));
  check('run, task, absence, event and engine are answered by the processes of the mock', answered.every((r) => r.status === 200 && r.part === 'runs'), answered.map((r) => [r.status, r.part]));
  const others = await Promise.all(['flow', 'catalog'].map((w) => word(`/${w}`)));
  check('flow and catalog by the flow part, and by nothing else', others.every((r) => r.status === 200 && r.part === null && r.body), others.map((r) => [r.status, r.part]));
  const nobodys = await word('/nothing');
  check('another first word of the orchestrator: 404 from the last of them', nobodys.status === 404 && nobodys.part === null, nobodys);
  const runs = await word('/run?limit=100');
  const keys = (o) => Object.keys(o).join(',');
  check('a process in a list has what the contract lists', runs.body.length > 8 && runs.body.every((r) => keys(r) === 'id,number,flow,about,status,now,attention,startedAt,changedAt,endedAt'), runs.body[0]);
  const statuses = new Set(runs.body.map((r) => r.status));
  check('there are some of every status', ['held', 'waiting', 'running', 'attention', 'undoing', 'completed', 'undone', 'cancelled'].every((s) => statuses.has(s)), [...statuses]);
  check('the newest first, and counted', runs.body.every((r, i) => i === 0 || r.number < runs.body[i - 1].number) && Number(runs.headers.get('x-total-count')) === runs.body.length);
  const stuck = runs.body.find((r) => r.status === 'attention');
  check('why one waits for somebody', stuck.attention?.code === 'no-answer' && stuck.attention.params.component && stuck.now[0].state === 'stuck', stuck);
  const full = await word(`/run/${stuck.id}`);
  check('one process in full', keys(full.body) === 'id,number,flow,about,status,now,attention,startedAt,changedAt,endedAt,startedBy,ended,steps,parent,children,may,document' && full.headers.get('etag'), keys(full.body));
  check('what can be done about it', full.body.may.join() === 'retry,skip,cancel', full.body.may);
  check('what it was given, with personal values only named', full.body.steps[0].input?.some((x) => x.type === 'list') && JSON.stringify(full.body.steps).includes('"personal":true') === JSON.stringify(full.body.steps).includes('Pelanggan'), full.body.steps[0]);
  const budiRuns = await word('/run', budi);
  const budiRun = await word(`/run/${stuck.id}`, budi);
  check('whoever may read processes cannot handle them unless they may', budiRuns.status === 200 && budiRun.body.may.length === 0, budiRun.body.may);
  check('without the right to read processes: 403', (await word('/run', rina)).status === 403 && (await word(`/run/${stuck.id}`, rina)).status === 403);
  const short = await word(`/run?about=${encodeURIComponent(`${stuck.about.resource}/${stuck.about.id}`)}`, rina);
  check('whoever may read the record gets its processes in short', short.status === 200 && short.body.length >= 1 && keys(short.body[0]) === 'number,flow,status,now,startedAt,changedAt,endedAt,ended' && !JSON.stringify(short.body).includes('"step"'), short.body[0]);
  check('a record that is not there: 404', (await word(`/run?about=${encodeURIComponent('order.productOrder/nothing')}`, rina)).status === 404);
  check('the processes of a flow, counted for the flow part', (await word('/flow/pesanan-sampai-tagihan')).body.runs?.waiting >= 2, (await word('/flow/pesanan-sampai-tagihan')).body.runs);

  const mine = await word('/task?mine=true', budi);
  check('the tasks of somebody, the one due first at the top', mine.body.length >= 2 && mine.body.every((t, i) => i === 0 || (t.due ?? '~') >= (mine.body[i - 1].due ?? '~')) && Number(mine.headers.get('x-total-count')) === mine.body.length, mine.body.map((t) => t.due));
  check('a task in a list has what the contract lists', keys(mine.body[0]) === 'id,title,kind,state,flow,run,about,aboutChangedAt,submitted,show,outcomes,due,late,who,insteadOf,askedAt,decided,closed,may,why' && mine.body[0].outcomes.every((o) => !('then' in o)), keys(mine.body[0]));
  check('nobody else has them', (await word('/task?mine=true', rina)).body.length === 0 && (await word('/task', rina)).status === 403);
  const task = await word(`/task/${mine.body[0].id}`, budi);
  check('one task with what each answer leads to', task.body.outcomes.every((o) => Array.isArray(o.then) && o.then.length) && task.body.overdue?.then?.length && task.headers.get('etag'), task.body.outcomes);
  check('what it shows can be read without the record', task.body.show.some((s) => s.type === 'money' && s.value.unit === 'IDR') && task.body.show.some((s) => s.type === 'reference' && s.value.name));
  const decide = (who, body, headers = {}) => ask('POST', `${FLOW}/task/${task.body.id}/decide`, { ...who, body, headers });
  const why = await decide(budi, { outcome: 'rejected' });
  check('an answer that needs a reason: 400 note', why.status === 400 && why.body.problem === 'note', why.body);
  check('an answer of something that has changed since: 412 changed', (await decide(budi, { outcome: 'approved' }, { 'If-Match': '"999"' })).body.problem === 'changed');
  check('of somebody it is not for: 404', (await decide(rina, { outcome: 'approved' })).status === 404);
  const first = await decide(budi, { outcome: 'approved' }, { 'If-Match': task.headers.get('etag'), 'Idempotency-Key': 'once' });
  const again2 = await decide(budi, { outcome: 'approved' }, { 'If-Match': task.headers.get('etag'), 'Idempotency-Key': 'once' });
  check('an answer is taken once; sent again it gets the same answer', first.status === 200 && first.body.state === 'decided' && again2.status === 200 && JSON.stringify(again2.body) === JSON.stringify(first.body), [first.status, again2.status]);
  const late = await decide(sari, { outcome: 'approved' });
  check('whoever comes second is told who was first', late.status === 409 && late.body.problem === 'decided' && late.body.errors[0].params.by.id === 'usr-budi', late.body);
  const absence = (body, who = budi) => ask('POST', `${FLOW}/absence`, { ...who, body });
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  check('nobody stands in for themselves', (await absence({ substitute: 'usr-budi', until: tomorrow })).body.errors?.[0]?.code === 'own');
  check('for 60 days at most', (await absence({ substitute: 'usr-dewi', until: new Date(Date.now() + 61 * 86_400_000).toISOString() })).body.errors?.[0]?.code === 'too-long');
  const away = await absence({ substitute: 'usr-dewi', until: tomorrow, reason: 'Cuti' });
  check('a substitute until a day', away.status === 201 && away.body.substitute.name === 'Dewi Lestari', away.body);
  // handling (flow-api.md, 4, 8 and 9)
  const engine = await word('/engine');
  check('the engine says who does not answer and how many wait', keys(engine.body) === 'lagSeconds,due,sources,targets,events' && engine.body.targets.some((t) => t.component === 'bill' && t.state === 'down' && t.waiting >= 1), engine.body);
  const events = await word('/event?status=failed');
  check('events that failed, in the shape of the contract', events.body.length === 1 && keys(events.body[0]) === 'id,name,title,about,at,attempts,problem', events.body);
  check('only whoever handles processes sees them', (await word('/engine', budi)).status === 403 && (await word('/event', budi)).status === 403);
  const waiting = runs.body.find((r) => r.status === 'waiting');
  const running = await ask('POST', `${FLOW}/run`, { ...budi, body: { flow: waiting.flow.id, about: `${waiting.about.resource}/${waiting.about.id}` } });
  check('a process for a record that has one: 409 running, saying which', running.status === 409 && running.body.problem === 'running' && running.body.errors[0].params.number === waiting.number, running.body);
  check('starting needs the right to', (await ask('POST', `${FLOW}/run`, { ...rina, body: { flow: waiting.flow.id, about: `${waiting.about.resource}/${waiting.about.id}` } })).status === 403);
  const handle = (sub, body, headers = {}) => ask('POST', `${FLOW}/run/${stuck.id}/${sub}`, { ...agus, body, headers });
  check('skipping wants a reason: 400 reason', (await handle('skip', { step: stuck.attention.step })).body.problem === 'reason');
  check('a step nobody knows the end of is looked up first: 409 unsure', (await handle('retry', { step: stuck.attention.step })).body.problem === 'unsure');
  check('handling what changed since: 412 changed', (await handle('retry', { step: stuck.attention.step, sure: 'not-done' }, { 'If-Match': '"0"' })).status === 412);
  const retried = await handle('retry', { step: stuck.attention.step, sure: 'not-done' });
  check('retried, it answers with the process as it is', retried.status === 200 && retried.body.status !== 'attention' && keys(retried.body).startsWith('id,number,flow'), retried.body.status);
  check('without the right to handle: 403', (await ask('POST', `${FLOW}/run/${stuck.id}/cancel`, { ...budi, body: { reason: 'x' } })).status === 403);
  const people = await ask('GET', `${AT.people}/access/person?q=de`, budi);
  check('people by name, for choosing one', people.status === 200 && people.body.some((p) => p.id === 'usr-dewi' && p.detail === 'Admin aplikasi'), people.body);
} catch (err) {
  check('the check itself', false, err.stack);
} finally {
  portal.stop();
}
console.log(failures ? `${failures} failure(s)` : 'all portal mock checks passed');
process.exit(failures ? 1 : 0);
