#!/usr/bin/env node
/**
 * E2E of what a form accepts, on a generated TMF620 app (specs/fe-neudela/tmf620.*): names and
 * list entries that are there already, limits and periods, from the API and from `form.rules` of
 * spec/layout.yaml.
 *
 *   node fe-neudela/tools/neudela-rules-e2e.mjs <base url> [--shots <dir>]
 *
 * Works against `npm run dev:mock` and against the generated Go service (tools/neudela-go-live.mjs),
 * with records of its own.
 */
import {
  TAG, adopt, answer, api, button, calls, check, choose, clear, edit, finish, form, list, make, openRecord, openTab, page, pick, refuse,
  requestOf, save, section, sent, shot, toast,
} from './e2eKit.mjs';

const name = page.getByLabel('Name', { exact: true });
const create = page.getByRole('button', { name: /^Create / });
const dialog = page.getByRole('dialog');
/** The searches for a record of the same name: a filtered list with one attribute besides the id. */
const lookups = () => sent('GET').filter((r) => /[?&]fields=id%2C\w+(&|$)/.test(r.url()) && r.url().includes('filter='));
const newOffering = async () => {
  await list('/product-offering');
  await button('New Product Offering').click();
  await form.waitFor();
  await choose('Status (required)', 'Active');
};
const entry = (title) => page.getByRole('group', { name: title, exact: true });
/** Picks a day of the month on screen in a date field. */
const pickDay = async (field, day, within = page) => {
  const group = within.getByRole('group', { name: field, exact: true });
  await group.locator('button[aria-haspopup="dialog"]').click();
  await page.locator('.neuron-datepicker-day:not(.neuron-datepicker-day--muted)', { hasText: new RegExp(`^${day}$`) }).first().click();
};

const HOME = `${TAG} Home`;
const north = await make('/category', { '@type': 'Category', name: `${TAG} North` });
const south = await make('/category', { '@type': 'Category', name: `${TAG} South` });
const [home] = await Promise.all([
  make('/productOffering', { '@type': 'ProductOffering', name: HOME }),
  make('/productOffering', { '@type': 'ProductOffering', name: `${TAG} Office` }),
  make('/productCatalog', { '@type': 'ProductCatalog', name: `${TAG} Catalog` }),
  make('/productSpecification', { '@type': 'ProductSpecification', name: `${TAG} Router`, productNumber: `E2E-${process.pid}` }),
]);

try {
  await section('a name that is in use', async () => {
    await newOffering();
    calls.length = 0;
    await name.fill(`${TAG} Ho`);
    await page.waitForResponse((r) => r.url().includes('filter='));
    check('a name that is only part of another is free', await page.getByText('Another product offering already has this name.').count() === 0);
    await name.fill(` ${HOME.toLowerCase()}`);
    await page.getByText('Another product offering already has this name.').waitFor();
    check('told while typing, whatever the letters', true);
    check('asked once per pause, not per letter', lookups().length === 2, lookups().length);
    await shot('name-in-use');
    calls.length = 0;
    await create.click();
    await dialog.getByText('This product offering may already exist').waitFor();
    check('saving asks first, and shows the other record', (await dialog.innerText()).includes(HOME) && (await dialog.innerText()).includes(home.id), await dialog.innerText());
    check('nothing was sent yet', sent('POST').length === 0);
    await shot('may-already-exist');
    await dialog.getByRole('button', { name: 'Back to the form' }).click();
    check('back in the form nothing is lost', await name.inputValue() === ` ${HOME.toLowerCase()}`);
    await create.click();
    await dialog.getByRole('button', { name: 'Save anyway' }).dblclick();
    await toast.getByText('Product offering created successfully').waitFor();
    check('save anyway saves it, once', sent('POST').length === 1 && sent('POST')[0].postDataJSON().name === HOME.toLowerCase(), sent('POST').length);
    await adopt('/productOffering', HOME);
  });

  await section('the name of the record itself', async () => {
    await openRecord('/product-offering', `${TAG} Office`);
    await edit();
    calls.length = 0;
    await page.getByLabel('Description').fill('Office tariff');
    // a service that takes its time to read the record again
    await answer((r) => r.method() === 'GET' && /\/productOffering\/[^/?]+$/.test(r.url()), async (route) => {
      await new Promise((done) => { setTimeout(done, 700); });
      await route.continue();
    });
    const body = await requestOf('PATCH', () => save.click());
    check('is never looked up on edit', JSON.stringify(body) === '{"description":"Office tariff"}' && lookups().length === 0, `${JSON.stringify(body)} ${lookups().length}`);
    await toast.waitFor();
    await edit();
    await name.fill(HOME);
    await page.waitForTimeout(900);
    check('what is typed right after a save stays', await name.inputValue() === HOME, await name.inputValue());
    await clear();
    await save.click();
    await dialog.getByText('This product offering may already exist').waitFor();
    check('another record’s name is asked about on edit too', true);
    await dialog.getByRole('button', { name: 'Back to the form' }).click();
    await name.fill(`${TAG} OFFICE`);
    const renamed = await requestOf('PATCH', () => save.click());
    check('its own name in other letters is fine', renamed.name === `${TAG} OFFICE`, JSON.stringify(renamed));
    await toast.waitFor();
  });

  await section('a service that cannot say', async () => {
    const search = (r) => r.method() === 'GET' && r.url().includes('filter=') && r.url().includes('/productOffering?');
    await newOffering();
    await answer(search, refuse(500, 'down'));
    await name.fill(HOME);
    await requestOf('POST', () => create.click());
    check('does not keep anyone from saving', true);
    await clear();
    await newOffering();
    await answer(search, () => {}); // no answer at all
    await name.fill(HOME);
    const from = Date.now();
    await requestOf('POST', () => create.click());
    check('nor does one that never answers, after a few seconds', Date.now() - from < 7000, Date.now() - from);
    await clear();
    await toast.waitFor();
    await adopt('/productOffering', HOME);
  });

  await section('a name that has to be unique', async () => {
    await list('/category');
    await button('New Category').click();
    calls.length = 0;
    await name.fill(north.name.toUpperCase());
    await create.click(); // before the look-up while typing has begun
    await page.getByText('1 field needs attention').waitFor();
    check('is refused on the field', (await form.innerText()).includes('Another category already has this name.') && sent('POST').length === 0, await form.innerText());
    await shot('must-be-unique');
    await name.fill(`${TAG} East`);
    await requestOf('POST', () => create.click());
    check('another one is accepted', true);
    await toast.waitFor();
    await adopt('/category', `${TAG} East`);
  });

  await section('the question over a dialog', async () => {
    await list('/product-catalog');
    await button('New Product Catalog').click();
    await name.fill(`${TAG} Catalog`);
    await create.click();
    const question = page.getByRole('dialog').filter({ hasText: 'This product catalog may already exist' });
    await question.waitFor();
    await shot('question-over-dialog');
    await question.getByRole('button', { name: 'Back to the form' }).click();
    await question.waitFor({ state: 'detached' });
    check('the form is still there', await name.inputValue() === `${TAG} Catalog`);

    // giving up while the service is still being asked
    await answer((r) => r.method() === 'GET' && r.url().includes('filter='), async (route) => {
      await new Promise((done) => { setTimeout(done, 800); });
      await route.continue();
    });
    for (const text of [`${TAG} Catalog`, `${TAG} Nothing like it`]) {
      calls.length = 0;
      if (!await name.count()) await button('New Product Catalog').click();
      await name.fill(text);
      await create.click();
      await page.keyboard.press('Escape');
      await button('Discard changes').click();
      await name.waitFor({ state: 'detached' });
      await page.waitForTimeout(1200);
      check(`closing the form meanwhile saves nothing (${text === `${TAG} Catalog` ? 'name in use' : 'free name'})`, sent('POST').length === 0 && await dialog.count() === 0, sent('POST').length);
    }
    await clear();
  });

  await section('an entry twice', async () => {
    await newOffering();
    await name.fill(`${TAG} Listed`);
    await openTab('Catalog');
    const add = button('Add category');
    await add.click();
    await pick(/^Category/, north.name, entry('Category 1'));
    await add.click();
    const second = entry('Category 2').getByRole('combobox');
    await second.click();
    await second.fill(TAG);
    const held = page.getByRole('option', { name: new RegExp(north.name) });
    await held.waitFor();
    check('what another entry has is shown, with the reason', (await held.innerText()).includes('Already added') && await held.getAttribute('aria-disabled') === 'true', await held.innerText());
    await shot('already-added');
    await held.click({ force: true });
    check('…and cannot be picked', await second.getAttribute('aria-expanded') === 'true');
    const under = async () => page.locator(`[id="${await second.getAttribute('aria-activedescendant')}"]`).innerText();
    const passed = [];
    for (let i = 0; i < 6; i += 1) {
      passed.push(await under());
      await second.press('ArrowDown');
    }
    check('…nor does the keyboard stop at it', passed.every((t) => !t.includes('Already added')), passed.join(' | '));
    await page.getByRole('option', { name: new RegExp(south.name) }).click();
    const body = await requestOf('POST', () => create.click());
    check('two different ones are sent', body.category.map((c) => c.id).join() === `${north.id},${south.id}`, JSON.stringify(body.category));
    await toast.waitFor();
    const [listed] = await adopt('/productOffering', `${TAG} Listed`);

    // data from before the rule
    const twice = await api('PATCH', `/productOffering/${listed.id}`, { category: [north, north, south].map((c) => ({ id: c.id, name: c.name, '@type': 'CategoryRef' })) });
    if (twice.category?.length !== 3) {
      console.log('SKIP  the service keeps no entry twice: nothing to mark');
      return;
    }
    await openRecord('/product-offering', `${TAG} Listed`);
    await edit();
    await openTab('Catalog');
    check('a double from before is marked, only it', await page.getByText(/^Same as entry/).allInnerTexts().then((x) => x.join()) === 'Same as entry 1. Change or remove one of them.'
      && await entry('Category 2').getByText('Same as entry 1.').count() === 1);
    await shot('double-from-before');
    await openTab('General');
    await page.getByLabel('Description').fill('Something else');
    const other = await requestOf('PATCH', () => save.click());
    check('…and does not get in the way of another change', JSON.stringify(other) === '{"description":"Something else"}', JSON.stringify(other));
    await toast.waitFor();
    await edit();
    await openTab('Catalog');
    calls.length = 0;
    await button('Remove category 3').click();
    await save.click();
    await page.getByText('An entry is listed more than once.').waitFor();
    check('changing the list does ask to clear it up', sent('PATCH').length === 0);
    await button('Remove category 1').click();
    await page.getByText('An entry is listed more than once.').waitFor({ state: 'detached' });
    const cleared = await requestOf('PATCH', () => save.click());
    check('without the double it is saved', cleared.category?.length === 1, JSON.stringify(cleared));
    await toast.waitFor();
  });

  await section('typed entries', async () => {
    await list('/product-specification');
    await button('New Product Specification').click();
    await openTab('Characteristics');
    for (const [i, text] of ['Color', ' color'].entries()) {
      await page.getByRole('button', { name: /^Add product spec characteristic$/i }).click();
      await page.getByLabel(`Name ${i + 1}`, { exact: true }).fill(text);
    }
    await page.getByText('Same as entry 1.').waitFor();
    check('two characteristics of one name are marked while typing', true);
    await page.getByLabel('Name 2', { exact: true }).fill('Size');
    await page.getByText('Same as entry 1.').waitFor({ state: 'detached' });

    await openTab('General');
    await name.fill(`${TAG} Router 2`);
    await choose(/^Lifecycle status|^Status/, 'Active').catch(() => page.getByLabel('Lifecycle status').fill('Active'));
    const number = page.getByLabel('Product number');
    await number.fill('abc 1');
    calls.length = 0;
    await create.click();
    await page.getByText('Use capital letters, digits and dashes, e.g. FA-100.').waitFor();
    await number.fill(`E2E-${process.pid}`);
    await page.getByText('Another product specification already has this product number.').waitFor();
    await create.click();
    await page.getByText('1 field needs attention').waitFor();
    check('a product number: its pattern, and only once', sent('POST').length === 0);
  });

  await section('limits', async () => {
    await newOffering();
    calls.length = 0;
    await name.fill('x'.repeat(95));
    check('the last characters are counted down', await page.getByText('5 characters left').count() === 1);
    await name.fill('x'.repeat(101));
    await page.getByText('Use 100 characters or fewer (1 too many).').waitFor();
    await create.click();
    await page.getByText('1 field needs attention').waitFor();
    check('a text that does not fit is told at once, and not sent', sent('POST').length === 0);

    const period = page.getByRole('group', { name: 'Valid for', exact: true });
    await pickDay('Valid for end date time', 10, period);
    check('picking a day closes the calendar, and the keyboard stays at the field', await page.locator('.neuron-datepicker-day').count() === 0
      && await page.evaluate(() => document.activeElement?.closest('[role="group"]')?.getAttribute('aria-label')) === 'Valid for end date time');
    await pickDay('Valid for start date time', 20, period);
    await page.getByText('The end date time can’t be before the start date time.').waitFor();
    check('an end before the start is told as soon as it is picked', true);
    await shot('period');
    await pickDay('Valid for start date time', 10, period);
    await page.getByText('The end date time can’t be before the start date time.').waitFor({ state: 'detached' });
    check('correcting the start clears it; the same day is fine', true);

    await list('/product-offering-price');
    await button('New Product Offering Price').click();
    await page.getByLabel('Percentage').fill('101');
    await page.getByRole('radio', { name: 'Recurring' }).check();
    await page.getByLabel('Number of periods').fill('0');
    await openTab('Pricing');
    await page.getByLabel('Price value').fill('-1');
    await create.click();
    await page.getByText('fields need attention').waitFor();
    let messages = '';
    for (const t of ['General', 'Pricing']) {
      await openTab(t);
      messages += await form.innerText();
    }
    check('numbers out of range, each with its limit', ['Enter a number from 0 to 100.', 'Enter 1 or more.', 'Enter 0 or more.'].every((m) => messages.includes(m)), messages.replace(/\n+/g, ' | '));
  });
} finally {
  await finish();
}
