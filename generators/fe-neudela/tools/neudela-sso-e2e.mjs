#!/usr/bin/env node
/**
 * E2E of a built app behind a gateway that signs people in (ssoGateway.mjs), against the Go service with
 * AUTH_MODE=jwt and roles: who sees what, what is refused anyway, and a session that ends halfway.
 * Started by neudela-go-live.mjs --sso.
 *
 *   node fe-neudela/tools/neudela-sso-e2e.mjs <gateway url>      E2E_COOKIE = the session of the test itself
 */
import { API, BASE, TAG, adopt, button, calls, check, finish, list, make, openRecord, page, section, shot, toast } from './e2eKit.mjs';
import { USERS } from './ssoGateway.mjs';

const menu = page.getByRole('navigation', { name: 'Main' });
const rowActions = page.getByRole('button', { name: /^Actions for/ });
const signIn = (user) => page.goto(`${BASE}/login?as=${user}`);
const ended = page.getByRole('dialog', { name: 'Your session has ended' });
/** A request made with the user's session, past the buttons of the app. */
const direct = (method, route, body) => page.evaluate(async ([url, m, b]) => (await fetch(url, { method: m, headers: { 'Content-Type': 'application/json' }, body: b })).status, [`${API}${route}`, method, body && JSON.stringify(body)]);

const shelf = await make('/category', { '@type': 'Category', name: `${TAG} Shelf` });

try {
  await section('without a session', async () => {
    await page.goto(`${BASE}/category`);
    check('the gateway asks to sign in first', page.url() === `${BASE}/login`, page.url());
  });

  await section('somebody who may only read', async () => {
    await signIn('ana');
    await menu.getByRole('link', { name: 'Categories' }).waitFor();
    check('sees who they are signed in as', await page.locator('.lab-account__name').textContent() === USERS.ana.name);
    check('…and the way out', await page.getByRole('link', { name: 'Sign out' }).getAttribute('href') === '/oauth2/sign_out');
    await page.locator('.hm-metric').first().waitFor();
    check('the Overview offers nothing to create', await page.locator('.hm-link[href$="/new"]').count() === 0);
    await list('/category');
    check('a list has no button to create', await button('New Category').count() === 0);
    await rowActions.first().click();
    const offered = await page.getByRole('menuitem').allTextContents();
    check('…and its rows can only be opened', offered.join() === 'View details', offered.join());
    await shot('sso-reader');
    await openRecord('/category', shelf.name);
    check('a record opens, without Edit', await button('Edit').count() === 0);
    await page.goto(`${BASE}/category/new`);
    await page.waitForURL(`${BASE}/category`);
    check('the address of the form leads back to the list', true);
    const refused = [await direct('POST', '/category', { '@type': 'Category', name: `${TAG} no` }), await direct('PATCH', `/category/${shelf.id}`, { name: 'no' }), await direct('DELETE', `/category/${shelf.id}`)];
    check('the service refuses it all the same', refused.every((s) => s === 403), refused.join());
    check('no request carries a key or token the browser knows of', calls.every((r) => !r.headers()['x-api-key'] && !r.headers().authorization));
  });

  await section('somebody without a role', async () => {
    await signIn('tamu');
    await page.locator('.lab-account__name').waitFor();
    check('the menu has only the Overview and the page about the API', (await menu.getByRole('link').allTextContents()).join() === 'Overview,About this API', (await menu.getByRole('link').allTextContents()).join());
    await page.goto(`${BASE}/category`);
    await page.getByText('You don’t have permission to see categories').waitFor();
    check('an address says why there is nothing', true);
  });

  await section('a session that ends while a form is filled in', async () => {
    await signIn('budi');
    await page.locator('.lab-account__name').waitFor();
    await list('/category');
    await rowActions.first().click();
    const offered = await page.getByRole('menuitem').allTextContents();
    check('an editor is offered everything', /Edit/.test(offered.join()) && /Delete/.test(offered.join()), offered.join());
    await page.keyboard.press('Escape');
    await button('New Category').click();
    const name = page.getByLabel('Name', { exact: true });
    await name.fill(`${TAG} Kept`);
    await page.context().clearCookies();
    await button('Create category').click();
    await ended.waitFor();
    await shot('sso-ended');
    check('the app says so', true);
    await page.keyboard.press('Escape');
    check('…and cannot be used on until it is settled', await ended.isVisible());
    await ended.getByRole('button', { name: 'I have signed in' }).click();
    await page.getByText('You are not signed in yet.').waitFor();
    check('it knows when nobody has signed in', true);
    const [other] = await Promise.all([page.context().waitForEvent('page'), ended.getByRole('button', { name: 'Sign in again' }).click()]);
    await other.waitForLoadState();
    check('signing in happens in another tab', other.url() === `${BASE}/login`, other.url());
    await other.goto(`${BASE}/login?as=budi`);
    await other.close();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await ended.waitFor({ state: 'hidden' });
    check('back in this one, what was typed is still there', await name.inputValue() === `${TAG} Kept`, await name.inputValue());
    await shot('sso-back');
    await button('Create category').click();
    await toast.waitFor();
    check('…and can be saved', (await adopt('/category', `${TAG} Kept`)).length === 1);
  });
} finally {
  await finish();
}
