#!/usr/bin/env node
/**
 * Many people at once against a running service: lists, single records, changes and new records.
 *
 *   API_KEY=… node scripts/load-test.mjs <base url of the API> <resource> [--users 50] [--seconds 60]
 *   API_KEY=… node scripts/load-test.mjs http://localhost:3620/tmf-api/productCatalogManagement/v5 category
 *
 * Start the service with RATE_LIMIT_RPS=0: all of these are one caller to it. Use a disposable
 * database: what the test makes it deletes again, but the ids and events were there.
 * Exits with 1 when an answer was wrong or missing.
 */
import http from 'node:http';

const argv = process.argv.slice(2);
const opt = (name, def) => (argv.includes(name) ? Number(argv[argv.indexOf(name) + 1]) : def);
const [base, resource] = argv;
if (!base || !resource || resource.startsWith('--')) {
  console.error('usage: load-test.mjs <base url of the API> <resource> [--users 50] [--seconds 60]');
  process.exit(2);
}
const USERS = opt('--users', 50);
const SECONDS = opt('--seconds', 60);
const TYPE = resource[0].toUpperCase() + resource.slice(1);
const agent = new http.Agent({ keepAlive: true, maxSockets: USERS });
const key = process.env.API_KEY ? { 'x-api-key': process.env.API_KEY } : {};

function call(method, path, { body, headers } = {}) {
  return new Promise((resolve) => {
    const start = performance.now();
    const done = (status, data, etag) => resolve({ status, data, etag, ms: performance.now() - start });
    const req = http.request(`${base.replace(/\/$/, '')}/${resource}${path}`, {
      agent, method, headers: { ...key, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, timeout: 20000,
    }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => done(res.statusCode, text, res.headers.etag));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => done(0, e.message));
    req.end(body && JSON.stringify(body));
  });
}

const times = {};
const wrong = new Map();
let conflicts = 0;
const note = (what, r, ...fine) => {
  (times[what] ??= []).push(r.ms);
  if (!fine.includes(r.status)) wrong.set(`${what}: ${r.status} ${r.data.slice(0, 160)}`, (wrong.get(`${what}: ${r.status} ${r.data.slice(0, 160)}`) ?? 0) + 1);
  return r;
};

const ids = [];
let n = 0;
async function create() {
  const r = note('create', await call('POST', '', { body: { '@type': TYPE, name: `Load ${process.pid} ${n += 1}`, lifecycleStatus: 'Active' } }), 201);
  if (r.status === 201) ids.push(JSON.parse(r.data).id);
}
for (let i = 0; i < 40; i += 1) await create();
if (!ids.length) {
  console.error([...wrong.keys()].join('\n'));
  process.exit(1);
}
for (const k of Object.keys(times)) delete times[k];

const end = Date.now() + SECONDS * 1000;
const pick = () => ids[Math.floor(Math.random() * ids.length)];
await Promise.all(Array.from({ length: USERS }, async () => {
  while (Date.now() < end) {
    const what = Math.random();
    if (what < 0.6) note('list', await call('GET', '?limit=10&sort=name&fields=id,name,lifecycleStatus'), 200);
    else if (what < 0.85) note('record', await call('GET', `/${pick()}`), 200);
    else if (what < 0.98) {
      const id = pick();
      const seen = await call('GET', `/${id}`);
      const r = note('change', await call('PATCH', `/${id}`, { body: { description: `Changed ${n += 1}` }, headers: { 'if-match': seen.etag } }), 200, 412);
      if (r.status === 412) conflicts += 1;
    } else await create();
  }
}));

const all = Object.values(times).flat();
console.log(`${USERS} users, ${SECONDS} s: ${all.length} requests, ${Math.round(all.length / SECONDS)} per second`);
for (const [what, ms] of Object.entries(times)) {
  ms.sort((a, b) => a - b);
  const at = (p) => `${Math.round(ms[Math.min(ms.length - 1, Math.floor(ms.length * p))])} ms`;
  console.log(`${what.padEnd(8)} ${String(ms.length).padStart(7)}   half within ${at(0.5)}, 95% ${at(0.95)}, 99% ${at(0.99)}, slowest ${at(1)}`);
}
console.log(`${conflicts} changes met another one of the same record (412, as it should be)`);
let left = 0;
for (let i = 0; i < ids.length; i += 20) for (const r of await Promise.all(ids.slice(i, i + 20).map((id) => call('DELETE', `/${id}`)))) if (r.status !== 204) left += 1;
if (left) console.log(`${left} records could not be deleted again`);
for (const [what, count] of wrong) console.log(`WRONG  ${count}×  ${what}`);
console.log(wrong.size ? 'load test failed' : 'load test passed: every answer was right');
agent.destroy();
process.exit(wrong.size ? 1 : 0);
