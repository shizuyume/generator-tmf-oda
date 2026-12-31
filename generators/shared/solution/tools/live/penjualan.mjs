/**
 * The story of the application Penjualan for solution-live.mjs: a customer orders, and the flow takes the order to its
 * bill. It is told from outside, by a system with an API key, and where somebody has to decide by a person who has
 * signed in.
 */

/** What runs in processes of its own in the other shape: an owner of what orders name, and what the flow asks. */
export const split = ['party', 'stock'];

/**
 * What the outside system may do (RBAC_FILE). It reads bills, and has nothing to do with the people. Of a process it sees
 * what everybody does who may read the order.
 */
export const rights = ['party:*:*', 'catalog:*:*', 'order:*:*', 'stock:*:*', 'bill:*:list', 'bill:*:read', 'bill:customerBill:issue'];

const PARTY = '/tmf-api/partyManagement/v5';
const CATALOG = '/tmf-api/productCatalogManagement/v5';
const ORDER = '/tmf-api/productOrdering/v5';
const STOCK = '/tmf-api/stock/v4';
const BILL = '/tmf-api/customerBill/v5';
const PEOPLE = '/api/people/v1';
const FLOW = '/api/flow/v1';

const rupiah = (value) => ({ unit: 'IDR', value });
const customerOf = (c) => [{ '@type': 'RelatedPartyRefOrPartyRoleRef', role: 'Customer', partyOrPartyRole: { '@type': 'PartyRef', '@referredType': 'Organization', ...c } }];
const orderOf = (customer, offering, quantity, total) => ({
  '@type': 'ProductOrder',
  relatedParty: customerOf(customer),
  productOrderItem: [{ '@type': 'ProductOrderItem', id: '1', action: 'add', quantity, productOffering: { '@type': 'ProductOfferingRef', ...offering } }],
  orderTotalPrice: [{ '@type': 'OrderPrice', priceType: 'nonRecurring', price: { '@type': 'Price', taxIncludedAmount: rupiah(total) } }],
});
/** What a request is sent with, so that sending it again is no second one. */
const keyOf = (name) => `live-${name.replaceAll(' ', '-')}`;
const refused = (...at) => (body) => body['@type'] === 'Error' && JSON.stringify(body.errors?.map((e) => [e.path, e.code])) === JSON.stringify(at.map((path) => [path, 'reference']));

export async function story(t) {
  const collection = (at, id) => `${at}/${id}`;
  const order = (id) => collection(`${ORDER}/productOrder`, id);
  const runOf = (id) => `${FLOW}/run?about=${encodeURIComponent(`order.productOrder/${id}`)}`;

  /** Waits until the process of an order is somewhere, and gives it. */
  const process = (name, id, ...wanted) => t.until(`the process of ${name} is ${wanted.join(' or ')}`, async () => {
    const res = await t.ask('GET', runOf(id));
    const run = Array.isArray(res.body) ? res.body[0] : null;
    return { ok: run && wanted.includes(run.status), value: run, status: res.status, body: res.body };
  });
  const level = (id) => t.ask('GET', `${STOCK}/productStock/${id}`).then((r) => r.body.productStockLevel?.amount);
  const placed = async (name, given, more = {}) => {
    const made = await t.step(`${name} is placed`, 201, 'POST', `${ORDER}/productOrder`, { body: given, key: keyOf(name), ...more });
    return t.called(made.id, name);
  };

  // ── the application starts, with the people who can sign in; what it sells and to whom is told here ──
  await t.start('--seed', 'people');
  await t.settled();
  await t.signIn('budi', `${PEOPLE}/session`);
  await t.step('the outside system has nothing to do with people', 403, 'GET', `${PEOPLE}/person`);

  // ── a customer, something to sell with its price, and some of it in stock ──
  const customer = { id: '', name: 'PT Maju Jaya' };
  customer.id = t.called((await t.step('the customer', 201, 'POST', `${PARTY}/organization`, { body: { '@type': 'Organization', name: customer.name, organizationType: 'Kontraktor' } })).id, 'customer');
  const dated = { lifecycleStatus: 'Active', lastUpdate: '2026-01-05T02:00:00Z' };
  const price = await t.step('the price', 201, 'POST', `${CATALOG}/productOfferingPrice`, { body: { '@type': 'ProductOfferingPrice', name: 'Harga modem', priceType: 'oneTime', price: rupiah(850000), ...dated } });
  t.called(price.id, 'price');
  const modem = { id: '', name: 'Modem Fiber X1' };
  modem.id = t.called((await t.step('the offering', 201, 'POST', `${CATALOG}/productOffering`, {
    body: { '@type': 'ProductOffering', name: modem.name, isSellable: true, productOfferingPrice: [{ '@type': 'ProductOfferingPriceRef', id: price.id, name: price.name }], ...dated },
  })).id, 'modem');
  await t.step('a second offering of that name', 409, 'POST', `${CATALOG}/productOffering`, { body: { '@type': 'ProductOffering', name: modem.name, ...dated } });
  const shelf = t.called((await t.step('the stock', 201, 'POST', `${STOCK}/productStock`, {
    body: { name: 'Gudang pusat', productStockStatusType: 'available', productStockLevel: { amount: 10, units: 'pcs' }, stockedProduct: { productOffering: modem } },
  })).id, 'shelf');

  // ── what is not there is not stored ──
  const nobody = { id: 'org-none', name: 'Tidak ada' };
  await t.step('an order for a customer who is not there', 422, 'POST', `${ORDER}/productOrder`, { body: orderOf(nobody, modem, 1, 850000), is: refused('relatedParty[0].partyOrPartyRole') });
  await t.step('an order for what is not sold', 422, 'POST', `${ORDER}/productOrder`, { body: orderOf(customer, { id: 'off-none' }, 1, 850000), is: refused('productOrderItem[0].productOffering') });
  await t.step('stock of what is not sold', 422, 'POST', `${STOCK}/productStock`, {
    body: { name: 'Gudang lain', productStockLevel: { amount: 1, units: 'pcs' }, stockedProduct: { productOffering: { id: 'off-none' } } }, is: refused('stockedProduct.productOffering'),
  });
  await t.step('the order that was refused is nowhere', 200, 'GET', `${ORDER}/productOrder?relatedParty.partyOrPartyRole.id=${nobody.id}`, { is: (body) => body.length === 0 });

  // ── a small order goes to its bill by itself ──
  const small = await placed('small order', orderOf(customer, modem, 2, 1700000));
  let run = await process('the small order', small, 'completed', 'attention', 'undone');
  t.check('the small order: its process ends well', run.status === 'completed' && run.ended?.as !== 'stopped', run);
  await t.step('the small order is accepted', 200, 'GET', order(small), { is: (body) => body.state === 'inProgress.accepted' });
  t.check('the small order: its stock is on hold', await level(shelf) === 8, await level(shelf));
  await t.step('the small order has its bill', 200, 'GET', `${BILL}/customerBill`, { is: (body) => body.some((b) => b.taxIncludedAmount?.value === 1700000 && b.relatedParty?.[0]?.partyOrPartyRole?.id === customer.id) });

  // ── a large one waits for a manager: one says yes, one says no ──
  const decide = async (name, id, outcome, note) => {
    await process(name, id, 'waiting', 'attention');
    const mine = await t.until(`${name} is a task of budi`, async () => {
      const res = await t.ask('GET', `${FLOW}/task?mine=true&status=open`, { who: 'budi' });
      const task = Array.isArray(res.body) ? res.body.find((x) => x.about?.id === id) : null;
      return { ok: task, value: task, status: res.status, body: res.body };
    });
    t.called(mine.id, `task of ${name}`);
    await t.step(`what budi sees of ${name}`, 200, 'GET', `${FLOW}/task/${mine.id}`, { who: 'budi' });
    await t.step(`budi decides about ${name}: ${outcome}`, 200, 'POST', `${FLOW}/task/${mine.id}/decide`, { who: 'budi', body: { outcome, ...(note ? { note } : {}) }, key: keyOf(outcome) });
    return process(name, id, 'completed', 'attention', 'undone');
  };
  const large = await placed('large order', orderOf(customer, modem, 3, 12000000));
  run = await decide('the large order', large, 'approved');
  t.check('the large order: approved, and its process ends well', run.status === 'completed' && run.ended?.as !== 'stopped', run);
  t.check('the large order: its stock is on hold', await level(shelf) === 5, await level(shelf));
  const unwanted = await placed('unwanted order', orderOf(customer, modem, 4, 15000000));
  run = await decide('the unwanted order', unwanted, 'rejected', 'Melebihi anggaran');
  t.check('the unwanted order: its process ends, and says that it did not go through', run.ended?.as === 'stopped', run);
  await t.step('the unwanted order is cancelled', 200, 'GET', order(unwanted), { is: (body) => body.state === 'cancelled' });
  t.check('the unwanted order: its stock is back', await level(shelf) === 5, await level(shelf));

  // ── more than there is ──
  const greedy = await placed('greedy order', orderOf(customer, modem, 100, 5000000));
  run = await process('the greedy order', greedy, 'completed', 'attention', 'undone');
  t.check('the greedy order: its process ends, and says that it is on hold', run.status === 'completed' && run.ended?.as === 'stopped', run);
  await t.step('the greedy order is on hold, and says why', 200, 'GET', order(greedy), { is: (body) => body.state === 'held' && body.note?.some((n) => n.text === 'Stok tidak cukup') });
  t.check('the greedy order: nothing was taken from the stock', await level(shelf) === 5, await level(shelf));

  // ── the front door: an order at the price of the catalog, and what belongs together in one answer ──
  const basket = { customer: { id: customer.id }, items: [{ product: { id: modem.id }, quantity: 1 }] };
  await t.step('what an order would cost', 200, 'POST', '/bff/do/place-order?try=1', { body: basket, is: (body) => body.computed?.total?.value === 850000 });
  const door = await t.step('an order at the front door', 201, 'POST', '/bff/do/place-order', { body: basket, key: keyOf('door') });
  const counter = t.called(door.record.id, 'door order');
  run = await process('the order at the front door', counter, 'completed', 'attention', 'undone');
  t.check('the order at the front door: its process ends well', run.status === 'completed' && run.ended?.as !== 'stopped', run);
  await t.step('an order with its customer and the bills of that customer', 200, 'GET', `/bff/view/order-summary?order=${counter}`, {
    is: (body) => body.order?.id === counter && body.customer?.name === customer.name && body.bills?.some((b) => b.taxIncludedAmount?.value === 850000) && !body.missing?.length,
  });
  await t.step('budi may not write customers', 403, 'POST', `${PARTY}/organization`, { who: 'budi', body: { '@type': 'Organization', name: 'Bukan saya' } });

  // ── people: each may do what their roles say, in every component ──
  const who = await t.step('what budi may do', 200, 'GET', `${PEOPLE}/access`, {
    who: 'budi',
    is: ({ roleIds, components: c }) => JSON.stringify([roleIds, c.order.productOrder, c.order.cancelProductOrder, c.stock.productStock, c.bill.customerBill, c.flow.flow, c.flow.run])
      === JSON.stringify([['manajer-penjualan'], ['list', 'read'], ['list', 'read', 'create'], ['list', 'read'], [], [], ['read']]),
  });
  t.check('and no component is left out', Object.keys(who.components).length === 7, Object.keys(who.components));
  await t.step('budi reads an order', 200, 'GET', order(counter), { who: 'budi', is: (body) => body.id === counter });
  await t.step('budi looks for its customer', 200, 'GET', `${PARTY}/organization/${customer.id}`, { who: 'budi' });
  await t.step('and for what is in stock', 200, 'GET', `${STOCK}/productStock/${shelf}`, { who: 'budi' });
  await t.step('budi may not see bills', 403, 'GET', `${BILL}/customerBill`, { who: 'budi' });
  await t.step('nor hold an order', 403, 'POST', `${order(counter)}/hold`, { who: 'budi', body: { reason: 'x' }, key: keyOf('budi holds') });
  const last = await placed('order that budi cancels', orderOf(customer, modem, 1, 850000));
  await process('the order that budi cancels', last, 'completed', 'attention', 'undone');
  const cancelled = await t.step('budi cancels it', 201, 'POST', `${ORDER}/cancelProductOrder`, {
    who: 'budi', body: { '@type': 'CancelProductOrder', productOrder: { '@type': 'ProductOrderRef', id: last }, cancellationReason: 'Pelanggan batal' }, key: keyOf('budi cancels'),
  });
  t.called(cancelled.id, 'cancellation of budi');
  await t.step('and it is cancelled', 200, 'GET', order(last), { who: 'budi', is: (body) => body.state === 'cancelled' });

  // nita has no role: she can sign in, and there is nothing for her
  await t.signIn('nita', `${PEOPLE}/session`);
  for (const [name, at] of [['orders', `${ORDER}/productOrder`], ['stock', `${STOCK}/productStock`], ['customers', `${PARTY}/organization`], ['people', `${PEOPLE}/person`]]) {
    await t.step(`nita may not see ${name}`, 403, 'GET', at, { who: 'nita' });
  }
  await t.step('nor cancel an order', 403, 'POST', `${ORDER}/cancelProductOrder`, { who: 'nita', body: { '@type': 'CancelProductOrder', productOrder: { '@type': 'ProductOrderRef', id: small } } });

  // what dewi gives and takes away counts at once; where the front door is a process of its own, when it has forgotten
  await t.signIn('dewi', `${PEOPLE}/session`);
  const bills = (on) => t.step(`dewi ${on ? 'lets managers see bills' : 'takes that away'}`, 200, 'PUT', `${PEOPLE}/role/manajer-penjualan/matrix`, {
    // examples made at the same moment have no order, so the answer is looked at and not compared; the tables are
    who: 'dewi', alone: true, body: { rows: [{ feature: 'bill-customerBill', rights: { read: on } }] },
    is: ({ rows }) => rows.find((r) => r.feature === 'bill-customerBill').rights.read === on && rows.some((r) => r.group === 'Alur'),
  });
  const sees = (status) => t.until(`budi gets ${status} for bills`, async () => {
    const res = await t.ask('GET', `${BILL}/customerBill`, { who: 'budi' });
    return { ok: res.status === status, value: true, status: res.status };
  }, t.apart ? 7000 : 100);
  await bills(true);
  await sees(200);
  await bills(false);
  await sees(403);
  await t.settled();

  // ── the owner of the customers is away: nothing new names one, and what is there goes on ──
  const late = orderOf(customer, modem, 1, 850000);
  if (t.apart) {
    await t.down('party');
    await t.step('while party is away: a new order', 503, 'POST', `${ORDER}/productOrder`, {
      alone: true, body: late, key: keyOf('late order'), is: (body, headers) => body.problem === 'component-down' && body.component === 'party' && headers['retry-after'] !== undefined,
    });
  }
  await t.step('an old order is still there', 200, 'GET', order(small));
  await t.step('and can be changed', 200, 'PATCH', order(small), { body: { description: 'Kirim ke gudang belakang' }, is: (body) => body.description === 'Kirim ke gudang belakang' });
  await t.settled();
  await t.stop();
  await t.start();
  const waited = await placed('late order', late); // the same request with the same key, once party is back
  run = await process('the late order', waited, 'completed', 'attention', 'undone');
  t.check('the late order: its process ends well', run.status === 'completed' && run.ended?.as !== 'stopped', run);

  // ── the customer is deleted: old orders keep the name, new ones are refused, and what was answered stays so ──
  const reserve = {
    reserveProductStockItem: [{ id: '1', requestedProduct: { productOffering: modem }, quantityRequested: { amount: 1, units: 'pcs' } }],
    relatedEntity: [{ id: small, role: 'reservedFor', '@referredType': 'ProductOrder' }],
  };
  const held = await t.step('stock reserved by hand', 201, 'POST', `${STOCK}/reserveProductStock`, { body: reserve, key: keyOf('reserve') });
  t.called(held.id, 'reservation');
  const billOf = { '@type': 'CustomerBill', relatedParty: customerOf(customer), taxIncludedAmount: rupiah(50000), subject: 'Ongkos pasang' };
  const issued = await t.step('a bill issued by hand', 201, 'POST', `${BILL}/customerBill/issue`, { body: billOf, key: keyOf('issue') });
  t.called(issued.id, 'bill by hand');
  await t.step('the customer is deleted', 204, 'DELETE', `${PARTY}/organization/${customer.id}`);
  await t.step('the offering is deleted', 204, 'DELETE', `${CATALOG}/productOffering/${modem.id}`);
  await t.step('an old order still names its customer', 200, 'GET', order(small), { is: (body) => body.relatedParty?.[0]?.partyOrPartyRole?.name === customer.name });
  await t.step('a new order for that customer', 422, 'POST', `${ORDER}/productOrder`, { body: orderOf(customer, modem, 1, 850000), key: keyOf('too-late') });
  await t.step('a new bill for that customer', 422, 'POST', `${BILL}/customerBill/issue`, { body: billOf, key: keyOf('too-late bill'), is: refused('relatedParty[0].partyOrPartyRole') });
  await t.settled();
  const before = t.tables();
  const again = await t.ask('POST', `${ORDER}/productOrder`, { body: orderOf(customer, modem, 2, 1700000), key: keyOf('small order') });
  t.answers.push({ step: 'the small order sent again', status: again.status, body: again.body });
  t.check('an order sent again after its customer was deleted is answered as the first time', again.status < 300 && again.body.id === small, { status: again.status, body: again.body });
  const twice = await t.ask('POST', `${STOCK}/reserveProductStock`, { body: reserve, key: keyOf('reserve') });
  t.answers.push({ step: 'the reservation sent again', status: twice.status, body: twice.body });
  t.check('a reservation sent again after its offering was deleted is answered as the first time', twice.status < 300 && twice.body.id === held.id, { status: twice.status, body: twice.body });
  const bill = await t.ask('POST', `${BILL}/customerBill/issue`, { body: billOf, key: keyOf('issue') });
  t.answers.push({ step: 'the bill issued again', status: bill.status, body: bill.body });
  t.check('a bill sent again after its customer was deleted is answered as the first time', bill.status < 300 && bill.body.id === issued.id, { status: bill.status, body: bill.body });
  t.unchanged('and none of them changed anything', before);

  // ── generated again, with what is in the database ──
  await t.stop();
  const kept = t.tables();
  const made = t.generate();
  t.need('generating again writes nothing', made.code === 0 && /backend\/\s+ditulis 0,.*dihapus 0/.test(made.out) && /deploy\/\s+ditulis 0,.*dihapus 0/.test(made.out), made.out);
  const said = await t.start();
  t.check('the program is not compiled again', !/mengompilasi/.test(said), said);
  await t.step('the greedy order is as it was', 200, 'GET', order(greedy), { is: (body) => body.state === 'held' });
  t.unchanged('and nothing in the database has changed', kept);
}
