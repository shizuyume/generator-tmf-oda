#!/usr/bin/env node
/**
 * E2E of the API contract on a generated TMF620 app (specs/fe-neudela/tmf620.*): what the app
 * sends, and what it makes of the answers.
 *
 *   node fe-neudela/tools/neudela-contract-e2e.mjs <base url> [--shots <dir>]
 *
 * Works against `npm run dev:mock` and against the generated Go service behind `npm run dev`
 * (tools/neudela-go-live.mjs): it makes its own records through the app's /tmf-api, with the key in
 * BE_API_KEY when there is one, and removes them at the end. Refusals that a correct app cannot
 * provoke (a 409 on create, a broken connection) are answered in the service's place.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const [BASE] = process.argv.slice(2);
if (!BASE) {
  console.error('usage: neudela-contract-e2e.mjs <base url> [--shots <dir>]');
  process.exit(2);
}
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const API = `${BASE}/tmf-api/productCatalogManagement/v5`;
const KEY = process.env.BE_API_KEY ?? '';
const TAG = `E2E ${process.pid}`;

const results = [];
const check = (label, ok, info = '') => {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : ` — ${String(info).slice(0, 400)}`}`);
};
const section = async (name, run) => {
  try {
    await run();
  } catch (e) {
    check(name, false, e.message.split('\n').slice(0, 4).join(' '));
  }
};

// ── records of our own ──

const made = [];
async function api(method, route, body) {
  const res = await fetch(`${API}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(KEY ? { 'X-API-Key': KEY } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
async function make(route, body) {
  const record = await api('POST', route, { lastUpdate: new Date().toISOString(), lifecycleStatus: 'Active', ...body });
  made.push(`${route}/${record.id}`);
  return record;
}

const spec = await make('/productSpecification', { '@type': 'ProductSpecification', name: `${TAG} Fiber` });
const shortLived = await make('/productSpecification', { '@type': 'ProductSpecification', name: `${TAG} Short-lived` });
const categories = [];
for (const n of ['North', 'South']) categories.push(await make('/category', { '@type': 'Category', name: `${TAG} ${n}` }));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(8000);
const faults = [];
page.on('pageerror', (e) => faults.push(e.message));
const calls = [];
page.on('request', (r) => { if (/\/tmf-api\/|\/mock-lookup-api\//.test(r.url())) calls.push(r); });
const sent = (method) => calls.filter((r) => r.method() === method);
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

const form = page.locator('.fl-form');
const tab = (name) => form.getByRole('tab', { name: new RegExp(`^${name}`) });
const openTab = async (name) => tab(name).click();
const pick = async (group, name) => {
  const box = form.getByRole('group', { name: group }).getByRole('combobox');
  await box.click();
  await box.fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).first().click();
};
const create = page.getByRole('button', { name: 'Create product offering' });
const save = page.getByRole('button', { name: 'Save changes' });
const toast = page.locator('.lab-toast');
const list = async () => {
  await page.goto(`${BASE}/product-offering`);
  await page.locator('.lt-table tbody tr').first().waitFor();
};
const newForm = async (name) => {
  await list();
  await page.getByRole('button', { name: 'New Product Offering' }).click();
  await form.waitFor();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await form.getByRole('group', { name: 'Status (required)' }).locator('button, [tabindex]').first().click();
  await page.getByRole('option', { name: 'Active', exact: true }).click();
};
const openRecord = async (name) => {
  await page.goto(`${BASE}/product-offering`);
  await page.getByRole('textbox', { name: 'Search records in table' }).fill(name);
  await page.getByRole('cell', { name, exact: true }).click();
  await page.getByRole('heading', { level: 1, name }).waitFor();
};
const edit = async () => {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await form.waitFor();
};
/** Runs `act` and returns the body of the request it leads to. */
const requestOf = async (method, act) => {
  const [r] = await Promise.all([page.waitForRequest((x) => x.method() === method && x.url().includes('/tmf-api/')), act()]);
  return r.postDataJSON();
};
/** Answers the next request with this method in the service's place. */
const answerOnce = async (method, answer) => {
  let done = false;
  await page.route(`${API}/productOffering**`, async (route) => {
    if (done || route.request().method() !== method) return route.fallback();
    done = true;
    return answer(route);
  });
};
const refuse = (status, message, headers = {}) => (route) => route.fulfill({
  status,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ code: String(status), reason: 'x', message, status: String(status), '@type': 'Error' }),
});
const clear = () => page.unrouteAll({ behavior: 'ignoreErrors' });

const NAME = `${TAG} Offering`;
let id;

try {
  await section('create', async () => {
    await newForm(NAME);
    await form.getByText('Sold on its own').click();
    calls.length = 0;
    await pick('Product specification', `${TAG} Fiber`);
    const own = calls.filter((r) => r.url().includes('/productSpecification?'));
    check('a relation to this API is searched there', own.some((r) => new URL(r.url()).searchParams.get('filter') === `$[?(@.name=~/${TAG} Fiber/i)]`), own.map((r) => r.url()).join(' '));
    if (KEY) check('…with the key of the app', own.every((r) => r.headers()['x-api-key'] === KEY));
    await openTab('Catalog');
    for (const [i, c] of categories.entries()) {
      await form.getByRole('button', { name: 'Add category' }).click();
      await pick(new RegExp('^Category( \\(required\\))?$'), c.name).catch(async () => {
        // two pickers share the name: the last one is the new item's
        const box = form.getByRole('group', { name: `Category ${i + 1}` }).getByRole('combobox');
        await box.click();
        await box.fill(c.name);
        await page.getByRole('option', { name: new RegExp(c.name) }).first().click();
      });
    }
    const channels = sent('GET').filter((r) => /channel/i.test(r.url()));
    check('the key never goes to another API', channels.every((r) => !r.headers()['x-api-key']));
    const body = await requestOf('POST', () => create.click());
    check('sent: the relation, both categories, the ticked box', body.productSpecification?.id === spec.id && body.category?.length === 2 && body.isSellable === true, JSON.stringify(body));
    check('sent: no box nobody touched, no version', !('isBundle' in body) && !('version' in body), JSON.stringify(body));
    check('sent: the time of saving', Math.abs(Date.now() - Date.parse(body.lastUpdate)) < 60000, body.lastUpdate);
    await toast.getByText('Product offering created successfully').waitFor();
    await page.getByRole('textbox', { name: 'Search records in table' }).fill(NAME);
    const row = page.locator('.lt-table tbody tr').filter({ hasText: NAME });
    await row.waitFor();
    check('the list shows the related names', (await row.innerText()).includes(`${TAG} Fiber`) && (await row.innerText()).includes(`${TAG} North, ${TAG} South`), await row.innerText());
    id = (await api('GET', `/productOffering?name=${encodeURIComponent(NAME)}`))[0].id;
    made.unshift(`/productOffering/${id}`);
  });

  await section('filters', async () => {
    const found = await api('GET', `/productOffering?filter=${encodeURIComponent(`$[?(@.productSpecification.name=~/${TAG} Fiber/i)]`)}`);
    check('the service finds an offering by the name of its specification', found.some((o) => o.id === id), JSON.stringify(found).slice(0, 200));
    const byCategory = await api('GET', `/productOffering?filter=${encodeURIComponent(`category[?(@.name=~/${TAG} South/i)]`)}`);
    check('…and by a category', byCategory.some((o) => o.id === id));
  });

  await section('edit', async () => {
    await openRecord(NAME);
    await edit();
    await form.getByText('Sold on its own').click();
    const body = await requestOf('PATCH', () => save.click());
    check('unticking a box sends false', JSON.stringify(body) === '{"isSellable":false}', JSON.stringify(body));
    await toast.getByText('Product offering updated successfully').waitFor();
    check('the record says No', (await api('GET', `/productOffering/${id}`)).isSellable === false);

    const had = (await api('GET', `/productOffering/${id}`)).category;
    await edit();
    await openTab('Catalog');
    await form.getByRole('button', { name: 'Remove category 1' }).click();
    const change = await requestOf('PATCH', () => save.click());
    check('taking one element out of a list leaves the others as they were', JSON.stringify(Object.keys(change)) === '["category"]' && change.category.length === 1
      && Object.entries(had[1]).every(([k, v]) => JSON.stringify(change.category[0][k]) === JSON.stringify(v)), JSON.stringify(change));
    await toast.waitFor();
  });

  await section('a value where a reference is expected', async () => {
    // the API takes a price of its own inside an offering; the form can only pick one, but must not lose it
    const name = `${TAG} Inline`;
    const offering = await make('/productOffering', { '@type': 'ProductOffering', name, productOfferingPrice: [{ '@type': 'ProductOfferingPrice', name: 'Setup fee', priceType: 'oneTime' }] });
    await openRecord(name);
    await edit();
    await openTab('Pricing');
    check('it is shown by its name', await form.getByRole('group', { name: /^Product offering price/ }).getByRole('combobox').inputValue() === 'Setup fee');
    await openTab('General');
    await page.getByLabel('Description').fill('With a setup fee');
    const body = await requestOf('PATCH', () => save.click());
    check('saving something else leaves it alone', JSON.stringify(body) === '{"description":"With a setup fee"}', JSON.stringify(body));
    await toast.waitFor();
    check('…also in the service', (await api('GET', `/productOffering/${offering.id}`)).productOfferingPrice?.[0]?.name === 'Setup fee');
  });

  await section('two people edit', async () => {
    await openRecord(NAME);
    await edit();
    await page.getByLabel('Name', { exact: true }).fill(`${NAME} mine`);
    await page.getByLabel('Description').fill('My text');
    await api('PATCH', `/productOffering/${id}`, { name: `${NAME} theirs` });
    calls.length = 0;
    await save.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Someone else changed this record').waitFor();
    check('the conflict names the one field both changed, with both versions', await dialog.locator('tbody tr').count() === 1
      && /Name\s+E2E \d+ Offering mine\s+E2E \d+ Offering theirs/.test((await dialog.locator('tbody').innerText()).replace(/\s+/g, ' ')), await dialog.locator('tbody').innerText());
    check('nothing was saved yet', sent('PATCH').length === 0);
    await shot('conflict');
    await dialog.getByRole('button', { name: 'Back to the form' }).click();
    check('back in the form nothing is lost', await page.getByLabel('Name', { exact: true }).inputValue() === `${NAME} mine`);
    await save.click();
    const body = await requestOf('PATCH', () => dialog.getByRole('button', { name: 'Keep theirs' }).click());
    check('keep theirs: only my other change is saved', JSON.stringify(body) === '{"description":"My text"}', JSON.stringify(body));
    await page.getByRole('heading', { level: 1, name: `${NAME} theirs` }).waitFor();

    await edit();
    await page.getByLabel('Name', { exact: true }).fill(NAME);
    await api('PATCH', `/productOffering/${id}`, { name: `${NAME} theirs again` });
    await save.click();
    const mine = await requestOf('PATCH', () => dialog.getByRole('button', { name: 'Keep mine' }).click());
    check('keep mine: my version wins', mine.name === NAME, JSON.stringify(mine));
    await page.getByRole('heading', { level: 1, name: NAME, exact: true }).waitFor();

    await edit();
    await page.getByLabel('Description').fill('Another text');
    await api('PATCH', `/productOffering/${id}`, { statusReason: 'Changed elsewhere' });
    const quiet = await requestOf('PATCH', () => save.click());
    check('changes to different fields do not get in each other’s way', JSON.stringify(quiet) === '{"description":"Another text"}', JSON.stringify(quiet));
    await toast.waitFor();
  });

  await section('a relation that disappears', async () => {
    await openRecord(NAME);
    await edit();
    await pick('Product specification', `${TAG} Short-lived`);
    await api('DELETE', `/productSpecification/${shortLived.id}`);
    made.splice(made.indexOf(`/productSpecification/${shortLived.id}`), 1);
    await save.click();
    await toast.waitFor();
    check('the app says what the service did not keep', (await toast.innerText()).includes('Saved, but the service didn’t keep: Product specification.'), await toast.innerText());
  });

  await section('refusals', async () => {
    await newForm(`${TAG} Refused`);
    await openTab('Catalog');
    await form.getByRole('button', { name: 'Add category' }).click();
    await form.getByRole('group', { name: 'Category 1' }).getByRole('combobox').click();
    await page.getByRole('option').first().click();
    await answerOnce('POST', refuse(400, 'name must be a string; category[0].id must be a string; something is wrong here'));
    calls.length = 0;
    await create.click();
    const summary = page.locator('.fm-summary');
    await summary.waitFor();
    check('two problems on fields, one in the summary', /2 fields need attention/.test(await summary.innerText()) && /something: Is wrong here\./.test(await summary.innerText()), await summary.innerText());
    check('the tab of the first problem opens', (await form.getByRole('tab', { selected: true }).innerText()).startsWith('General') && await form.getByText('Must be a string.').first().isVisible());
    await shot('refused');
    await openTab('Catalog');
    check('the element of the list is marked', await form.getByRole('group', { name: 'Category 1' }).getByText('Must be a string.').isVisible());
    await clear();

    await answerOnce('POST', refuse(422, `[productSpecification references ${spec.id}, which does not exist]`));
    await create.click();
    await form.getByText('This record no longer exists. Pick another one.').waitFor();
    check('a relation that is gone is reported on its field', await form.getByRole('group', { name: 'Product specification' }).getByText('This record no longer exists. Pick another one.').isVisible());
    check('the earlier complaints are gone', await form.getByText('Must be a string.').count() === 0);
    await clear();

    const says = async (label, answer, expected) => {
      await answerOnce('POST', answer);
      calls.length = 0;
      await create.click();
      await toast.getByText(expected).waitFor();
      check(label, sent('POST').length === 1 && await page.getByLabel('Name', { exact: true }).inputValue() === `${TAG} Refused`, `${sent('POST').length} requests`);
      await clear();
      await toast.getByRole('button').first().click();
    };
    await openTab('General');
    await says('409 on create, the form stays filled in', refuse(409, 'ProductOffering x already exists'), 'A record with these details already exists.');
    await says('403', refuse(403, 'Forbidden'), 'You don’t have permission to do this.');
    await says('a broken connection: told once, not sent again', (route) => route.abort('connectionreset'), 'Couldn’t reach the service.');
    await says('500 with a reference', refuse(500, 'Internal Server Error', { 'X-Request-ID': 'req-42' }), 'Reference for support: req-42');

    // Enter twice while the first request is under way
    await answerOnce('POST', async (route) => { await new Promise((r) => { setTimeout(r, 600); }); await route.fallback(); });
    calls.length = 0;
    await page.getByLabel('Name', { exact: true }).press('Enter');
    await page.getByLabel('Name', { exact: true }).press('Enter');
    await toast.getByText('Product offering created successfully').waitFor();
    check('Enter twice creates one record', sent('POST').length === 1, sent('POST').length);
    await clear();
    for (const o of await api('GET', `/productOffering?name=${encodeURIComponent(`${TAG} Refused`)}`)) made.unshift(`/productOffering/${o.id}`);
  });

  await section('reading', async () => {
    // a search is one request (opening a page in development mode is two, the first one dropped)
    const search = async (text) => {
      calls.length = 0;
      const from = Date.now();
      await page.getByRole('textbox', { name: 'Search records in table' }).fill(text);
      await page.waitForFunction(() => document.querySelector('.lt-table[aria-busy="true"]'));
      await page.waitForFunction(() => !document.querySelector('.lt-table[aria-busy="true"]'));
      return { requests: sent('GET').length, ms: Date.now() - from, quiet: await page.locator('.lt .neuron-alert').count() === 0 };
    };
    await list();
    await answerOnce('GET', refuse(503, 'down'));
    const fault = await search(TAG);
    check('a passing fault is retried without a word', fault.requests === 2 && fault.quiet, JSON.stringify(fault));
    await clear();
    await answerOnce('GET', refuse(429, 'slow down', { 'Retry-After': '1' }));
    const slow = await search(NAME);
    check('429 waits as long as asked', slow.requests === 2 && slow.ms >= 1000 && slow.quiet, JSON.stringify(slow));
    await clear();
    await page.route(`${API}/productOffering**`, refuse(401, 'Invalid or missing credentials'));
    await page.goto(`${BASE}/product-offering`);
    await page.getByText('The app could not identify itself to the service.').waitFor();
    check('401 says whom to ask', true);
    await clear();
  });
} finally {
  await browser.close();
  for (const record of made) await api('DELETE', record).catch((e) => console.log(`      could not remove ${record}: ${e.message}`));
}
check('no page errors', faults.length === 0, faults.join(' | '));
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
