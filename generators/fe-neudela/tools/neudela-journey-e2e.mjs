#!/usr/bin/env node
/**
 * E2E of how one moves through a generated TMF620 app (specs/fe-neudela/tmf620.*): what the address
 * keeps (a refresh, Back, a link for a colleague), leaving a form that is not saved, on to the record
 * that was created, from a record to a related one, what is shown when something cannot be read, and
 * all of it with the keyboard alone or on a phone.
 *
 *   node fe-neudela/tools/neudela-journey-e2e.mjs <base url> [--shots <dir>]
 *
 * Works against `npm run dev:mock` and against the generated Go service (tools/neudela-go-live.mjs),
 * with records of its own.
 */
import {
  BASE, TAG, adopt, answer, api, button, calls, check, choose, clear, edit, finish, form, list, made, make, newVisitor, openRecord, openTab, page, refuse,
  save, section, sent, shot, toast,
} from './e2eKit.mjs';

const name = page.getByLabel('Name', { exact: true });
const create = page.getByRole('button', { name: /^Create / });
const search = page.getByRole('textbox', { name: 'Search records in table' });
const rows = page.locator('.lt-table tbody tr');
const question = page.getByRole('dialog', { name: 'Discard your changes?' });
const menu = (label) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label, exact: true });
const heading = (text, on = page) => on.getByRole('heading', { level: 1, name: text, exact: true });
/** The address after the host. */
const address = (on = page) => on.url().slice(BASE.length);
const settled = (on = page) => on.waitForFunction(() => !document.querySelector('.lt [aria-busy="true"]') && !!document.querySelector('.lt-table tbody tr, .lt-empty, .lt-state'));
const texts = async (on = page) => (await on.locator('.lt-table tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const focused = () => page.evaluate(() => {
  const e = document.activeElement;
  return `${e?.tagName}:${e?.getAttribute('aria-label') ?? e?.textContent?.trim().slice(0, 60) ?? ''}`;
});

const shelf = await make('/category', { '@type': 'Category', name: `${TAG} Shelf` });
const part = await make('/productOffering', { '@type': 'ProductOffering', name: `${TAG} Part`, lifecycleStatus: 'Launched' });
const spec = await make('/productSpecification', { '@type': 'ProductSpecification', name: `${TAG} Box`, brand: 'Neuron' });
const book = await make('/productCatalog', { '@type': 'ProductCatalog', name: `${TAG} Catalog` });
const price = await make('/productOfferingPrice', { '@type': 'ProductOfferingPrice', name: `${TAG} Monthly`, priceType: 'recurring' });
const offer = await make('/productOffering', {
  '@type': 'ProductOffering',
  name: `${TAG} Offer`,
  isBundle: true,
  category: [{ '@type': 'CategoryRef', id: shelf.id, name: shelf.name }],
  productSpecification: { '@type': 'ProductSpecificationRef', id: spec.id, name: spec.name },
  bundledProductOffering: [{ '@type': 'BundledProductOffering', id: part.id, name: part.name }],
  productOfferingPrice: [{ '@type': 'ProductOfferingPriceRef', id: price.id, name: price.name }],
});
for (let i = 1; i <= 12; i += 1) await make('/category', { '@type': 'Category', name: `${TAG} Aisle ${String(i).padStart(2, '0')}` });

try {
  await section('the address of a list', async () => {
    await list('/category');
    await search.pressSequentially(`${TAG} Aisle`, { delay: 15 });
    await page.waitForURL(/q=/);
    await settled();
    await button('Next page').click();
    await page.waitForURL(/page=2/);
    await settled();
    const second = await texts();
    check('says what was searched for and which page is open', address() === `/category?q=${encodeURIComponent(`${TAG} Aisle`).replace(/%20/g, '+')}&page=2` && second.length === 2, address());

    await page.reload();
    await settled();
    check('a refresh shows the same', same(await texts(), second) && await search.inputValue() === `${TAG} Aisle`, (await texts()).join(' | '));
    const colleague = await newVisitor();
    await colleague.goto(page.url());
    await settled(colleague);
    check('…and so does the link in another browser', same(await texts(colleague), second), (await texts(colleague)).join(' | '));
    await colleague.context().close();

    await page.goBack();
    await page.waitForURL((u) => !u.search.includes('page='));
    await settled();
    check('Back returns to the page before', (await texts()).length === 10 && await search.inputValue() === `${TAG} Aisle`);
    await page.goBack();
    await page.waitForURL((u) => !u.pathname.startsWith('/category')).catch(() => {});
    check('what was typed is one step, not one per letter', !address().startsWith('/category'), address());

    await page.goto(`${BASE}/product-offering?filter.name=${encodeURIComponent(TAG)}&is.lifecycleStatus=Launched&sort=name&size=25`);
    await settled();
    const shown = await texts();
    check('filters, order and page size too', shown.length === 1 && shown[0].includes(part.name) && await page.getByRole('button', { name: 'Sort By: Name, ascending' }).count() === 1
      && await page.getByRole('button', { name: 'Remove filter: Status is Launched' }).count() === 1 && (await page.locator('.lt-footer__size').innerText()).includes('25'), shown.join(' | '));
    await page.getByRole('button', { name: /^Remove filter: Name contains/ }).click();
    await page.waitForURL((u) => !u.search.includes('filter.name'));
    check('taking a filter away is a step too', address() === '/product-offering?size=25&sort=name&is.lifecycleStatus=Launched', address());
    await page.goBack();
    await page.waitForURL(/filter\.name/);
    await settled();
    check('…that Back undoes', same(await texts(), shown));

    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link').first().click();
    await page.locator('.hm-record').first().waitFor();
    check('what is above a list is the Overview', address() === '/', address());

    await page.goto(`${BASE}/category?page=999`);
    await settled();
    await page.waitForURL((u) => !u.search.includes('999'));
    check('a page after the last one leads to the last', (await texts()).length > 0, address());
    await page.goto(`${BASE}/category?page=x&size=-3&sort=nothing&filter.nama=x&is.nama=1&tab=9`);
    await settled();
    check('what makes no sense in an address is left out', (await texts()).length === 10 && await page.getByText('Filtered by').count() === 0, address());
  });

  await section('the address of a record and of a form', async () => {
    await list('/product-offering');
    await search.fill(TAG);
    await page.waitForURL(/q=/);
    await settled();
    const back = address();
    await rows.filter({ hasText: offer.name }).getByRole('link', { name: offer.name }).click();
    await heading(offer.name).waitFor();
    check('a record has its own', address() === `/product-offering/${encodeURIComponent(offer.id)}`, address());
    check('the browser tab says what is open', await page.title() === `${offer.name} · Product Offerings · Product Catalog`, await page.title());
    await page.getByRole('tab', { name: /^Composition/ }).click();
    await page.waitForURL(/tab=composition/);
    await page.reload();
    await heading(offer.name).waitFor();
    check('a refresh keeps the record and its tab', await page.getByRole('tab', { name: /^Composition/, selected: true }).count() === 1);

    await edit();
    await form.waitFor();
    check('so has its form', address().startsWith(`/product-offering/${encodeURIComponent(offer.id)}/edit`), address());
    await page.reload();
    await form.waitFor();
    check('…which a refresh fills in again', await name.inputValue() === offer.name, await name.inputValue());
    await page.goBack();
    await heading(offer.name).waitFor();
    check('Back goes from the form to the record', await page.getByRole('tab', { name: /^Composition/, selected: true }).count() === 1);
    await page.goBack();
    await rows.first().waitFor();
    check('…and from the record to the list as it was', address() === back && await search.inputValue() === TAG, address());
    await page.goForward();
    await heading(offer.name).waitFor();
    await button('Back to list').click();
    await rows.first().waitFor();
    check('so does the button, after a refresh too', address() === back, address());

    await page.goto(`${BASE}/product-offering/new`);
    await form.waitFor();
    check('an empty form opens by its address', await name.inputValue() === '' && await page.title() === 'Product Offerings · Product Catalog', await page.title());
    await button('Cancel').click();
    await rows.first().waitFor();
    check('…and leads to the list, whoever opened it', address() === '/product-offering', address());

    await page.goto(`${BASE}/category/${shelf.id}?tab=nothing`);
    await heading(shelf.name).waitFor();
    check('a tab that is no more leads to the first', await page.getByRole('tab', { name: 'Overview', selected: true }).count() === 1);
    await page.goto(`${BASE}/no-such-page`);
    await heading('Page not found').waitFor();
    await page.getByRole('link', { name: 'Go to the Overview' }).click();
    await page.locator('.hm-record').first().waitFor();
    check('an address there is nothing at says so, and leads on', address() === '/', address());
  });

  await section('a form that is not saved', async () => {
    await openRecord('/product-offering', part.name);
    await edit();
    await form.waitFor();
    await button('Cancel').click();
    await heading(part.name).waitFor();
    check('nobody is asked about a form nobody touched', await question.count() === 0);

    await edit();
    await form.getByLabel('Description').fill('Half a sentence');
    const at = address();
    await menu('Categories').click();
    await question.waitFor();
    check('the menu asks first', address() === at, address());
    await shot('leave-question');
    await button('Keep editing').click();
    check('…and what was typed is still there', await question.count() === 0 && await form.getByLabel('Description').inputValue() === 'Half a sentence');
    await page.goBack().catch(() => {});
    await question.waitFor();
    check('so does Back', address() === at, address());
    await page.keyboard.press('Escape');
    check('Escape is the careful answer', await question.count() === 0 && await form.getByLabel('Description').inputValue() === 'Half a sentence');
    await button('Cancel').click();
    await question.waitFor();
    await button('Keep editing').click();
    const [held] = await Promise.all([page.waitForEvent('dialog'), page.evaluate(() => setTimeout(() => window.location.reload(), 0))]);
    check('the browser itself asks before a refresh', held.type() === 'beforeunload', held.type());
    await held.dismiss();
    check('…and stays when told to', await form.getByLabel('Description').inputValue() === 'Half a sentence');

    calls.length = 0;
    await menu('Categories').click();
    await button('Discard changes').click();
    await heading('Categories').waitFor();
    check('discarding goes where one wanted to', address() === '/category' && sent('PATCH').length === 0, address());

    await openRecord('/product-offering', part.name);
    await edit();
    await form.getByLabel('Description').fill('A whole sentence');
    await save.click();
    await heading(part.name).waitFor();
    await toast.waitFor();
    check('saving is no reason to ask', await question.count() === 0 && (await api('GET', `/productOffering/${part.id}`)).description === 'A whole sentence');

    // a form in a dialog, over its list
    await list('/product-catalog');
    await button('New Product Catalog').click();
    const dialog = page.getByRole('dialog', { name: 'Create product catalog' });
    await dialog.getByLabel('Name', { exact: true }).fill(`${TAG} Nothing`);
    await page.keyboard.press('Escape');
    await question.waitFor();
    check('a dialog asks as well', await dialog.count() === 1 && address() === '/product-catalog/new', address());
    await button('Discard changes').click();
    await dialog.waitFor({ state: 'detached' });
    check('…and closes', address() === '/product-catalog', address());
  });

  await section('after creating', async () => {
    await list('/product-offering');
    await search.fill(TAG);
    await page.waitForURL(/q=/);
    const back = address();
    await button('New Product Offering').click();
    await name.fill(`${TAG} Fresh`);
    await create.click();
    await heading(`${TAG} Fresh`).waitFor();
    const [fresh] = await adopt('/productOffering', `${TAG} Fresh`);
    check('the new record opens', address() === `/product-offering/${encodeURIComponent(fresh.id)}`, address());
    check('…with word that it was saved', (await toast.innerText()).includes('created successfully'), await toast.innerText());
    await shot('after-create');
    await page.goBack();
    await rows.first().waitFor();
    await settled();
    check('Back does not lead into the form again', address() === back && (await texts()).some((t) => t.includes(`${TAG} Fresh`)), address());

    // the service has no GET of a single subscription, so the app has no page for one
    const callback = `https://example.test/${TAG.replace(' ', '-')}`;
    await page.goto(`${BASE}/hub`);
    await settled();
    await button('New Subscription').click();
    await page.getByLabel('Callback URL').fill(callback);
    await button('Subscribe').click();
    await toast.getByText('Subscription created').waitFor();
    const row = rows.filter({ hasText: callback });
    await row.waitFor();
    const subscription = (await api('GET', '/hub?limit=100')).find((h) => h.callback === callback);
    made.unshift(`/hub/${subscription.id}`);
    check('what has no page of its own goes back to its list', address() === '/hub' && await row.getByRole('link').count() === 0, address());
    await page.goto(`${BASE}/hub/${subscription.id}`);
    await page.waitForURL(`${BASE}/hub`);
    check('…and so does an address that says otherwise', await page.getByRole('alert').count() === 0);
  });

  await section('from a record to a related one', async () => {
    await openRecord('/product-offering', offer.name);
    await page.locator('.dt-kv').getByRole('link', { name: spec.name }).click();
    await heading(spec.name).waitFor();
    check('an attribute leads to the record it names', address() === `/product-specification/${encodeURIComponent(spec.id)}`, address());
    await page.goBack();
    await heading(offer.name).waitFor();
    await page.locator('.dt-erow', { hasText: shelf.name }).getByRole('link').click();
    await heading(shelf.name).waitFor();
    check('so does an entry of a list', address() === `/category/${encodeURIComponent(shelf.id)}`, address());
    await page.goBack();
    await heading(offer.name).waitFor();
    // a price can also be written into the offering itself; this one is a reference
    await page.locator('.dt-card').getByRole('cell', { name: price.name }).getByRole('link').click();
    await heading(price.name).waitFor();
    check('…and a row of a table', address() === `/product-offering-price/${encodeURIComponent(price.id)}`, address());
    await page.goBack();
    await heading(offer.name).waitFor();
    await page.getByRole('tab', { name: /^Composition/ }).click();
    const card = page.locator('.dt-entity', { hasText: part.name });
    const [other] = await Promise.all([page.context().waitForEvent('page'), card.getByRole('link', { name: part.name }).click({ modifiers: ['ControlOrMeta'] })]);
    await heading(part.name, other).waitFor();
    check('a card too, in a new tab when asked', address(other) === `/product-offering/${encodeURIComponent(part.id)}` && address().includes('tab=composition'), address(other));
    await other.close();
    await page.goto(`${BASE}/product-offering`);
    await settled();
    check('in the list, too, the name is a link', await rows.first().getByRole('link').first().getAttribute('href') !== null);
  });

  await section('when it cannot be read', async () => {
    const offerings = (r) => r.method() === 'GET' && /\/productOffering(\?|$)/.test(r.url());
    const state = page.locator('.lt-state');
    await answer(offerings, refuse(403, 'no'));
    await page.goto(`${BASE}/product-offering`);
    await state.waitFor();
    check('no permission: says so, and that asking again is no use', /Product offerings could not be loaded/.test(await state.innerText()) && /permission to see product offerings/.test(await state.innerText())
      && await state.getByRole('button').count() === 0, await state.innerText());
    await shot('state-forbidden');
    await page.goto(`${BASE}/`);
    const tile = page.locator('.hm-metric', { hasText: 'Offerings' }).first();
    await tile.getByText('Couldn’t be counted').waitFor();
    check('on the Overview only the parts it is about are missing', await page.locator('.hm-metric', { hasText: 'Specifications' }).locator('.hm-metric__value').innerText() !== '—');
    await clear();

    let down = true;
    await answer((r) => down && offerings(r), (route) => route.abort());
    await page.goto(`${BASE}/product-offering`);
    await state.waitFor();
    check('no connection: says so, with a way to try again', /Couldn’t reach the service/.test(await state.innerText()) && await state.getByRole('button', { name: 'Try again' }).count() === 1, await state.innerText());
    down = false;
    await state.getByRole('button', { name: 'Try again' }).click();
    await rows.first().waitFor();
    check('…which does', await state.count() === 0);
    down = true;
    const before = await texts();
    await button('Refresh').click();
    await state.waitFor();
    check('a failed refresh leaves what was there', same(await texts(), before) && (await state.innerText()).includes('Refresh failed'), await state.innerText());
    await clear();

    const gone = page.getByRole('alert');
    await page.goto(`${BASE}/product-offering/no-such-record`);
    await gone.waitFor();
    check('a record that is not there: says so, and leads back', (await gone.innerText()).includes('There is no product offering with the ID no-such-record') && await button('Back to list').count() === 1 && await button('Edit').count() === 0, await gone.innerText());
    await button('Back to list').click();
    await rows.first().waitFor();
    await answer((r) => r.url().includes(`/productOffering/${offer.id}`), refuse(403, 'no'));
    await page.goto(`${BASE}/product-offering/${offer.id}`);
    await gone.waitFor();
    check('a record one may not see: another reason, another text', /permission to see this product offering/.test(await gone.innerText()) && !/not found/.test(await gone.innerText()), await gone.innerText());
    await clear();

    await page.goto(`${BASE}/product-offering/${offer.id}/edit`);
    await form.waitFor();
    await form.getByLabel('Description').fill('Still here');
    let saved = false;
    await answer((r) => r.url().includes(`/productOffering/${offer.id}`), (route) => {
      if (route.request().method() === 'PATCH') { saved = true; return route.fallback(); }
      return saved ? route.abort() : route.fallback();
    });
    await save.click();
    await page.getByText('Refresh failed').waitFor();
    check('saved, but not read again: the page says it is behind', await heading(offer.name).count() === 1);
    await clear();
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByText('Refresh failed').waitFor({ state: 'detached' });
    check('…until it is not', (await page.locator('.dt-header').innerText()).includes('Still here'));
  });

  await section('with the keyboard alone', async () => {
    const press = async (key, times = 1) => { for (let i = 0; i < times; i += 1) await page.keyboard.press(key); };
    /** Tab until the focus is on `label`; how many it took, or null. */
    const tabTo = async (label, limit = 40) => {
      for (let i = 1; i <= limit; i += 1) {
        await press('Tab');
        if (label.test(await focused())) return i;
      }
      return null;
    };
    await page.goto(`${BASE}/product-offering?q=${encodeURIComponent(TAG)}`);
    await settled();
    await press('Tab');
    check('the first stop leads past the menu', await focused() === 'A:Skip to content', await focused());
    await press('Enter');
    check('…into the page', (await page.evaluate(() => document.activeElement.id)) === 'main');
    check('a record can be reached and opened', !!await tabTo(new RegExp(`${offer.name}$`)), await focused());
    await press('Enter');
    await heading(offer.name).waitFor();
    check('its name has the focus, so it is read out', await focused() === `H1:${offer.name}`, await focused());
    check('Edit is close by', !!await tabTo(/^BUTTON:Edit$/, 8), await focused());
    await press('Enter');
    await form.waitFor();
    check('the form starts at its title', (await focused()).startsWith('H1:Edit '), await focused());
    await name.focus();
    await press('ControlOrMeta+a');
    await press('Delete');
    await press('Enter');
    await page.getByText('1 field needs attention').waitFor();
    check('after a mistake the cursor is in the field with it', await name.evaluate((e) => e === document.activeElement), await focused());
    await page.keyboard.type(`${TAG} Offer`);
    await press('Escape');
    check('Escape does not throw a page away', await form.count() === 1);
    await page.goBack().catch(() => {});
    await heading(offer.name).waitFor();

    await list('/product-catalog');
    const opener = button('New Product Catalog');
    await opener.focus();
    await press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Create product catalog' });
    await dialog.waitFor();
    const inside = () => page.evaluate(() => !!document.activeElement.closest('[role=dialog]'));
    const stops = [];
    for (let i = 0; i < 30; i += 1) { await press('Tab'); stops.push(await inside()); }
    await press('Shift+Tab', 3);
    check('Tab stays in a dialog', stops.every(Boolean) && await inside());
    await press('Escape');
    await dialog.waitFor({ state: 'detached' });
    check('…and the focus goes back to what opened it', await opener.evaluate((e) => e === document.activeElement), await focused());

    await page.goto(`${BASE}/product-catalog?q=${encodeURIComponent(book.name)}`);
    await page.getByRole('button', { name: `Actions for ${book.name}` }).focus();
    await press('Enter');
    await page.getByRole('menu').waitFor();
    await press('End');
    check('the menu of a row goes by the arrow keys', /^BUTTON:Delete/.test(await focused()), await focused());
    await press('Enter');
    await page.getByRole('dialog').waitFor();
    check('deleting asks first, with the focus in the question', await inside(), await focused());
    await press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });

    await list('/category');
    await page.getByRole('button', { name: /^Sort By/ }).focus();
    await press('Enter');
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitemradio');
    await press('Home');
    const wanted = await focused();
    await press('Enter');
    await page.waitForURL(/sort=/);
    check('so does the order of a list, and the focus stays where it was', /^BUTTON:Sort By: /.test(await focused()), `${wanted} ${await focused()}`);
    await page.getByRole('columnheader', { name: 'Name' }).focus();
    await press('Enter');
    await page.waitForURL(/sort=-?name/);
    check('a column header sorts too', address().includes('sort='), address());

    await page.goto(`${BASE}/product-offering/new`);
    await form.waitFor();
    await name.fill(`${TAG} Typed`);
    await choose('Status', 'Active');
    await openTab('Catalog');
    await button('Add category').focus();
    await press('Enter');
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'combobox');
    check('adding an entry leads into it', await page.getByRole('group', { name: 'Category 1', exact: true }).getByRole('combobox').evaluate((e) => e === document.activeElement), await focused());
    await page.keyboard.type(shelf.name);
    await page.getByRole('option', { name: new RegExp(shelf.name) }).waitFor();
    await press('Enter');
    check('a related record is picked without a mouse', await page.getByRole('group', { name: 'Category 1', exact: true }).getByRole('combobox').inputValue() === shelf.name);
    await openTab('General');
    const end = page.getByRole('group', { name: 'Valid for end date time' });
    await end.getByRole('button').first().focus();
    await press('Enter');
    await page.waitForFunction(() => document.activeElement?.matches('.neuron-datepicker-day'));
    await press('PageDown');
    await page.waitForFunction((today) => document.activeElement?.matches('.neuron-datepicker-day') && document.activeElement.getAttribute('aria-label') !== today, new Date().toDateString());
    await press('ArrowRight');
    await press('Enter');
    await page.locator('.neuron-datepicker-dropdown').waitFor({ state: 'detached' });
    check('a day is picked by the arrow keys', /\d{4}/.test(await end.innerText()) && await end.getByRole('button').first().evaluate((e) => e === document.activeElement), await end.innerText());
    await press('Enter');
    await page.locator('.neuron-datepicker-dropdown').waitFor();
    await press('Escape');
    check('…and Escape only closes the calendar', await page.locator('.neuron-datepicker-dropdown').count() === 0 && await form.count() === 1 && await question.count() === 0);
    await create.focus();
    await press('Enter');
    await heading(`${TAG} Typed`).waitFor();
    const [typed] = await adopt('/productOffering', `${TAG} Typed`);
    check('all of it arrives', typed.category?.[0]?.id === shelf.id && !!typed.validFor?.endDateTime, JSON.stringify([typed.category, typed.validFor]));
  });

  await section('everything has a name', async () => {
    const nameless = [];
    for (const route of ['/', '/product-offering', '/product-catalog', `/product-offering/${offer.id}`, `/product-offering/${offer.id}?tab=composition`, '/product-offering/new', '/category/new', '/about-api']) {
      await page.goto(`${BASE}${route}`);
      await page.locator('h1').waitFor();
      await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
      nameless.push(...await page.evaluate((at) => {
        const named = (e) => {
          const by = (e.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join('');
          return (e.getAttribute('aria-label') || by || e.labels?.[0]?.textContent || e.textContent || e.title || '').trim();
        };
        return [...document.querySelectorAll('a, button, input, select, textarea, [role=radio], [role=tab], [role=combobox]')]
          .filter((e) => e.checkVisibility() && e.type !== 'hidden' && !named(e)).map((e) => `${at}: ${e.outerHTML.slice(0, 120)}`);
      }, route));
      const levels = await page.evaluate(() => [document.querySelectorAll('h1').length, document.querySelectorAll('main').length]);
      if (!same(levels, [1, 1])) nameless.push(`${route}: ${levels.join()} h1, main`);
    }
    check('every control, and one heading and one main part per page', nameless.length === 0, nameless.join(' | '));
  });

  await section('on a phone', async () => {
    const phone = await newVisitor({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const small = [];
    /** What the finger has around the middle of each control, whatever it looks like. */
    const measure = async (what) => small.push(...await phone.evaluate((at) => {
      const reach = (e, dx, dy) => {
        const box = e.getBoundingClientRect();
        const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
        const hit = (d) => { const t = document.elementFromPoint(x + dx * d, y + dy * d); return !!t && (e === t || e.contains(t) || t.closest('label')?.control === e || t.closest('label')?.contains(e)); };
        let d = 0;
        while (d < 24 && hit(d + 1)) d += 1;
        return d;
      };
      return [...document.querySelectorAll('button, a, input, [role=tab], [role=combobox]')].flatMap((e) => {
        // the address of the API is text one can follow, and is as high as text
        if (!e.checkVisibility() || e.disabled || e.closest('p, .lab-skip, .dt-sr-only') || e.matches('.dt-kv a:not(.lab-relation)')) return [];
        e.scrollIntoView({ block: 'center', inline: 'center' });
        const [w, h] = [reach(e, -1, 0) + reach(e, 1, 0), reach(e, 0, -1) + reach(e, 0, 1)];
        return w >= 32 && h >= 32 ? [] : [`${at}: ${(e.getAttribute('aria-label') ?? e.textContent).trim().slice(0, 40) || e.className} ${w}×${h}`];
      });
    }, what));
    for (const [route, ready] of [['/', '.hm-record'], [`/product-offering?q=${encodeURIComponent(TAG)}&is.lifecycleStatus=Launched`, '.lt-card'], [`/product-offering/${offer.id}`, '.dt-tab'], ['/product-offering/new', '.fl-form']]) {
      await phone.goto(`${BASE}${route}`);
      await phone.locator(ready).first().waitFor();
      await measure(route);
    }
    check('what is to be touched is large enough', small.length === 0, small.join(' | '));
    await phone.goto(`${BASE}/product-offering/${offer.id}`);
    const names = phone.locator('.dt-erow__title');
    await names.first().waitFor();
    check('a long id leaves room for the name', offer.id.length < 30 || (await names.evaluateAll((all) => all.every((n) => n.clientWidth >= 120))), (await names.evaluateAll((all) => all.map((n) => n.clientWidth))).join());
    await phone.goto(`${BASE}/product-specification`);
    await phone.locator('.lt-card').first().waitFor();
    const inSight = (selector) => phone.locator(selector).evaluate((e) => { const [b, r] = [e.getBoundingClientRect(), e.parentElement.closest('nav, [role=tablist]').getBoundingClientRect()]; return b.left >= r.left - 1 && b.right <= r.right + 1; });
    check('the menu shows the page one is on', await inSight('.lab-nav-item.is-active'));
    await phone.goto(`${BASE}/product-offering/${offer.id}?tab=more`);
    await phone.locator('.dt-tab.is-active').waitFor();
    check('…and the tabs the open one', await inSight('.dt-tab.is-active'));
    await phone.context().close();
  });

  await section('about the API', async () => {
    await page.goto(`${BASE}/`);
    await page.locator('.hm-record').first().waitFor();
    await menu('About this API').click();
    await page.getByRole('heading', { name: 'API operations' }).waitFor();
    check('has a page of its own at the end of the menu', address() === '/about-api' && await page.getByRole('navigation', { name: 'Main' }).getByRole('link').last().innerText() === 'About this API', address());
    await page.reload();
    await page.getByRole('heading', { name: 'API operations' }).waitFor();
    check('…with an address too', await page.title() === 'About this API · Product Catalog', await page.title());
    await shot('about-api');
  });
} finally {
  await finish();
}
