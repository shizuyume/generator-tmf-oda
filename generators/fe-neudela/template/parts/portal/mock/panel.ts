/**
 * What can be tried while developing: another person, a component that does not answer, a slow connection, a session
 * that ends. A small button at the edge of the window opens it; the app that is built has none of this. Tests use
 * the same by address: POST /__mock/state { "down": ["stock"], "slow": 800 }.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HtmlTagDescriptor } from 'vite';
import { PASSWORD } from './domain.ts';
import { bodyOf, send, state } from './portal.ts';
import type { PortalMock, Processes } from './portal.ts';

const SCRIPT = String.raw`
const at = (path, body) => fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const host = document.createElement('div');
host.id = 'mock-panel';
const root = host.attachShadow({ mode: 'open' });
const style = document.createElement('style');
style.textContent = ${'`'}
  :host { position: fixed; left: 12px; bottom: 12px; z-index: 900; font: 13px/1.45 system-ui, sans-serif; color: #1c1c1c; }
  button.open { width: 34px; height: 34px; border-radius: 50%; border: 1px solid #c9c9c9; background: #fff; box-shadow: 0 2px 8px #0002; cursor: pointer; opacity: .55; }
  button.open:hover, button.open[aria-expanded=true] { opacity: 1; }
  section { position: absolute; left: 0; bottom: 42px; width: 290px; max-height: 70vh; overflow: auto; padding: 14px; border: 1px solid #d5d5d5; border-radius: 12px; background: #fff; box-shadow: 0 12px 40px #0003; }
  section[hidden] { display: none; }
  h2 { margin: 0 0 8px; font-size: 14px; } h3 { margin: 12px 0 4px; font-size: 12px; color: #666; }
  label { display: flex; gap: 8px; align-items: center; min-height: 26px; } .people { display: grid; gap: 4px; }
  .people button { text-align: left; padding: 6px 8px; border: 1px solid #ddd; border-radius: 8px; background: #fafafa; cursor: pointer; }
  .people small { display: block; color: #666; }
  @media (max-width: 768px) { :host { bottom: 76px; } }
${'`'};
root.append(style);
const button = Object.assign(document.createElement('button'), { className: 'open', textContent: '⚙', title: 'Keadaan contoh' });
button.setAttribute('aria-label', 'Keadaan contoh');
button.setAttribute('aria-expanded', 'false');
const section = document.createElement('section');
section.hidden = true;
root.append(section, button);
const show = async () => {
  const { people, components, down, slow, processes } = await at('/__mock/state').then((r) => r.json());
  section.replaceChildren();
  const add = (tag, props, ...inside) => { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e; };
  section.append(add('h2', { textContent: 'Keadaan contoh' }));
  if (people.length) {
    section.append(add('h3', { textContent: 'Masuk sebagai' }), add('div', { className: 'people' }, ...people.map((p) => add('button', { onclick: async () => { await at('/__mock/enter', { login: p.login }); location.reload(); } }, p.name, add('small', { textContent: p.roles || 'tanpa peran' })))));
  }
  section.append(add('h3', { textContent: 'Bagian yang tidak menjawab' }), ...components.map((c) => {
    const box = add('input', { type: 'checkbox', checked: down.includes(c.id), onchange: () => at('/__mock/state', { down: box.checked ? [...down, c.id] : down.filter((x) => x !== c.id) }).then(show) });
    return add('label', {}, box, c.title);
  }));
  const lag = add('input', { type: 'checkbox', checked: slow > 0, onchange: () => at('/__mock/state', { slow: lag.checked ? 1500 : 0 }).then(show) });
  section.append(add('h3', { textContent: 'Koneksi' }), add('label', {}, lag, 'Lambat 1,5 detik'));
  if (processes) {
    const told = add('small', {});
    const act = (label, body) => add('button', { type: 'button', textContent: label, onclick: async () => { const r = await at('/__mock/runs', body); told.textContent = r.ok ? 'Sudah.' : (await r.json()).message; } });
    const waiting = async () => (await at('/__mock/runs').then((r) => r.json())).tasks.find((t) => t.state === 'open');
    const other = add('button', { type: 'button', textContent: 'Jawaban orang lain', onclick: async () => { const t = await waiting(); if (!t) { told.textContent = 'Tidak ada tugas yang menunggu.'; return; } const r = await at('/__mock/runs', { answer: t.id }); told.textContent = r.ok ? 'Tugas ' + t.title + ' sudah dijawab orang lain.' : (await r.json()).message; } });
    section.append(add('h3', { textContent: 'Proses' }), add('div', { className: 'people' }, act('Isi 5.000 proses', { many: 5000 }), other), told);
  }
};
button.onclick = () => { section.hidden = !section.hidden; button.setAttribute('aria-expanded', String(!section.hidden)); if (!section.hidden) show(); };
document.body.append(host);
`;

export const panel = {
  tags: (_mock: PortalMock): HtmlTagDescriptor[] => [{ tag: 'script', attrs: { type: 'module', src: '/__mock/panel.js' }, injectTo: 'body' }],

  async answer(mock: PortalMock, req: IncomingMessage, res: ServerResponse, url: URL, processes?: Processes): Promise<void> {
    if (url.pathname === '/__mock/runs' && processes?.control) {
      await processes.control(req, res).catch((err: unknown) => send(res, (err as { status?: number }).status ?? 500, { message: err instanceof Error ? err.message : String(err) }));
      return;
    }
    if (url.pathname === '/__mock/panel.js') {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.end(SCRIPT);
      return;
    }
    if (url.pathname === '/__mock/state') {
      if (req.method === 'POST') {
        const { down, slow } = await bodyOf(req);
        if (Array.isArray(down)) state.down = down.map(String);
        if (typeof slow === 'number') state.slow = slow;
      }
      send(res, 200, { ...state, processes: !!processes?.control, people: peopleOf(mock), components: [...mock.tmf.map(({ id, title }) => ({ id, title })), ...(mock.flow ? [{ id: mock.flow.id, title: mock.flow.title }] : []), ...(mock.people ? [{ id: mock.people.id, title: 'Pengguna' }] : [])] });
      return;
    }
    if (url.pathname === '/__mock/enter' && req.method === 'POST' && mock.people) {
      const { login } = await bodyOf(req);
      const answer = await fetch(`http://127.0.0.1:${req.socket.localPort}${mock.people.base}/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: PASSWORD }) });
      send(res, answer.status, await answer.json(), { 'Set-Cookie': answer.headers.get('set-cookie') ?? '' });
      return;
    }
    send(res, 404, { message: 'Unknown' });
  },
};

function peopleOf(mock: PortalMock): { login: string; name: string; roles: string }[] {
  const spec = mock.components.find((c) => c.apiBase === mock.people?.base);
  if (!spec?.domain) return [];
  const { login, role, grant } = spec.domain.access;
  const rows = (name: string) => { const r = spec.domain.resources.find((x: any) => x.name === name); return spec.resources.find((x) => x.path === `/${r.path ?? r.name.charAt(0).toLowerCase() + r.name.slice(1)}`)?.items ?? []; };
  return rows(login.resource).map((p) => ({
    login: p[login.name], name: p[login.display ?? 'name'],
    roles: rows(grant.resource).filter((g) => g[grant.user]?.id === p.id).map((g) => rows(role.resource).find((r) => r.id === g[grant.role]?.id)?.name).filter(Boolean).join(', '),
  }));
}
