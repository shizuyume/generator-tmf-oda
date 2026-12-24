// ssoGateway.mjs — a stand-in for the company's gateway, for tests only: it signs people in, hands out
// the built app and passes API requests on with a token of the signed-in user (what oauth2-proxy,
// APISIX or Kong do with a real identity provider). Anybody may be anyone here: never expose it.
//
//   GET  /login?as=<user>   signs in as one of USERS and goes on to the app
//   GET  /oauth2/sign_out   signs out
//   GET  /jwks              the public key of the tokens
//   /tmf-api/*              to the service with `Authorization: Bearer …`; 401 without a session
//   /*                      the built app; without a session: to the login page
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const ISSUER = 'https://sso.test';
export const AUDIENCE = 'product-catalog';
/** user → name and roles (configs/rbac.example.yaml of the service). */
export const USERS = {
  ana: { name: 'Ana Reader', roles: ['tmf620-reader'] },
  budi: { name: 'Budi Editor', roles: ['tmf620-editor'] },
  tamu: { name: 'Tamu Nobody', roles: [] },
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

export function startGateway({ port, service, dist }) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const token = (user) => {
    const now = Math.floor(Date.now() / 1000);
    const body = `${b64({ alg: 'RS256', kid: 'test', typ: 'JWT' })}.${b64({ iss: ISSUER, aud: AUDIENCE, sub: user, name: USERS[user].name, roles: USERS[user].roles, iat: now, exp: now + 300 })}`;
    return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    const user = /(?:^|;\s*)sso=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
    const reply = (status, headers = {}, body = '') => { res.writeHead(status, headers); res.end(body); };
    if (url.pathname === '/jwks') return reply(200, { 'Content-Type': 'application/json' }, JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', use: 'sig', alg: 'RS256' }] }));
    if (url.pathname === '/oauth2/sign_out') return reply(302, { 'Set-Cookie': 'sso=; Path=/; Max-Age=0', Location: '/login' });
    if (url.pathname === '/login') {
      const as = url.searchParams.get('as');
      if (USERS[as]) return reply(302, { 'Set-Cookie': `sso=${as}; Path=/; HttpOnly; SameSite=Lax`, Location: '/' });
      return reply(200, { 'Content-Type': 'text/html' }, `<h1>Sign in</h1>${Object.keys(USERS).map((u) => `<p><a href="/login?as=${u}">${u}</a></p>`).join('')}`);
    }
    if (url.pathname.startsWith('/tmf-api/')) {
      if (!USERS[user]) return reply(401, { 'Content-Type': 'application/json' }, '{"message":"no session"}');
      const { cookie: _cookie, authorization: _own, 'x-api-key': _key, host: _host, ...headers } = req.headers;
      const on = http.request(`${service}${req.url}`, { method: req.method, headers: { ...headers, authorization: `Bearer ${token(user)}`, 'x-forwarded-for': req.socket.remoteAddress } }, (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      });
      on.on('error', () => reply(502));
      return req.pipe(on);
    }
    if (!USERS[user]) return reply(302, { Location: '/login' });
    const file = path.join(dist, path.normalize(url.pathname));
    const found = file.startsWith(dist) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(dist, 'index.html');
    return reply(200, { 'Content-Type': TYPES[path.extname(found)] ?? 'application/octet-stream' }, fs.readFileSync(found));
  });
  return new Promise((resolve, reject) => { server.on('error', reject); server.listen(port, () => resolve(server)); });
}
