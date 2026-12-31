// neudela-flow-page.mjs — the place where flows are put together, as a browser test takes hold of it: for
// neudela-flow-e2e.mjs, on data in memory, and flow-live.mjs, over the orchestrator that really runs.

/** Asks until the answer is as it should be, and gives the last one. */
export const until = async (ask, wanted, ms = 6000) => { const end = Date.now() + ms; for (;;) { const now = await ask(); if (wanted(now) || Date.now() > end) return now; await new Promise((r) => { setTimeout(r, 120); }); } };
export const stepOf = (d, id) => d.steps.find((s) => s.id === id);

export function canvasOf(page) {
  const pop = page.locator('.fw-pop');
  const panel = page.locator('.fw-panel');
  /** A field of the panel, by its place in the step. */
  const field = (at) => page.locator(`.fw-panel [data-field="${at}"]`).first();
  return {
    panel,
    pop,
    dialog: page.locator('[role="dialog"][aria-modal="true"], .neuron-modal'),
    field,
    /** What a value can be taken from, by its name: beside the name is what it is in the example. */
    source: (name, within = pop) => within.locator('button.fw-pop__one', { has: page.locator('span', { hasText: new RegExp(`^${name}$`) }) }).first(),
    card: (id) => page.locator(`.fw-view [data-id="${id}"]`),
    button: (name, within = page) => within.getByRole('button', { name, exact: typeof name === 'string' }).first(),
    /** The + on a way. */
    plus: (spot) => page.locator(`[data-spot="${spot}"]`).first(),
    /** Everything on screen is with the service. */
    kept: async () => { await page.waitForTimeout(60); await page.locator('.fw-bar .fw-sign', { hasText: /^Tersimpan|^Saved|^Saves/ }).first().waitFor(); },
    /** While a flow is tried: another record, looked for by its number. */
    example: async (number) => {
      await panel.getByRole('button', { name: 'Contoh lain', exact: true }).click();
      await panel.locator('input[type="search"]').fill(number);
      await panel.locator('.fw-opt', { hasText: number }).click();
    },
    /** A step to add, by its name, while the panel offers them. */
    offer: (name) => panel.locator('.fw-opt', { has: page.locator(`strong:text-is("${name}")`) }).first(),
    /** The step that is open in the panel. */
    picked: () => page.evaluate(() => document.querySelector('.fw-card.is-picked').dataset.id),
    /** How a step of a process or a trial looks on the picture, and what is said about it. */
    looks: async (step) => { const c = page.locator(`.fw-view [data-id="${step}"]`); return { is: /is-(\w+)/.exec((await c.getAttribute('class')).replace(/is-(picked|long)/g, ''))?.[1], words: (await c.locator('.fw-card__say').textContent()).trim() }; },
    /** Chooses what the input at this place is filled with. */
    from: async (at, name, group) => {
      await field(at).locator('.fw-src').first().click();
      await (group ? pop.locator(`section[aria-label="${group}"]`) : pop).locator('button.fw-pop__one', { has: page.locator(`span:text-is("${name}")`) }).first().click();
    },
  };
}
