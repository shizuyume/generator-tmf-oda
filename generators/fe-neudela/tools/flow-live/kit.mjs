// kit.mjs — a seat at the canvas for the stories of flow-live.mjs, whatever application its flows are of.
import crypto from 'node:crypto';
import { canvasOf } from '../neudela-flow-page.mjs';

const API = '/api/flow/v1';

/** at(login, route) for the people of an application; enter is that of portalLiveKit.mjs. */
export const seats = ({ base }, enter) => {
  /** Somebody with the canvas before them, and with the API of the engine under their own name. */
  async function at(login, route, given) {
    const page = await enter(login, route, { reducedMotion: 'reduce', ...given });
    const call = async (method, to, data, headers = {}) => {
      const r = await page.request.fetch(`${base}${to}`, { method, ...(data === undefined ? {} : { data }), headers: { ...headers, ...(method === 'POST' ? { 'Idempotency-Key': crypto.randomUUID() } : {}) } });
      const text = await r.text();
      const body = text ? JSON.parse(text) : null;
      if (!r.ok()) throw Object.assign(new Error(`${method} ${to}: ${r.status()} ${text.slice(0, 400)}`), { status: r.status(), body });
      return { body, etag: r.headers().etag };
    };
    const v = {
      page, call, ...canvasOf(page),
      go: async (to) => { await page.goto(base + to); await page.locator('.fw-card, .fw-row, .fw-flow, .fw-panel, .fw-empty').first().waitFor(); },
      build: (id, more = '') => v.go(`/flow/${id}/build${more}`),
      draft: async (id) => (await call('GET', `${API}/flow/${id}/draft`)).body.document,
      /** Puts a flow into the draft behind the back of the page. → what the engine finds in it */
      put: async (id, document) => { const { etag } = await call('GET', `${API}/flow/${id}/draft`); return (await call('PUT', `${API}/flow/${id}/draft`, { document }, { 'If-Match': etag })).body; },
      publish: async (id, more = {}) => { const { etag } = await call('GET', `${API}/flow/${id}/draft`); return (await call('POST', `${API}/flow/${id}/publish`, { note: '', ...more }, more.version ? {} : { 'If-Match': etag })).body; },
      close: () => page.context().close(),
    };
    return v;
  }
  return at;
};
