#!/usr/bin/env node
/**
 * E2E of what a form is shown in and of its controls, on a generated TMF620 app (vite --mode mock):
 *
 *   node fe-neudela/tools/neudela-forms-e2e.mjs <base url> <app dir> [--shots <dir>] [--only <part of a section>]
 *
 * A dialog of the size that fits, or a page of its own, for forms of every size, at 1440, 768 and
 * 390 px; a dialog that grows while it is filled in; a page that lies over its list; days and hours in
 * several time zones, a scale, lists of choices, options out of another list; what a finger can touch;
 * and the app in Indonesian. The running app gets other layouts and fields for it: the files are
 * restored at the end.
 */
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { BASE, TAG, adopt, api, button, check, finish, list, make, newVisitor, openRecord, page, requestOf, save, section as run, shot, toast } from './e2eKit.mjs';

const [APP] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !['--shots', '--only'].includes(all[i - 1])).slice(1);
if (!APP) {
  console.error('usage: neudela-forms-e2e.mjs <base url> <app dir> [--shots <dir>] [--only <part of a section>]');
  process.exit(2);
}
const ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';
const section = (name, what) => (name.includes(ONLY) ? run(name, what) : undefined);

// ── the app in other clothes ──

const FILES = ['spec/layout.yaml', 'spec/layout.names.json', 'src/pages/product-catalog/config.ts', 'src/app/env.ts'].map((f) => path.join(APP, f));
const originals = new Map(FILES.map((f) => [f, fs.readFileSync(f, 'utf8')]));
const [LAYOUT, NAMES, CATALOG, ENV] = FILES;
let edits = 0;
/**
 * Changes a file of the app and waits until the server gives it out as it is now. Nobody has the app open meanwhile: an
 * open page is told to load again, and does so at its old address even when it has been sent to another one since.
 */
async function change(file, text, address, sign) {
  for (const p of visitors) if (!p.isClosed()) await p.goto('about:blank');
  fs.writeFileSync(file, text);
  for (const end = Date.now() + 20000; Date.now() < end;) {
    if ((await fetch(`${BASE}/${address}`).then((r) => r.text(), () => '')).includes(sign)) {
      await page.waitForTimeout(300); // word of it goes out to whoever has the app open
      return;
    }
    await new Promise((r) => { setTimeout(r, 200); });
  }
  throw new Error(`${path.basename(file)} is not served as it is now`);
}
/** Every page that may have the app open. */
const visitors = new Set([page]);

/** Writes a file of the app as it was, with every one of these texts replaced by another. */
async function rewrite(file, changes) {
  let text = originals.get(file);
  for (const [from, to] of changes) {
    if (!text.includes(from)) throw new Error(`${path.basename(file)} has no "${from}"`);
    text = text.replaceAll(from, to);
  }
  edits += 1;
  await change(file, `${text}\nexport const edit = ${edits};\n`, path.relative(APP, file).replaceAll('\\', '/'), `edit = ${edits}`);
}

let turn = 0;
/** Gives the app a layout with these pages, and opens an address with it: a token nothing uses tells. */
async function wear(pages, route, { on = page } = {}) {
  turn += 1;
  const marker = `0 0 0 ${turn}px #000`;
  visitors.add(on);
  await change(LAYOUT, yaml.dump({
    apiVersion: 'neudela-layout/v1',
    kind: 'FrontendLayout',
    theme: { preset: 'forest', tokens: { light: { '--shadow-xl': marker } } },
    shell: { navigation: 'left' },
    defaults: { form: { mode: 'auto', afterCreate: 'list' } },
    pages,
  }), 'spec/layout.yaml?theme.css', marker);
  await on.goto(`${BASE}${route}`);
  await on.locator('h1:visible').first().waitFor({ timeout: 20000 }); // a form that is a page hides the title of its list
  const token = await on.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--shadow-xl').trim());
  if (token !== marker) throw new Error(`the app did not take the layout over: ${token}, not ${marker}`);
}

const dialog = page.locator('.fm-dialog');
/** The form that is open: what it is shown in, how large that is, how many columns its fields are in, and how much room is left under them. */
const formOn = async (on = page) => {
  await on.locator('.fm-dialog .fl-cell, .fl-page .fl-cell').first().waitFor();
  await on.waitForTimeout(350); // a dialog opens and grows with a little movement
  return on.evaluate(() => {
    const it = document.querySelector('.fm-dialog') ?? document.querySelector('.fl-page');
    const box = it.getBoundingClientRect();
    const cells = [...it.querySelector('.fl-grid').children];
    const seen = (e) => !!e && e.getBoundingClientRect().top >= -1 && e.getBoundingClientRect().bottom <= window.innerHeight + 1;
    return {
      in: it.matches('.fm-dialog') ? 'dialog' : 'page',
      width: Math.round(box.width),
      height: Math.round(box.height),
      columns: new Set(cells.map((c) => Math.round(c.getBoundingClientRect().left))).size,
      spare: Math.round(it.querySelector('.fm-actions, .fl-bar').getBoundingClientRect().top - cells.at(-1).getBoundingClientRect().bottom),
      ends: seen(it.querySelector('.neuron-modal__title, .lab-page__title')) && seen(it.querySelector('.fm-actions, .fl-bar')),
      sideways: document.documentElement.scrollWidth > window.innerWidth
        || [...it.querySelectorAll('.neuron-modal__body, .fl-section, .fl-cell')].some((e) => e.scrollWidth > e.clientWidth + 1),
    };
  });
};
const says = (f) => JSON.stringify(f);
const group = (name, within = page) => within.getByRole('group', { name, exact: true });
const create = page.getByRole('button', { name: /^Create |^Subscribe$/ });
/** Leaves a form, whatever was typed into it. */
const discard = async () => {
  await button('Cancel').click();
  await button('Discard changes').click().catch(() => {});
};

const SHORT = ['completionDate', 'contentType', 'creationDate', 'errorLog', 'path', 'status', 'url']; // the import job

try {
  await section('what a form is shown in', async () => {
    const LISTS = ['prodSpecCharValueUseItems', 'pricingLogicAlgorithmItems', 'taxItems', 'bundledPopRelationshipItems', 'popRelationshipItems', 'policyItems', 'productOfferingTermItems', 'placeItems', 'externalIdentifierItems'];
    await wear({
      importJob: { form: { hidden: SHORT.slice(0, 3) } }, // four are left
      productOfferingPrice: { form: { hidden: LISTS } }, // fourteen inputs, those of its objects among them
    }, '/import-job/new');
    const expected = [
      ['/import-job/new', 'four short inputs', { in: 'dialog', width: 520, columns: 1 }],
      ['/export-job/new', 'eight', { in: 'dialog', width: 760, columns: 2 }],
      ['/hub/new', 'two, one of them a long text', { in: 'dialog', width: 760, columns: 1 }],
      ['/product-offering-price/new', 'fourteen', { in: 'dialog', width: 1040, columns: 3 }],
      ['/product-catalog/new', 'a flat list', { in: 'dialog', width: 1040, columns: 3 }],
      ['/product-offering/new', 'lists in lists', { in: 'page', columns: 3 }],
      ['/product-specification/new', 'ten lists', { in: 'page', columns: 3 }],
    ];
    for (const [route, what, wanted] of expected) {
      await page.goto(`${BASE}${route}`);
      const form = await formOn();
      check(`${what}: ${wanted.in} ${wanted.width ?? ''}`, Object.entries(wanted).every(([k, v]) => form[k] === v) && form.ends && !form.sideways && (form.in === 'page' || form.spare < 48), says(form));
      await shot(`container-${route.split('/')[1]}`);
    }
    const headings = await page.locator('.fl-page h2').allInnerTexts();
    check('a page has its sections: what is general, then every object and every list', headings[0] === 'General' && headings.length === 12 && headings.some((h) => h.startsWith('Valid for')), headings.join(' | '));

    for (const [width, height, device] of [[768, 1024, {}], [390, 844, { hasTouch: true, isMobile: true }]]) {
      const other = await newVisitor({ viewport: { width, height }, ...device });
      const wrong = [];
      for (const [route, , wanted] of expected) {
        await other.goto(`${BASE}${route}`);
        const form = await formOn(other);
        const fits = form.in === wanted.in && form.ends && !form.sideways
          && (width === 390 ? form.columns === 1 && (form.in === 'page' || (form.width === 390 && form.height === 844)) : form.columns <= 2 && form.width <= 736);
        if (!fits) wrong.push(`${route} ${says(form)}`);
        if (form.in === 'dialog') {
          // the middle scrolls, the title and the buttons stay
          await other.locator('.neuron-modal__body').evaluate((e) => e.scrollTo(0, e.scrollHeight));
          if (!(await formOn(other)).ends) wrong.push(`${route}: the ends scroll away`);
        }
      }
      check(`${width} px: ${width === 390 ? 'a dialog fills the screen, everything in one column' : 'as wide as there is room for'}`, wrong.length === 0, wrong.join(' | '));
      await other.context().close();
    }

    // an update schema with three of the attributes
    await rewrite(CATALOG, [["'lifecycleStatus',\n        'description',\n        'validFor',\n        'relatedPartyItems',\n        'categoryItems',\n", "'lifecycleStatus',\n"]]);
    const { id } = await make('/productCatalog', { '@type': 'ProductCatalog', name: `${TAG} Small` });
    await wear({}, `/product-catalog/${id}/edit`);
    const less = await formOn();
    check('editing goes by the fields it has: three of a catalog fit a small dialog', less.width === 520 && less.columns === 1, says(less));
    await rewrite(CATALOG, []);
  });

  await section('what the layout says', async () => {
    await wear({ importJob: { form: { size: 'lg' } }, exportJob: { form: { mode: 'page' } }, productOffering: { form: { mode: 'dialog', size: 'auto' } } }, '/import-job/new');
    const sized = await formOn();
    check('a size of its own', sized.width === 1040 && sized.columns === 3, says(sized));
    await page.goto(`${BASE}/export-job/new`);
    const small = await formOn();
    check('a page for a small form, with one section', small.in === 'page' && (await page.locator('.fl-page h2').allInnerTexts()).join() === 'General', says(small));
    await page.goto(`${BASE}/product-offering/new`);
    const large = await formOn();
    check('a dialog for a large one: as large as they come', large.in === 'dialog' && large.width === 1040 && large.ends && !large.sideways, says(large));
    await wear({ importJob: { form: { mode: 'dialog' } } }, '/import-job/new');
    await dialog.waitFor();
    check('mode: dialog alone is the dialog of the template', await dialog.evaluate((e) => e.matches('.fm-dialog--narrow:not(.fm-dialog--fit)') && Math.round(e.getBoundingClientRect().width) === 520 && !e.querySelector('.fl-form')));
    await wear({ importJob: { form: { navigation: 'steps', sections: [{ key: 'a', title: 'First', fields: ['url'] }, { key: 'b', title: 'Second', fields: ['path'] }], hidden: SHORT.slice(0, 4).concat('status') } } }, '/import-job/new');
    const steps = await formOn();
    check('steps come on a page, which has a way on', steps.in === 'page' && await button('Next').count() === 1, says(steps));
  });

  await section('a dialog that grows', async () => {
    const when = (field) => ({ showWhen: { field, filled: true } });
    const pages = {
      importJob: {
        form: {
          sections: [
            { key: 'job', title: 'Job', fields: ['url', 'path', ...['contentType', 'errorLog', 'status'].map((field) => ({ field, span: 6, ...when('url') }))] },
            { key: 'dates', title: 'Dates', ...when('path'), fields: ['completionDate', 'creationDate'] },
          ],
        },
      },
    };
    await wear(pages, '/import-job/new');
    const small = await formOn();
    check('what a condition hides does not count', small.width === 520, says(small));
    const url = page.getByLabel('URL', { exact: true });
    await url.fill('https://example.com/a.json');
    const moving = await dialog.evaluate((e) => e.getAnimations().length);
    const grown = await formOn();
    check('five inputs: it grows, with a little movement', moving > 0 && grown.width === 760 && grown.height >= small.height, `${moving} ${says(grown)}`);
    check('…and the cursor stays where it is', await url.evaluate((e) => e === document.activeElement));
    await page.getByLabel('Path', { exact: true }).fill('/tmp');
    const taller = await formOn();
    check('a section more: higher', taller.width === 760 && taller.height > grown.height, says(taller));
    await page.getByLabel('Path', { exact: true }).fill('');
    await url.fill('');
    const again = await formOn();
    check('it never gets smaller while it is open', again.width === taller.width && again.height === taller.height && again.columns === 1, says(again));
    await discard();
    await page.goto(`${BASE}/import-job/new`);
    check('…and starts small the next time', (await formOn()).width === 520);

    await page.goto(`${BASE}/product-catalog/new`);
    const before = await formOn();
    const add = button('Add category');
    for (let i = 0; i < 4; i += 1) {
      await add.click();
      await page.getByRole('listbox').waitFor(); // the list of the new entry opens by itself, and would be in the way
      await page.keyboard.press('Escape');
    }
    const entries = await formOn();
    check('entries make it higher, up to what the window has; then its middle scrolls', entries.height > before.height && entries.height <= 900 - 48 && entries.ends
      && await page.locator('.neuron-modal__body').evaluate((e) => e.scrollHeight > e.clientHeight), says(entries));
    for (let i = 4; i > 0; i -= 1) await button(`Remove category ${i}`).click();
    check('…which stays that high without them', (await formOn()).height === entries.height, says(await formOn()));
    await discard();

    const still = await newVisitor({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await still.goto(`${BASE}/import-job/new`);
    await still.locator('.fm-dialog').waitFor();
    const opening = await still.locator('.fm-dialog').evaluate((e) => e.getAnimations().length);
    await still.getByLabel('URL', { exact: true }).fill('https://example.com');
    check('whoever wants no movement gets none', opening === 0 && await still.locator('.fm-dialog').evaluate((e) => e.getAnimations().length === 0 && Math.round(e.getBoundingClientRect().width) === 760), opening);
    await still.context().close();
  });

  await section('what opens in a dialog', async () => {
    await wear({ exportJob: { form: { hidden: ['completionDate', 'creationDate', 'errorLog', 'path', 'query'] } } }, '/export-job/new');
    await formOn();
    const status = group('Status').locator('button').first();
    const height = (await dialog.boundingBox()).height;
    await status.click();
    const [menu, frame] = [await page.getByRole('listbox').boundingBox(), await dialog.boundingBox()];
    check('a list hangs over the edge of a small dialog, which stays as it is', menu.height > 100 && frame.height === height && menu.y + menu.height <= 900, `${says(menu)} ${says(frame)}`);
    await shot('list-over-the-edge');
    await page.keyboard.press('Escape');
    check('Escape closes the list, not the form', await page.getByRole('listbox').count() === 0 && await dialog.count() === 1);
    await discard();

    await wear({}, '/export-job/new');
    await formOn();
    await page.setViewportSize({ width: 1440, height: 560 });
    await status.click();
    const above = await page.getByRole('listbox').boundingBox();
    const field = await status.boundingBox();
    check('it opens upwards where there is no room below', above.y + above.height <= field.y && above.y >= 0, `${says(above)} ${says(field)}`);
    await page.getByRole('option', { name: 'Running', exact: true }).click();
    check('…and can be chosen from there', (await status.innerText()).includes('Running'));
    await page.setViewportSize({ width: 1440, height: 380 });
    const low = await formOn();
    check('a window that becomes too low: the middle scrolls, the ends stay', low.height === 380 - 48 && low.ends && await dialog.getAttribute('data-scrolls') === '', says(low));
    await page.setViewportSize({ width: 1440, height: 900 });
    await discard();
  });

  await section('a page over its list', async () => {
    for (let i = 1; i <= 12; i += 1) await make('/productOffering', { '@type': 'ProductOffering', name: `${TAG} Row ${String(i).padStart(2, '0')}` });
    await wear({}, `/product-offering?q=${encodeURIComponent(TAG)}&size=25`);
    await list(`/product-offering?q=${encodeURIComponent(TAG)}&size=25`);
    const opener = page.getByRole('button', { name: `Actions for ${TAG} Row 02` });
    await opener.scrollIntoViewIfNeeded();
    const [at, back] = [await page.evaluate(() => window.scrollY), page.url()];
    await opener.click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const form = page.locator('.fl-page .fl-form');
    await form.waitFor();
    const top = await page.evaluate(() => window.scrollY);
    check('it starts at its top, and nothing else is on screen', at > 0 && top === 0 && await page.locator('.lt').isHidden()
      && await page.getByRole('heading', { level: 1 }).count() === 1 && /\/edit$/.test(page.url()), `${at} ${top} ${await page.locator('.lt').isHidden()} ${await page.getByRole('heading', { level: 1 }).allInnerTexts()} ${page.url()}`);
    check('…with the focus on its title', await page.evaluate(() => document.activeElement?.tagName) === 'H1');
    await page.reload();
    await form.waitFor();
    const name = page.getByLabel('Name', { exact: true });
    check('a refresh opens it again, filled in', await name.inputValue() === `${TAG} Row 02`);
    await button('Cancel').click();
    await page.locator('.lt-table tbody tr').first().waitFor();
    check('Cancel leads back to the list', page.url() === back, page.url());

    await opener.click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await form.waitFor();
    await name.fill(`${TAG} Row two`);
    await page.goBack().catch(() => {});
    await page.getByText('Discard your changes?').waitFor();
    check('what is not saved is asked about', await form.count() === 1);
    await button('Keep editing').click();
    await requestOf('PATCH', () => save.click());
    await page.getByRole('cell', { name: `${TAG} Row two`, exact: true }).waitFor();
    check('saving leads back to where one was, and the list has the change', page.url() === back && Math.abs(await page.evaluate(() => window.scrollY) - at) < 80, `${at} ${await page.evaluate(() => window.scrollY)}`);

    await openRecord('/product-offering', `${TAG} Row 01`);
    await button('Edit').click();
    await form.waitFor();
    check('a record is edited on a page as well', await page.locator('.dt-tabs').isHidden() && await page.getByRole('heading', { level: 1 }).count() === 1);
    await button('Cancel').click();
    await page.locator('.dt-tabs').waitFor();
    check('…and is there again, with the focus on the button that opened it', await button('Edit').evaluate((e) => e === document.activeElement));
  });

  const CLOCKS = [
    ["kind: 'text',\n        name: 'catalogType'", "kind: 'time',\n        name: 'catalogType'"],
    ["kind: 'text',\n        name: 'lifecycleStatus'", "kind: 'date',\n        dayOnly: true,\n        name: 'lifecycleStatus'"],
    ["{ kind: 'date', name: 'startDateTime'", "{ kind: 'datetime', name: 'startDateTime'"],
    ["kind: 'date',\n            name: 'endDateTime'", "kind: 'datetime',\n            name: 'endDateTime'"],
  ];
  /** The product catalog with an hour, a day and two points in time. */
  const withClocks = async () => {
    const text = originals.get(CATALOG);
    // the printer puts a short field on one line
    const known = CLOCKS.map(([from, to]) => (text.includes(from) ? [from, to] : [from.replace(/\n\s+/g, ' ').replace(/^kind/, '{ kind'), to.replace(/\n\s+/g, ' ').replace(/^kind/, '{ kind')]));
    await rewrite(CATALOG, known);
    const names = JSON.parse(originals.get(NAMES));
    Object.assign(names.pages.productCatalog.inputs, { catalogType: 'time', lifecycleStatus: 'date', 'validFor.startDateTime': 'datetime', 'validFor.endDateTime': 'datetime' });
    fs.writeFileSync(NAMES, `${JSON.stringify(names, null, 2)}\n`);
  };
  const LABELS = {
    catalogType: { label: 'Opens' }, lifecycleStatus: { label: 'Checked on' }, 'validFor.startDateTime': { label: 'From' }, 'validFor.endDateTime': { label: 'Until' },
  };
  /** Picks a day of the month on screen in the date field of this name. */
  const pickDay = async (name, day, on = page) => {
    await group(name, on).locator('button[aria-haspopup="dialog"]').click();
    await on.locator('.neuron-datepicker-day:not(.neuron-datepicker-day--muted)', { hasText: new RegExp(`^${day}$`) }).click();
  };

  await section('days and hours', async () => {
    await withClocks();
    await wear({ productCatalog: { form: { controls: LABELS } } }, '/product-catalog/new');
    const opens = page.getByRole('combobox', { name: 'Opens' });
    await opens.waitFor();
    await page.getByLabel('Name', { exact: true }).fill(`${TAG} Clock`);
    const typed = {};
    for (const text of ['0630', '6', '6.45', '23:59']) {
      await opens.fill('');
      await opens.pressSequentially(text);
      await opens.press('Tab');
      typed[text] = await opens.inputValue();
    }
    check('an hour however it is typed', JSON.stringify(typed) === JSON.stringify({ 6: '06:00', '0630': '06:30', '6.45': '06:45', '23:59': '23:59' }), JSON.stringify(typed));
    await opens.fill('25:00');
    await create.click();
    await page.getByText('Enter a time, e.g. 06:00.').waitFor();
    check('one that there is not is told', await opens.getAttribute('aria-invalid') === 'true');
    await opens.fill('');
    await opens.click();
    const hours = page.getByRole('listbox', { name: 'Opens' });
    await hours.waitFor();
    check('the list has every half hour', await hours.getByRole('option').count() === 48);
    await shot('hours');
    await page.keyboard.type('07');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const on = await page.locator(`[id="${await opens.getAttribute('aria-activedescendant')}"]`).innerText();
    await page.keyboard.press('Enter');
    check('…reached by the arrow keys; Enter picks, and does not send the form', await opens.inputValue() === on && await hours.count() === 0 && await dialog.count() === 1, on);
    await opens.click();
    await page.getByRole('option', { name: '08:30', exact: true }).click();
    await opens.press('ArrowDown');
    await page.keyboard.press('Escape');
    check('Escape only closes the list', await opens.inputValue() === '08:30' && await hours.count() === 0 && await dialog.count() === 1);

    await pickDay('Valid for from: day', 10);
    await create.click();
    await page.getByText('Enter the time as well, e.g. 06:00.').waitFor();
    check('a day without an hour is only half a point in time', true);
    await page.getByRole('combobox', { name: 'Valid for from: time' }).fill('0600');
    await pickDay('Valid for until: day', 10);
    await page.getByRole('combobox', { name: 'Valid for until: time' }).fill('0530');
    await page.getByText('This can’t come before “From”.').waitFor();
    check('an end before the start, on the same day', true);
    await shot('moments');
    await page.getByRole('combobox', { name: 'Valid for until: time' }).fill('1830');
    await page.getByText('This can’t come before “From”.').waitFor({ state: 'detached' });
    await pickDay('Checked on', 5);
    const body = await requestOf('POST', () => create.click());
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    check('sent: the hour and the day as they are, points in time by the clock of the user', body.catalogType === '08:30' && body.lifecycleStatus === `${month}-05`
      && body.validFor.startDateTime === new Date(now.getFullYear(), now.getMonth(), 10, 6).toISOString() && body.validFor.endDateTime === new Date(now.getFullYear(), now.getMonth(), 10, 18, 30).toISOString(), JSON.stringify(body));
    await toast.waitFor();
    await adopt('/productCatalog', `${TAG} Clock`);

    // written by somebody else, in another zone and with seconds the form does not show
    const kept = await make('/productCatalog', { '@type': 'ProductCatalog', name: `${TAG} Kept`, catalogType: '06:00', lifecycleStatus: '2026-01-31', validFor: { startDateTime: '2026-01-31T23:30:45+07:00', endDateTime: '2026-02-28T23:30:45+07:00' } });
    for (const timezoneId of ['Asia/Jakarta', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
      const abroad = await newVisitor({ viewport: { width: 1440, height: 900 }, timezoneId });
      await abroad.goto(`${BASE}/product-catalog/${kept.id}/edit`);
      await group('Checked on', abroad).waitFor();
      const day = await group('Checked on', abroad).getByRole('button').first().innerText();
      const start = `${await group('Valid for from: day', abroad).getByRole('button').first().innerText()} ${await abroad.getByRole('combobox', { name: 'Valid for from: time' }).inputValue()}`;
      const here = new Intl.DateTimeFormat('en-US', { timeZone: timezoneId, month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date('2026-01-31T16:30:45Z')).replace(/, (\d\d:\d\d)$/, ' $1');
      check(`${timezoneId}: the day is the same day, a point in time is told by the clock there`, day === 'Jan 31, 2026' && start === here, `${day} | ${start} | ${here}`);
      await abroad.getByLabel('Description').fill(`Seen from ${timezoneId}`);
      const [patch] = await Promise.all([abroad.waitForRequest((r) => r.method() === 'PATCH'), abroad.getByRole('button', { name: 'Save changes' }).click()]);
      check('…and what nobody touched is not sent', Object.keys(patch.postDataJSON()).filter((k) => k !== 'lastUpdate').join() === 'description', patch.postData());
      await abroad.context().close();
    }
    await page.goto(`${BASE}/product-catalog/${kept.id}/edit`);
    await pickDay('Valid for until: day', 20);
    const moved = await requestOf('PATCH', () => save.click());
    check('one end moved: the other goes back with its seconds', moved.validFor.startDateTime === '2026-01-31T23:30:45+07:00' && moved.validFor.endDateTime !== kept.validFor.endDateTime, JSON.stringify(moved));
    await toast.waitFor();
  });

  await section('limits and starting values of days and hours', async () => {
    await withClocks();
    await wear({ productCatalog: { form: {
      controls: { ...LABELS, catalogType: { label: 'Opens', default: 'now' }, lifecycleStatus: { label: 'Checked on', default: 'today' }, validFor: { default: { startDateTime: 'now' } } },
      rules: { catalogType: { min: '06:00', max: '18:00' }, 'validFor.startDateTime': { min: 'today' }, 'validFor.endDateTime': { max: '2030-12-31T12:00' }, lifecycleStatus: { max: 'today' } },
    } } }, '/product-catalog/new');
    const opens = page.getByRole('combobox', { name: 'Opens' });
    await opens.waitFor();
    const now = new Date();
    const minutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
    const age = (text) => Math.abs(now.getHours() * 60 + now.getMinutes() - minutes(text)) % 1438;
    check('it starts now, today', age(await opens.inputValue()) < 2 && age(await page.getByRole('combobox', { name: 'Valid for from: time' }).inputValue()) < 2
      && (await group('Checked on').getByRole('button').first().innerText()).includes(String(now.getDate())), await opens.inputValue());
    await opens.fill('');
    await opens.pressSequentially('0530');
    await page.getByText('Choose 06:00 or later.').waitFor();
    await opens.fill('19:00');
    await page.getByText('Choose 18:00 or earlier.').waitFor();
    check('an hour within its limits, told as soon as it is one', true);
    await opens.press('Tab');
    await opens.click();
    const hours = await page.getByRole('option').allInnerTexts();
    check('…and the list only has those', hours[0] === '06:00' && hours.at(-1) === '18:00', hours.join());
    await page.getByRole('option', { name: '12:00', exact: true }).click();
    await group('Valid for from: day').locator('button[aria-haspopup="dialog"]').click();
    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.locator('.neuron-datepicker-day:not(.neuron-datepicker-day--muted)', { hasText: /^15$/ }).click();
    await page.getByText('Choose today or later.').waitFor();
    check('a point in time from today on', true);
    await discard();
  });

  await section('a scale', async () => {
    const pages = (rules) => ({ productOfferingPrice: { form: {
      sections: [{ key: 'price', title: 'Price', fields: ['name', 'lifecycleStatus', 'priceType', 'recurringChargePeriodLength'] }],
      hidden: ['recurringChargePeriodType', 'percentage', 'description', 'isBundle', 'validFor', 'unitOfMeasure', 'price', 'prodSpecCharValueUseItems', 'pricingLogicAlgorithmItems', 'taxItems', 'bundledPopRelationshipItems', 'popRelationshipItems', 'policyItems', 'productOfferingTermItems', 'placeItems', 'externalIdentifierItems'],
      controls: { recurringChargePeriodLength: { label: 'How good is it', control: 'rating', hint: '1 is bad, 5 is good.' }, lifecycleStatus: { default: 'Active' }, priceType: { default: 'recurring' } },
      rules: { recurringChargePeriodLength: rules },
    } } });
    await wear(pages({ min: 1, max: 5, required: true }), '/product-offering-price/new');
    const scale = page.getByRole('radiogroup', { name: 'How good is it' });
    await scale.waitFor();
    check('every step is in sight', (await scale.getByRole('radio').count()) === 5 && (await formOn()).width === 520);
    await page.getByLabel('Name', { exact: true }).fill(`${TAG} Rated`);
    await create.click();
    await page.getByText('1 field needs attention').waitFor();
    check('one has to be picked', await scale.getAttribute('aria-invalid') === 'true');
    await scale.getByRole('radio', { name: '2', exact: true }).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const chosen = scale.locator('label', { has: page.locator(':checked') });
    check('the arrow keys go up and down; the one chosen has a tick, not only a colour', (await chosen.innerText()).trim() === '4' && await chosen.locator('svg').count() === 1);
    await shot('scale');
    const body = await requestOf('POST', () => create.click());
    check('sent as a number', body.recurringChargePeriodLength === 4, JSON.stringify(body));
    await toast.waitFor();
    await adopt('/productOfferingPrice', `${TAG} Rated`);
  });

  await section('lists of choices', async () => {
    // without the hours: they are inputs as well
    fs.writeFileSync(NAMES, originals.get(NAMES));
    await rewrite(CATALOG, []);
    const shelves = [];
    for (const name of ['North', 'South', 'West']) shelves.push(await make('/category', { '@type': 'Category', name: `${TAG} ${name}` }));
    const pages = (control) => ({ productCatalog: { form: { hidden: ['relatedPartyItems'], controls: { categoryItems: { control, label: 'Shelves', hint: 'Where it is found.' } }, rules: { categoryItems: { required: true, max: 3 } } } } });
    await wear(pages('multi-select'), '/product-catalog/new');
    await dialog.waitFor();
    check('a list of choices is one input, not a list', (await formOn()).width === 760, says(await formOn()));
    await page.getByLabel('Name', { exact: true }).fill(`${TAG} Chosen`);
    await create.click();
    await page.getByText('Choose at least 1.').waitFor();
    const box = page.getByRole('combobox', { name: /^Shelves/ });
    const pickShelf = async (name) => {
      await box.click();
      await box.fill(`${TAG} ${name}`);
      await page.getByRole('option', { name: new RegExp(`${TAG} ${name}`) }).click();
    };
    await pickShelf('South');
    check('picked: the message goes, the field is ready for the next', await page.getByText('Choose at least 1.').count() === 0 && await box.evaluate((e) => e === document.activeElement) && await box.inputValue() === '');
    await box.fill(TAG);
    const held = page.getByRole('option', { name: new RegExp(`${TAG} South`) });
    await held.waitFor();
    check('…and cannot be picked twice', (await held.innerText()).includes('Already added'));
    await pickShelf('North');
    await shot('several-chosen');
    const chosen = page.getByRole('list', { name: 'Shelves: chosen' }).getByRole('listitem');
    check('what is chosen is there by its name', (await chosen.allInnerTexts()).map((t) => t.trim()).join() === `${TAG} South,${TAG} North`, (await chosen.allInnerTexts()).join());
    await pickShelf('West');
    await page.getByText('No more than 3 can be added.').waitFor();
    check('no more than the limit; the list is gone', await box.isDisabled() && await page.getByRole('listbox').count() === 0);
    await button(`Remove ${TAG} South`).click();
    check('taking one away keeps the keyboard in place', await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, `Remove ${TAG} North`).then(() => true, () => false));
    const body = await requestOf('POST', () => create.click());
    check('sent like entries that were added one by one', JSON.stringify(body.category) === JSON.stringify([shelves[0], shelves[2]].map(({ id, name }) => ({ id, name, '@type': 'CategoryRef', '@referredType': 'Category' }))), JSON.stringify(body.category));
    await toast.waitFor();
    const [made] = await adopt('/productCatalog', `${TAG} Chosen`);

    // what the form does not show of an entry stays with it
    await api('PATCH', `/productCatalog/${made.id}`, { category: made.category.map((c) => ({ ...c, version: '2.0' })) });
    await page.goto(`${BASE}/product-catalog/${made.id}/edit`);
    await button(`Remove ${TAG} North`).click();
    await pickShelf('South');
    const patch = await requestOf('PATCH', () => save.click());
    check('on edit the ones that stay keep all they had', patch.category.length === 2 && patch.category[0].version === '2.0' && patch.category[1].id === shelves[1].id && !patch.category[1].version, JSON.stringify(patch));
    await toast.waitFor();

    await wear(pages('checkboxes'), `/product-catalog/${made.id}/edit`);
    const boxes = group('Shelves (required)');
    await boxes.getByRole('checkbox', { name: `${TAG} North` }).waitFor(); // one the record does not have
    const ticked = async () => (await boxes.locator('label', { has: page.locator(':checked') }).allInnerTexts()).map((t) => t.trim()).sort().join();
    check('as checkboxes: all in sight, with those of the record ticked', await boxes.getByRole('checkbox').count() >= 8 && await ticked() === `${TAG} South,${TAG} West`, await ticked());
    await shot('checkboxes');
    await boxes.getByRole('checkbox', { name: `${TAG} West` }).focus();
    await page.keyboard.press('Space');
    const fewer = await requestOf('PATCH', () => save.click());
    check('a box is taken back with the keyboard', fewer.category.map((c) => c.id).join() === shelves[1].id, JSON.stringify(fewer));
    await toast.waitFor();
  });

  await section('options out of another list', async () => {
    const sections = [
      { key: 'main', title: 'Main', fields: ['name', 'lifecycleStatus'] },
      { key: 'lists', title: 'Lists', fields: ['productSpecCharacteristicItems', 'externalIdentifierItems'] },
    ];
    await wear({ productSpecification: { form: {
      sections,
      controls: { 'externalIdentifierItems.owner': { label: 'About', optionsFrom: { list: 'productSpecCharacteristicItems', value: 'name', label: 'description' } } },
    } } }, '/product-specification/new');
    await page.locator('.fl-form').waitFor();
    await page.getByLabel('Name', { exact: true }).fill(`${TAG} Linked`);
    await page.getByLabel('Lifecycle status').fill('Active');
    for (const [i, [code, label]] of [['color', 'Its colour'], ['size', 'Its size']].entries()) {
      await page.getByRole('button', { name: /^Add product spec characteristic$/i }).click();
      await page.getByLabel(`Name ${i + 1}`, { exact: true }).fill(code);
      await page.getByLabel(`Description ${i + 1}`, { exact: true }).fill(label);
    }
    await button('Add external identifier').click();
    const entry = group('External identifier 1');
    for (const field of await entry.getByRole('textbox').all()) await field.fill('x');
    const about = entry.getByRole('group', { name: /^About 1/ });
    await about.locator('button').first().click();
    check('the entries of the other list, by their names', (await page.getByRole('option').allInnerTexts()).map((t) => t.trim()).join() === 'Its colour,Its size', (await page.getByRole('option').allInnerTexts()).join());
    await page.getByRole('option', { name: 'Its size', exact: true }).click();
    await page.getByLabel('Description 2', { exact: true }).fill('How large it is');
    check('another name there is another name here; it is still the one that was chosen', (await about.innerText()).includes('How large it is'), await about.innerText());
    await button('Remove product spec characteristic 2').click();
    await page.getByText('What was chosen here is no longer in the list. Choose again.').waitFor();
    check('an entry that is gone shows at once', (await about.innerText()).includes('size'));
    await about.scrollIntoViewIfNeeded();
    await shot('entry-gone');
    await create.click();
    await page.getByText('1 field needs attention').waitFor();
    check('…and is not saved like that', true);
    await about.locator('button').first().click();
    await page.getByRole('option', { name: 'Its colour', exact: true }).click();
    const body = await requestOf('POST', () => create.click());
    check('sent: what the entry is known by', body.externalIdentifier[0].owner === 'color', JSON.stringify(body.externalIdentifier));
    await toast.waitFor();
    await adopt('/productSpecification', `${TAG} Linked`);
  });

  await section('with a finger', async () => {
    await withClocks();
    const phone = await newVisitor({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await wear({
      productCatalog: { form: { controls: { ...LABELS, categoryItems: { control: 'checkboxes' } } } },
      productOfferingPrice: { form: {
        sections: [{ key: 'price', title: 'Price', fields: ['name', 'priceType', 'recurringChargePeriodType', 'recurringChargePeriodLength', 'isBundle'] }],
        controls: { recurringChargePeriodLength: { control: 'rating' }, priceType: { control: 'segmented', options: ['one', 'two'] }, recurringChargePeriodType: { control: 'radio', options: ['day', 'month'], default: 'day' } },
        rules: { recurringChargePeriodLength: { min: 0, max: 10 } },
      } },
    }, '/product-catalog/new', { on: phone });
    /** The controls a finger can miss: how far off its middle does it still hit each of them? */
    const tooSmall = (within = '.fm-dialog, .fl-page') => phone.evaluate((area) => {
      const reach = (e, dx, dy) => {
        const box = e.getBoundingClientRect();
        const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
        const hit = (d) => { const t = document.elementFromPoint(x + dx * d, y + dy * d); return !!t && (e === t || e.contains(t)); };
        let d = 0;
        while (d < 22 && hit(d + 1)) d += 1;
        return d;
      };
      return [...document.querySelector(area).querySelectorAll('button, input, [role=option]')].flatMap((control) => {
        if (!control.checkVisibility() || control.disabled || control.matches('.neuron-datepicker-text-input, .neuron-datepicker-day--muted')) return [];
        const e = control.closest('label') ?? control; // the words beside a box work like the box
        e.scrollIntoView({ block: 'center', inline: 'center' });
        const [w, h] = [reach(e, -1, 0) + reach(e, 1, 0), reach(e, 0, -1) + reach(e, 0, 1)];
        // a day of the calendar has its column: seven of them on 390 px
        return w >= (e.matches('.neuron-datepicker-day') ? 40 : 42) && h >= 42 ? [] : [`${(e.getAttribute('aria-label') ?? e.textContent).trim().slice(0, 40) || e.className} ${w}×${h}`];
      });
    }, within);
    await phone.locator('.fm-dialog').waitFor();
    await phone.getByRole('button', { name: 'Add related party' }).click();
    const small = [...await tooSmall()];
    await group('Checked on', phone).getByRole('button').first().click();
    await phone.locator('.neuron-datepicker-day').first().waitFor();
    small.push(...await tooSmall('.neuron-datepicker-dropdown'));
    check('a calendar fits on the phone', await phone.locator('.neuron-datepicker-dropdown').evaluate((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= window.innerWidth; }));
    await phone.goto(`${BASE}/product-offering-price/new`);
    await phone.getByRole('radiogroup', { name: /length/i }).waitFor();
    small.push(...await tooSmall());
    check('everything in a form is large enough to be touched', small.length === 0, [...new Set(small)].join(' | '));
    check('…and a field does not make the page zoom in', await phone.locator('.fl-page input, .fm-dialog input').evaluateAll((all) => all.every((e) => e.type !== 'text' || parseFloat(getComputedStyle(e).fontSize) >= 16)));
    await phone.context().close();
  });

  await section('in Indonesian', async () => {
    await withClocks();
    await rewrite(ENV, [["= 'en';", "= 'id';"]]);
    await wear({ productCatalog: { form: { controls: LABELS } } }, '/product-catalog/new');
    await page.getByRole('button', { name: 'Batal' }).waitFor();
    await page.getByRole('button', { name: /^Create / }).click();
    await page.getByText('isian perlu diperiksa').waitFor();
    await group('Checked on').getByRole('button').first().click();
    const calendar = await page.locator('.neuron-datepicker-dropdown').innerText();
    const month = new Intl.DateTimeFormat('id-ID', { month: 'long' }).format(new Date());
    check('the calendar too', ['Hari Ini', 'Sen', 'Min', month].every((t) => calendar.includes(t)), calendar.replace(/\s+/g, ' ').slice(0, 120));
    await shot('indonesian-form');
    await page.keyboard.press('Escape');
    await page.goto(`${BASE}/product-offering`);
    await page.locator('.lt-table[aria-busy="false"] tbody tr').first().waitFor();
    const text = await page.locator('main').innerText();
    check('a list, its dates and what is under it', ['Urutkan', 'Muat ulang', 'Baris per halaman', 'Berikutnya', ' dari '].every((t) => text.includes(t)) && /\d{1,2} (Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agu|Sep|Okt|Nov|Des) \d{4}, \d{2}\.\d{2}/.test(text), text.replace(/\s+/g, ' ').slice(0, 300));
    await shot('indonesian-list');
  });
} finally {
  for (const [file, text] of originals) fs.writeFileSync(file, text);
  await finish();
}
