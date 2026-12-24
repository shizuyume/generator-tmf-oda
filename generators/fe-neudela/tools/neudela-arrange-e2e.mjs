#!/usr/bin/env node
/**
 * E2E of positions and components on a generated TMF620 app (specs/fe-neudela/tmf620.*): the
 * Overview and where it leads, rows and columns at every width, fields that depend on others,
 * controls and starting values, lists as cards, a whole list on the record page.
 *
 *   node fe-neudela/tools/neudela-arrange-e2e.mjs <base url> [--shots <dir>]
 *
 * Works against `npm run dev:mock` and against the generated Go service (tools/neudela-go-live.mjs),
 * with records of its own. What changes with another layout.yaml is in neudela-layout-e2e.mjs.
 */
import {
  BASE, TAG, adopt, api, button, calls, check, choose, edit, finish, form, list, make, openRecord, openTab, page, pick, requestOf, save, section,
  sent, shot, tab, toast,
} from './e2eKit.mjs';

const name = page.getByLabel('Name', { exact: true });
const create = page.getByRole('button', { name: /^Create / });
const radio = (label, within = page) => within.getByRole('radio', { name: label, exact: true });
const asked = (request) => new URL(request.url()).searchParams;
const home = async () => {
  await page.goto(`${BASE}/`);
  await page.locator('.hm-record').first().waitFor();
};
const newForm = async (route, label) => {
  await list(route);
  await button(label).click();
  await form.waitFor();
};
const settled = () => page.waitForFunction(() => !document.querySelector('.lt [aria-busy="true"]'));
const top = (locator) => locator.evaluate((e) => Math.round(e.getBoundingClientRect().top));
const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

const tomorrow = new Date(Date.now() + 864e5).toISOString();
const part = await make('/productOffering', { '@type': 'ProductOffering', name: `${TAG} Line` });
const price = await make('/productOfferingPrice', { '@type': 'ProductOfferingPrice', name: `${TAG} Fortnightly`, priceType: 'recurring', recurringChargePeriodType: 'fortnight' });
const [bundle] = await Promise.all([
  make('/productOffering', {
    '@type': 'ProductOffering',
    name: `${TAG} Bundle`,
    lifecycleStatus: 'Obsolete',
    isBundle: true,
    lastUpdate: tomorrow,
    bundledProductOffering: [{ '@type': 'BundledProductOffering', id: part.id, name: part.name }],
    productOfferingPrice: [{ '@type': 'ProductOfferingPriceRef', id: price.id, name: price.name }],
  }),
  make('/productOffering', { '@type': 'ProductOffering', name: `${TAG} Single`, lifecycleStatus: 'Obsolete' }),
  make('/category', { '@type': 'Category', name: `${TAG} Shelf` }),
  make('/productCatalog', { '@type': 'ProductCatalog', name: `${TAG} Catalog`, description: 'Everything there is to test' }),
]);

try {
  await section('the Overview', async () => {
    const counted = page.waitForResponse((r) => (asked(r.request()).get('filter') ?? '').includes("@.lifecycleStatus=='Launched'") && asked(r.request()).get('limit') === '1');
    await home();
    const onSale = await counted;
    const tile = page.locator('.hm-metric', { hasText: 'On sale' });
    await tile.getByText(/^\d/).waitFor();
    check('a number is what the service counted', (await tile.locator('.hm-metric__value').innerText()).replace(/\D/g, '') === onSale.headers()['x-total-count'], await tile.innerText());
    check('…for either of two values', asked(onSale.request()).get('filter') === "$[?((@.lifecycleStatus=='Active' || @.lifecycleStatus=='Launched'))]", asked(onSale.request()).get('filter'));
    const bar = page.getByRole('link', { name: /^Obsolete: / });
    const obsolete = await api('GET', `/productOffering?limit=100&filter=${encodeURIComponent("$[?(@.lifecycleStatus=='Obsolete')]")}`);
    check('a bar says how many of all', new RegExp(`^Obsolete: ${obsolete.length} of \\d+ product offerings$`).test(await bar.getAttribute('aria-label')), await bar.getAttribute('aria-label'));
    check('what changed last comes first', (await page.locator('.hm-record').first().innerText()).includes(bundle.name), await page.locator('.hm-record').first().innerText());
    await shot('overview');

    await bar.click();
    await page.getByText('Status is').waitFor();
    await settled();
    const rows = page.locator('.lt-table tbody tr');
    check('a bar opens the list on just those', await rows.count() === Math.min(obsolete.length, 10) && (await rows.allInnerTexts()).every((t) => t.includes('Obsolete')), (await rows.allInnerTexts()).join(' | '));
    await button('Filter · 1').click();
    await page.getByLabel(/contains$/).fill(`${TAG} S`);
    calls.length = 0;
    await button('Apply filters').click();
    await settled();
    check('another filter goes on top of it', await rows.count() === 1 && (await rows.first().innerText()).includes(`${TAG} Single`), (await rows.allInnerTexts()).join(' | '));
    await page.getByRole('button', { name: 'Remove filter: Status is Obsolete' }).click();
    await settled();
    check('its chip takes it away', !sent('GET').at(-1).url().includes('Obsolete'));

    await home();
    await page.locator('.hm-record', { hasText: bundle.name }).click();
    await page.getByRole('heading', { level: 1, name: bundle.name }).waitFor();
    await page.reload();
    await page.getByRole('heading', { level: 1, name: bundle.name }).waitFor();
    check('a record opens at once, also after a refresh', true);
    await button('Back to list').click();
    await rows.first().waitFor();
    await page.reload();
    await rows.first().waitFor();
    check('…and leads back to its list, which a refresh keeps', true);

    await home();
    await page.getByRole('link', { name: 'New Product Offering' }).click();
    await form.waitFor();
    check('a shortcut opens an empty form', await name.inputValue() === '');
    await button('Cancel').click();
    await rows.first().waitFor();
    await page.reload();
    await rows.first().waitFor();
    check('…that a refresh does not bring back once it is closed', await form.count() === 0);
  });

  await section('fields that depend on others', async () => {
    await newForm('/product-offering', 'New Product Offering');
    await name.fill(`${TAG} Package`);
    await openTab('Composition');
    const add = button('Add bundled product offering');
    check('what only a bundle has is not asked for', await add.count() === 0 && await button('Add product offering relationship').count() === 1);
    await openTab('General');
    await form.getByText('Bundle', { exact: true }).click();
    await openTab('Composition');
    await add.click();
    await pick(/^Product offering/i, part.name, page.getByRole('group', { name: 'Bundled product offering 1', exact: true }));
    await openTab('General');
    await form.getByText('Bundle', { exact: true }).click();
    await openTab('Composition');
    check('it goes as soon as the answer changes', await add.count() === 0);
    await openTab('General');
    await form.getByText('Bundle', { exact: true }).click();
    await openTab('Composition');
    check('…and comes back with what was in it', await page.getByRole('group', { name: 'Bundled product offering 1', exact: true }).getByRole('combobox').inputValue() === part.name);
    await openTab('General');
    await form.getByText('Bundle', { exact: true }).click();
    const body = await requestOf('POST', () => create.click());
    check('what is not on screen is not sent', body.isBundle === false && !('bundledProductOffering' in body), JSON.stringify(body));
    check('a status nobody touched is the one it started with', body.lifecycleStatus === 'In design', body.lifecycleStatus);
    await toast.waitFor();
    await adopt('/productOffering', `${TAG} Package`);

    await openRecord('/product-offering', bundle.name);
    check('the record shows what is in the bundle', await page.getByRole('heading', { name: 'Bundled Product Offerings' }).count() === 1);
    await edit();
    await form.getByText('Bundle', { exact: true }).click();
    const change = await requestOf('PATCH', () => save.click());
    check('on edit, what is hidden stays as the record has it', JSON.stringify(change) === '{"isBundle":false}' && (await api('GET', `/productOffering/${bundle.id}`)).bundledProductOffering?.length === 1, JSON.stringify(change));
    await toast.waitFor();
    check('a block of the page follows the record', await page.getByRole('heading', { name: 'Bundled Product Offerings' }).count() === 0);
  });

  await section('controls', async () => {
    await newForm('/product-offering-price', 'New Product Offering Price');
    await name.fill(`${TAG} Monthly`);
    await page.getByLabel('Lifecycle status').fill('Active');
    await create.click();
    const type = page.getByRole('radiogroup', { name: 'Price type' });
    await page.getByText('1 field needs attention').waitFor();
    check('a choice nobody made is marked', await type.getAttribute('aria-invalid') === 'true' && await type.getAttribute('aria-required') === 'true');
    await radio('Recurring', type).focus();
    await page.keyboard.press('Space');
    const periods = page.getByLabel('Number of periods');
    await periods.fill('1');
    await choose('Charged every', 'month');
    await radio('Recurring', type).focus();
    await page.keyboard.press('ArrowRight');
    check('the arrow keys choose, and keep the focus', await radio('One-time', type).isChecked() && await radio('One-time', type).evaluate((e) => e === document.activeElement));
    check('…which hides what that choice does not need', await periods.count() === 0);
    const once = await requestOf('POST', () => create.click());
    check('sent by the value of the API, without the hidden fields', once.priceType === 'oneTime' && !Object.keys(once).some((k) => k.startsWith('recurring')), JSON.stringify(once));
    check('a currency alone is no price', !('price' in once), JSON.stringify(once.price));
    await toast.waitFor();
    await adopt('/productOfferingPrice', `${TAG} Monthly`);
    await button('Back to list').click();
    await page.getByRole('textbox', { name: 'Search records in table' }).fill(`${TAG} Monthly`);
    const row = page.locator('.lt-table tbody tr', { hasText: `${TAG} Monthly` });
    await row.waitFor();
    check('the list has the name of the choice', (await row.innerText()).includes('One-time'), await row.innerText());

    await button('New Product Offering Price').click();
    await form.waitFor();
    await name.fill(`${TAG} Priced`);
    await page.getByLabel('Lifecycle status').fill('Active');
    await radio('Usage').check();
    await openTab('Pricing');
    check('a currency to start with', await page.getByLabel('Price unit').inputValue() === 'IDR');
    await page.getByLabel('Price value').fill('5000');
    const priced = await requestOf('POST', () => create.click());
    check('…goes along with an amount', priced.price?.unit === 'IDR' && priced.price?.value === 5000, JSON.stringify(priced.price));
    await toast.waitFor();
    await adopt('/productOfferingPrice', `${TAG} Priced`);

    await openRecord('/product-offering-price', price.name);
    await edit();
    check('a value from before the options is still there', (await page.getByRole('group', { name: 'Charged every' }).innerText()).includes('fortnight'));
    await page.getByLabel('Description').fill('Every two weeks');
    const kept = await requestOf('PATCH', () => save.click());
    check('…and left alone', JSON.stringify(Object.keys(kept).filter((k) => k !== 'lastUpdate')) === '["description"]', JSON.stringify(kept));
    await toast.waitFor();
  });

  await section('two columns', async () => {
    await newForm('/category', 'New Category');
    const status = page.getByRole('radiogroup', { name: 'Status' });
    check('the default is chosen', await radio('Active', status).isChecked());
    await page.getByRole('button', { name: 'Clear Status' }).click();
    check('an optional choice can be taken back', await status.locator(':checked').count() === 0);
    await radio('Retired', status).check();
    await name.fill(`${TAG} Root`);
    await pick('Parent category', `${TAG} Shelf`);
    await form.getByText('Top level').click();
    check('a top-level category has no parent to pick', await page.getByRole('group', { name: 'Parent category' }).count() === 0);
    const side = page.locator('.fl-col--sticky');
    const main = page.locator('.fl-col').first();
    await page.evaluate(() => window.scrollTo(0, 0));
    check('side by side on a wide page', await top(side) === await top(main) && (await side.boundingBox()).x > (await main.boundingBox()).x, `${await top(side)} ${await top(main)}`);
    await shot('two-columns');
    await page.setViewportSize({ width: 1440, height: 560 });
    await page.evaluate(() => window.scrollTo(0, 220));
    check('the side column stays while the other one scrolls', await top(side) === 80 && await top(main) < 0, `${await top(side)} ${await top(main)}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    const body = await requestOf('POST', () => create.click());
    check('sent without the parent', body.isRoot === true && body.lifecycleStatus === 'Retired' && !('parent' in body), JSON.stringify(body));
    await toast.waitFor();
    await adopt('/category', `${TAG} Root`);
  });

  await section('lists', async () => {
    calls.length = 0;
    await list('/product-offering');
    check('opens in the order of the layout', asked(sent('GET').at(-1)).get('sort') === '-lastUpdate' && await page.getByRole('button', { name: 'Sort By: Last Update, descending' }).count() === 1);
    await list('/product-catalog');
    const card = page.locator('.lt-tile', { hasText: `${TAG} Catalog` });
    check('as cards, with the status and the other columns', /Active[\s\S]*Description\s+Everything there is to test/.test(await card.innerText()), await card.innerText());
    await card.getByRole('button', { name: `Actions for ${TAG} Catalog` }).click();
    check('the menu of a card is its own', await page.getByRole('menuitem', { name: 'Edit' }).count() === 1 && await page.getByRole('heading', { level: 1, name: 'Product Catalogs' }).count() === 1);
    await page.keyboard.press('Escape');
    await card.click({ position: { x: 60, y: 110 } });
    await page.getByRole('heading', { level: 1, name: `${TAG} Catalog` }).waitFor();
    check('anywhere else on a card opens the record', true);
  });

  await section('a whole list on the page', async () => {
    await openRecord('/product-offering', bundle.name);
    const card = page.locator('.dt-card', { has: page.getByRole('heading', { name: 'Product offering prices' }) });
    check('as a table with the columns of the layout', (await card.locator('thead th').allInnerTexts()).join() === 'No,Name,ID', (await card.locator('thead th').allInnerTexts()).join());
    await card.getByRole('radio', { name: 'Card view' }).click();
    check('…which the user can still turn into cards', await card.locator('.dt-entity').count() === 1);
    check('it has no tab of its own', await page.getByRole('tab', { name: /price/i }).count() === 0);
    await tab('Catalog').or(page.getByRole('tab', { name: /^Catalog/ })).click();
    await page.getByRole('tab', { name: /^Overview/ }).click();
    await page.locator('.dt-stat--link', { hasText: 'Product offering prices' }).click();
    check('its figure leads to it', await page.getByRole('tab', { name: /^Overview/, selected: true }).count() === 1 && await card.isVisible());
  });

  await section('narrower pages', async () => {
    const tiles = page.locator('.hm-metric');
    const inFirstRow = async () => { const tops = await tiles.evaluateAll((all) => all.map((t) => Math.round(t.getBoundingClientRect().top))); return tops.filter((t) => t === tops[0]).length; };
    await home();
    check('desktop: four figures in a row', await inFirstRow() === 4, await inFirstRow());
    await page.setViewportSize({ width: 1000, height: 900 });
    check('tablet: two', await inFirstRow() === 2, await inFirstRow());
    const [recent, bars] = [page.locator('.fl-col', { has: page.locator('.hm-records') }), page.locator('.fl-col', { has: page.locator('.hm-bars') })];
    check('…and columns under each other', await top(bars) > await top(recent));
    await page.setViewportSize({ width: 390, height: 844 });
    const wide = [];
    if (!await noSidewaysScroll()) wide.push('overview');
    for (const [route, label] of [['/category', 'New Category'], ['/product-offering-price', 'New Product Offering Price'], ['/product-catalog', 'New Product Catalog']]) {
      await page.goto(`${BASE}${route}`);
      await page.locator('.lt-card').first().waitFor();
      if (!await noSidewaysScroll()) wide.push(route);
      await button(label).click();
      await page.locator('.fl-page, [role=dialog]').first().waitFor();
      if (!await noSidewaysScroll()) wide.push(`${route} form`);
    }
    check('phone: nothing scrolls sideways', wide.length === 0, wide.join());
    check('phone: a list of cards as before', await page.locator('.lt-tile').count() === 0);
  });
} finally {
  await finish();
}
