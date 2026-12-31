#!/usr/bin/env node
/**
 * `tmfgen solution move` (01-yaml-aplikasi.md, T12) on two real databases: the application Pengadaan works in the first
 * one, its solution.yaml then gives every service a database of its own, and its components are copied one after the
 * other into the second. Every row has to be there, the first database stays as it was, what must stop a move does, and
 * the application goes on over the copy: people sign in with the password they had, and numbers go on where they were.
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test SOLUTION_TEST_DATABASE_URL_2=postgres://…/<other>_test node generators/shared/solution/tools/solution-move-test.mjs
 *
 * Both databases are emptied, so their names have to end with _test. Needs Go, documents/, psql and pg_dump.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { liveApp, needsAll, sleep } from '../../../fe-neudela/tools/portalLiveKit.mjs';
import { maskOf, secretsOf } from '../env.mjs';

const [FIRST, SECOND] = [process.env.SOLUTION_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL, process.env.SOLUTION_TEST_DATABASE_URL_2];
needsAll();
if (!SECOND) {
  console.log('SKIP  no SOLUTION_TEST_DATABASE_URL_2: a move needs a second database');
  process.exit(0);
}
const nameOf = (address) => decodeURIComponent(new URL(address).pathname.slice(1));
if (!nameOf(SECOND).endsWith('_test') || nameOf(SECOND) === nameOf(FIRST)) {
  console.log('FAIL  the name of the second database has to end with _test, and it is another one than the first');
  process.exit(2);
}

const live = liveApp({ app: 'pengadaan', folder: 'solution-move', port: 4826 });
const { app, base, OUT, values, results, check, tmfgen, start, stop } = live;
const mask = maskOf(secretsOf({ ...values, SECOND }));
const at = (address, appname = 'psql') => {
  const u = new URL(address);
  return { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: nameOf(address), PGCLIENTENCODING: 'UTF8', PGAPPNAME: appname };
};
function psql(address, script) {
  const r = spawnSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { input: script, encoding: 'utf8', maxBuffer: 256 << 20, env: at(address) });
  if (r.status !== 0) throw new Error(mask(`psql: ${r.error?.message ?? r.stderr}`));
  return r.stdout.split(/\r?\n/).filter(Boolean);
}
/** Every table with its rows as one fingerprint and how many there are; the place of an event in the queue is the database's own. */
function tables(address) {
  const names = psql(address, `select tablename from pg_tables where schemaname = 'public' order by 1;`);
  return new Map(psql(address, names.map((t) => `select '${t}', count(*), md5(coalesce(string_agg(x, '|' order by x), '')) from (select (to_jsonb(t) - 'seq')::text x from "${t}" t) y;`.replace("- 'seq'", t === 'outbox' ? "- 'seq'" : "- ''")).join('\n')).map((l) => { const [t, n, sum] = l.split('|'); return [t, `${n} ${sum}`]; }));
}
const differing = (a, b, names = [...a.keys()]) => names.filter((t) => a.get(t) !== b.get(t)).map((t) => `${t}: ${a.get(t)} / ${b.get(t)}`);

const cookies = new Map();
async function as(login, method, to, body, key = crypto.randomUUID()) {
  if (!cookies.has(login)) {
    const res = await fetch(`${base}/api/inspection/v1/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: values.SEED_PASSWORD }) });
    if (!res.ok) throw new Error(`${login} cannot sign in: ${res.status}`);
    cookies.set(login, res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '));
  }
  const res = await fetch(base + to, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies.get(login), 'Idempotency-Key': key }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${login}: ${method} ${to}: ${res.status} ${JSON.stringify(answer)}`);
  return answer;
}
const inspect = (key) => as('dewi', 'POST', '/api/inspection/v1/inspection', { subject: 'Uji pindah', sheetVersion: { id: 'ver-terima-1' }, site: { id: 'gudang-pusat' }, inspector: { id: 'usr-wawan' }, dueAt: '2027-06-01T02:00:00Z' }, key);
const numberOf = (name) => Number(name.split('-').pop());

const spec = path.join(app, 'solution.yaml');
const single = fs.readFileSync(spec, 'utf8');
const apart = single.replace(/^  mode: single\b.*$/m, '  mode: custom').replace(/^  database: shared\b.*$/m, '  database: per-service');
const dotenv = path.join(OUT, '.env');
const refused = (label, args, code, says) => { const r = tmfgen('move', app, ...args); check(label, r.code === code && says.test(r.out), `${r.code} ${mask(r.out)}`); };

try {
  psql(SECOND, 'drop schema public cascade; create schema public;');
  live.generate();
  await start('--seed', '--no-portal');
  const key = crypto.randomUUID();
  const first = await inspect(key);
  await as('sinta', 'GET', '/api/procurement/v1/purchaseOrder');
  for (let i = 0; i < 100 && Number(psql(FIRST, `select count(*) from outbox where status = 'pending' or fanned_out_at is null;`)[0]); i += 1) await sleep(300);

  // a file somebody sent: its row, and its content where run keeps the files of this database
  const content = 'isi sebuah foto';
  const sum = crypto.createHash('sha256').update(content).digest('hex');
  const kept = (database) => path.join(OUT, 'data', database, 'files', sum.slice(0, 2), sum);
  psql(FIRST, `insert into stored_file (id, collection, record_id, field, name, type, size, sha256, created_by, created_at) values ('file-1', 'person', 'usr-dewi', 'photo', 'dewi.png', 'image/png', ${content.length}, '${sum}', 'usr-dewi', now());`);
  fs.mkdirSync(path.dirname(kept('pengadaan')), { recursive: true });
  fs.writeFileSync(kept('pengadaan'), content);

  // ── every service gets a database of its own ──
  fs.writeFileSync(spec, apart);
  check('solution.yaml asks for a database for each service', apart !== single);
  fs.appendFileSync(dotenv, `DATABASE_URL_PENGADAAN_KANTOR='${SECOND}'\nDATABASE_URL_PENGADAAN_LAPANGAN='${SECOND}'\n`);
  refused('nothing is copied while the application runs', ['procurement'], 1, /sedang berjalan[\s\S]*solution stop/);
  await stop();
  const plan = tmfgen('plan', app);
  check('plan says what has to be copied, and with which command', plan.code === 9 && /inspection pindah dari database pengadaan ke pengadaan_lapangan[\s\S]*solution move/.test(plan.out), plan.out);
  refused('a component there is not', ['stock'], 2, /tidak ada component "stock"/);

  psql(FIRST, `insert into outbox (id, event_type, component, topic, resource_id, payload, status, next_attempt_at, fanned_out_at) values ('waits', 'X', 'procurement', 'x', '1', '{}', 'pending', now(), now());`);
  refused('nor one whose events were not all sent', ['procurement'], 1, /belum terkirim dari procurement: 1 kejadian/);
  psql(FIRST, `delete from outbox where id = 'waits';`);
  const somebody = spawn('psql', ['-X', '-c', 'select pg_sleep(60)'], { env: at(FIRST, 'pengadaan'), stdio: 'ignore' });
  for (let i = 0; i < 50 && !psql(FIRST, `select 1 from pg_stat_activity where application_name = 'pengadaan';`).length; i += 1) await sleep(200);
  refused('nor while a program somewhere else is at the database', ['procurement'], 1, /masih ada program yang memakai database .*pengadaan \(1\)/);
  psql(FIRST, `select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'pengadaan' and datname = current_database();`);
  somebody.kill();
  check('and nothing came of any of that', psql(SECOND, `select count(*) from pg_tables where schemaname = 'public';`)[0] === '0');

  // ── copied ──
  const before = tables(FIRST);
  for (const id of ['inspection', 'supplier', 'procurement', 'flow']) {
    const r = tmfgen('move', app, id);
    check(`${id} is copied`, r.code === 0 && new RegExp(`\\(${id}\\) disalin dari database`).test(r.out) && mask(r.out) === r.out, mask(r.out));
  }
  const [was, is] = [tables(FIRST), tables(SECOND)];
  check(`the first database is as it was (${before.size} tables)`, !differing(before, was).length, differing(before, was));
  const all = [...was.keys()];
  const rows = [...was.values()].reduce((n, x) => n + Number(x.split(' ')[0]), 0);
  check(`every row is in the second one, in ${all.length} tables (${rows} rows)`, all.length === is.size && rows > 300 && !differing(was, is, all).length, differing(was, is, all));
  check('and so are the files people sent', fs.existsSync(kept('pengadaan_lapangan')) && fs.readFileSync(kept('pengadaan_lapangan'), 'utf8') === content && fs.existsSync(kept('pengadaan')));
  check('nothing of it is left lying about', !fs.readdirSync(path.join(OUT, '.run')).some((f) => f.startsWith('move-')));
  refused('a second time it is there already', ['procurement'], 1, /sudah punya tabel procurement/);

  // ── and used ──
  const made = tmfgen('generate', app, '--moved', 'inspection,supplier,procurement,flow');
  check('generate goes on with the copies', made.code === 0, made.out);
  refused('nothing has to be moved now', ['procurement'], 2, /tetap di database/);
  // in one process again, over the copy: the way to try it without RabbitMQ
  fs.writeFileSync(spec, single);
  fs.writeFileSync(dotenv, fs.readFileSync(dotenv, 'utf8').replace(/^DATABASE_URL=.*$/m, `DATABASE_URL='${SECOND}'`).replace(/^DATABASE_URL_.*\n/gm, ''));
  const back = tmfgen('generate', app, '--moved', 'inspection,supplier,procurement,flow');
  check('and in one shape again', back.code === 0, back.out);
  cookies.clear();
  await start('--no-portal');
  const again = await inspect(key);
  check('a request sent once more has the answer it had, over the copy', again.id === first.id && again.name === first.name, [first.name, again.name]);
  const next = await inspect();
  check('people sign in with the password they had, and the number goes on', numberOf(next.name) === numberOf(first.name) + 1, [first.name, next.name]);
  const orders = await as('sinta', 'GET', '/api/procurement/v1/purchaseOrder?limit=100');
  check('what was bought is there', orders.length === 8, orders.length);
  const waiting = await as('agus', 'GET', '/api/flow/v1/run?status=waiting');
  check('and the processes about it still wait', waiting.length === 4, waiting.length);
  await stop();
  check('the first database is still as it was', !differing(before, tables(FIRST)).length, differing(before, tables(FIRST)));
} catch (err) {
  live.failed(err);
}
console.log(`\n${results.passed} passed, ${results.failed} failed`);
process.exit(results.failed ? 1 : 0);
