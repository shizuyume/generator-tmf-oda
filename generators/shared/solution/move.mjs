import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { addressesOf, solutionEnv } from './env.mjs';
import { LOCK, readLock } from './lock.mjs';
import { localFiles } from './processes.mjs';
import { Refusal } from './refusal.mjs';
import { RUN, stateOf } from './run.mjs';

/**
 * `tmfgen solution move <app> <id>`: the data of a component goes along to the database solution.yaml gives it now
 * (01-yaml-aplikasi.md, T12). It is copied, in one transaction: its tables with their history of migrations, and its
 * rows in the tables that all components of a database share. What was there before stays as it is; removing it is for
 * a person. Afterwards `generate --moved <id>` has the application use the copy.
 */

const q = (name) => `"${name.replaceAll('"', '""')}"`;
const text = (value) => `'${String(value).replaceAll("'", "''")}'`;
const posix = (p) => p.split(path.sep).join('/');
/** Whether something listens at a port of this computer. */
const answers = (port) => new Promise((resolve) => {
  const socket = net.connect({ port, host: '127.0.0.1' }, () => { socket.destroy(); resolve(true); });
  socket.setTimeout(500, () => { socket.destroy(); resolve(false); });
  socket.on('error', () => resolve(false));
});
const count = (n) => new Intl.NumberFormat('id-ID').format(n);

/** psql and pg_dump at one database. The password is in the environment, never on a command line. */
function client(address, mask) {
  const u = new URL(address);
  const name = decodeURIComponent(u.pathname.slice(1));
  const env = {
    ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: name, PGCLIENTENCODING: 'UTF8', PGAPPNAME: 'tmfgen', ...(u.searchParams.get('sslmode') ? { PGSSLMODE: u.searchParams.get('sslmode') } : {}),
  };
  const run = (program, args, options = {}) => {
    const r = spawnSync(program, args, { env, encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true, ...options });
    if (r.error?.code === 'ENOENT') throw new Refusal(`${program} tidak ditemukan`, 'pasang alat baris perintah PostgreSQL, atau tambahkan foldernya ke PATH');
    if (r.error || r.status !== 0) {
      const said = String(r.error?.message ?? r.stderr);
      const gone = /database ".*" does not exist/.test(said);
      throw new Refusal(gone ? `database ${name} belum ada` : `${program} pada database ${name} gagal:\n${mask(said).trim().replace(/^/gm, '    ')}`, gone ? `buat di psql: CREATE DATABASE ${q(name)};` : '');
    }
    return r.stdout;
  };
  const psql = (args, options) => run('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', ...args], options);
  const rows = (sql) => psql(['-A', '-t', '-F', '\t', '-f', '-'], { input: sql }).split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
  return {
    name, rows,
    /** Where it really is, however the address is written. */
    where: () => rows('SELECT pg_postmaster_start_time(), oid FROM pg_database WHERE datname = current_database();')[0].join(' '),
    tables: () => new Set(rows(`SELECT tablename FROM pg_tables WHERE schemaname = 'public';`).map(([t]) => t)),
    columns: (table) => rows(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${text(table)} AND is_generated = 'NEVER' ORDER BY ordinal_position;`).map(([c]) => c),
    counts: (tables) => new Map(tables.length ? rows(tables.map((t) => `SELECT ${text(t)}, count(*) FROM ${q(t)};`).join('\n')).map(([t, n]) => [t, Number(n)]) : []),
    version: (dir) => rows(`SELECT version, dirty FROM ${q(`schema_migrations_${dir}`)};`)[0]?.join(' ') ?? 'none',
    /** Others who are at it: people looking with a tool of their own are in nobody's way. */
    others: () => rows(`SELECT COALESCE(NULLIF(application_name, ''), 'tanpa nama'), count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'
      AND application_name !~* '^(pgadmin|psql|dbeaver|datagrip)' GROUP BY 1 ORDER BY 1;`),
    dump: (file, tables, args = []) => run('pg_dump', ['--no-owner', '--no-privileges', '-f', file, ...args, ...tables.flatMap((t) => ['-t', `public.${q(t)}`])]),
    copyOut: (file, select) => psql(['-o', file, '-c', `COPY (${select}) TO STDOUT`]),
    /** All files, or nothing of them. */
    carryOut: (files) => psql(['--single-transaction', ...files.flatMap((f) => ['-f', f])], { stdio: ['ignore', 'ignore', 'pipe'] }),
  };
}

/** The tables the migrations of a folder make, as they are written there. */
function madeBy(backend, dir) {
  const at = path.join(backend, 'migrations', dir);
  if (!fs.existsSync(at)) return [];
  return [...new Set(fs.readdirSync(at).filter((f) => f.endsWith('.up.sql'))
    .flatMap((f) => [...fs.readFileSync(path.join(at, f), 'utf8').matchAll(/^\s*CREATE TABLE (?:IF NOT EXISTS )?"?([a-z_0-9]+)"?/gm)].map((m) => m[1])))];
}

/** The folders of migrations that all components of a database share. */
function sharedDirs(backend) {
  const said = /var Platform = \[\]string\{([^}]*)\}/.exec(fs.readFileSync(path.join(backend, 'migrations', 'migrations.go'), 'utf8'))?.[1] ?? '';
  return [...said.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

/**
 * Which rows of a shared table go along: those of the component where the table says whose they are. The others say
 * nothing about it and are harmless where they do not belong: a key that was used, a message that was seen, the last
 * number of a series. null: they stay.
 */
function partOf(table, { id, isLogin, segments }) {
  const own = `"component" = ${text(id)}`;
  switch (table) {
    case 'outbox': return { where: own, order: '"seq"', without: ['seq'] };
    case 'hub_subscription': case 'action_done': return { where: own };
    case 'webhook_delivery': return { where: `"subscription_id" IN (SELECT "id" FROM "hub_subscription" WHERE ${own})` };
    case 'stored_file': return { where: segments.length ? `"collection" IN (${segments.map(text).join(', ')})` : 'false' };
    case 'number_series': return { where: 'true', clash: '("name") DO UPDATE SET "last" = GREATEST("number_series"."last", EXCLUDED."last")' };
    case 'idempotency_key': case 'inbox': return { where: 'true' };
    default: return /^(account|oidc)_/.test(table) ? (isLogin ? { where: 'true' } : null) : undefined;
  }
}

/** @returns {Promise<string>} what was copied, as people read it */
export async function moveComponent(model, id, { results, app }) {
  const out = path.join(results, model.name);
  const lock = readLock(results, model.name);
  if (!lock) throw new Refusal(`${model.name} belum pernah dihasilkan, jadi belum ada data yang pindah`, `jalankan: tmfgen solution generate ${app}`);
  const c = model.components.find((x) => x.id === id);
  const was = lock.components[id];
  if (!c || !was) throw Object.assign(new Refusal(`tidak ada component "${id}" yang datanya bisa pindah`, `yang ada: ${Object.keys(lock.components).filter((x) => model.components.some((m) => m.id === x)).join(', ')}`), { code: 2 });
  const to = model.services.find((s) => s.name === c.service).database;
  if (was.database === to) throw Object.assign(new Refusal(`${id} tetap di database ${to}: solution.yaml tidak memindahkannya`, `ubah topology di solution.yaml dulu (${LOCK} mencatat tempatnya sekarang)`), { code: 2 });

  // nobody may write while the data is copied
  if (stateOf(path.join(out, RUN))?.fresh) throw new Refusal(`${model.name} sedang berjalan`, `hentikan dulu: tmfgen solution stop ${app}`);
  for (const [name, { port }] of Object.entries({ [model.name]: lock.entry, ...lock.services })) {
    if (await answers(port)) throw new Refusal(`ada yang menjawab di port ${port} (${name}), mungkin service aplikasi ini`, 'hentikan dulu');
  }
  const env = solutionEnv(out, model);
  if (env.problems.length) throw new Refusal(env.problems[0].what, env.problems[0].fix);
  const before = [...new Set(Object.values(lock.components).map((x) => x.database))];
  const now = [...new Set(model.services.map((s) => s.database))];
  const at = (databases, name) => client(addressesOf(env.values, name, databases.length > 1).MIGRATE_DATABASE_URL, env.mask);
  const [from, there] = [at(before, was.database), at(now, to)];
  if (from.where() === there.where()) {
    throw Object.assign(new Refusal(`${id} sudah ada di database ${there.name}: .env memberi kedua nama alamat yang sama`, `tidak ada yang perlu disalin; lanjutkan dengan tmfgen solution generate ${app} --moved ${id}`), { code: 2 });
  }
  for (const db of [from, there]) {
    const others = db.others();
    if (others.length) throw new Refusal(`masih ada program yang memakai database ${db.name}: ${others.map(([name, n]) => `${name} (${n})`).join(', ')}`, 'hentikan service aplikasi ini di mana pun ia berjalan, lalu ulangi');
  }

  // ── what goes along ──
  const backend = path.join(out, 'backend');
  const here = from.tables();
  const target = there.tables();
  const history = `schema_migrations_${id}`;
  if (!here.has(history)) throw new Refusal(`tabel ${id} tidak ada di database ${from.name}`, 'periksa DATABASE_URL di .env');
  const made = new Set(madeBy(backend, id));
  const own = [...here].filter((t) => (was.tables ? t.startsWith(was.tables) : made.has(t))).sort();
  const already = [history, ...own].filter((t) => target.has(t));
  if (already.length) throw new Refusal(`database ${there.name} sudah punya tabel ${id}: ${already.slice(0, 3).join(', ')}${already.length > 3 ? ` dan ${already.length - 3} lagi` : ''}`, `kalau itu salinan yang benar, lanjutkan dengan tmfgen solution generate ${app} --moved ${id}; kalau bukan, kosongkan database itu dulu`);
  if (from.version(id).endsWith(' t')) throw new Refusal(`migrasi ${id} di database ${from.name} berhenti di tengah jalan`, 'betulkan dulu, lalu ulangi');

  const waiting = [
    ...(here.has('outbox') ? from.rows(`SELECT 'kejadian', count(*) FROM "outbox" WHERE "component" = ${text(id)} AND ("status" = 'pending' OR "fanned_out_at" IS NULL) HAVING count(*) > 0;`) : []),
    ...(here.has('webhook_delivery') ? from.rows(`SELECT 'pemberitahuan', count(*) FROM "webhook_delivery" d JOIN "hub_subscription" s ON s."id" = d."subscription_id" WHERE s."component" = ${text(id)} AND d."status" = 'pending' HAVING count(*) > 0;`) : []),
  ];
  if (waiting.length) throw new Refusal(`masih ada yang belum terkirim dari ${id}: ${waiting.map(([what, n]) => `${count(n)} ${what}`).join(', ')}`, 'jalankan aplikasinya dengan solution.yaml yang lama sampai semuanya terkirim, hentikan, lalu ulangi');

  const about = { id, isLogin: model.identity.login === id, segments: (c.ir?.resources ?? []).map((r) => r.pathSegment).filter(Boolean) };
  const dirs = sharedDirs(backend).filter((d) => here.has(`schema_migrations_${d}`));
  const fresh = dirs.filter((d) => !target.has(`schema_migrations_${d}`));
  for (const d of dirs) {
    if (!fresh.includes(d) && from.version(d) !== there.version(d)) throw new Refusal(`tabel bersama (${d}) di ${from.name} dan ${there.name} berbeda versi`, 'jalankan aplikasinya sekali supaya migrasi keduanya selesai, hentikan, lalu ulangi');
  }
  const shared = dirs.flatMap((d) => madeBy(backend, d)).filter((t) => here.has(t)).flatMap((t) => {
    const part = partOf(t, about);
    if (part === undefined) throw new Refusal(`tabel ${t} dipakai bersama, dan tidak diketahui baris mana yang milik ${id}`, 'pindahkan dengan tangan');
    return part ? [{ table: t, ...part }] : [];
  });

  // ── written to files first, then carried out as one transaction ──
  const counted = from.counts(own);
  const temporary = path.join(out, RUN, `move-${crypto.randomBytes(6).toString('hex')}`);
  const files = [];
  const part = (name) => { const f = posix(path.join(temporary, name)); if (name.endsWith('.sql')) files.push(f); return f; };
  const brought = [];
  try {
    fs.mkdirSync(temporary, { recursive: true, mode: 0o700 }); // people's data is in it, for as long as this takes
    if (fresh.length) from.dump(part('1-shared.sql'), fresh.flatMap((d) => madeBy(backend, d)).filter((t) => here.has(t)), ['--schema-only']);
    from.dump(part('2-tables.sql'), [...fresh.map((d) => `schema_migrations_${d}`), history, ...own]);
    const lines = ['SET search_path = public;'];
    for (const { table, where, order, without = [], clash = 'DO NOTHING' } of shared) {
      const n = Number(from.rows(`SELECT count(*) FROM ${q(table)} WHERE ${where};`)[0][0]);
      if (!n) continue;
      const columns = from.columns(table).filter((x) => !without.includes(x)).map(q).join(', ');
      const pending = q(`moving_${table}`);
      const rows = part(`${table}.rows`);
      from.copyOut(rows, `SELECT ${columns} FROM ${q(table)} WHERE ${where}${order ? ` ORDER BY ${order}` : ''}`);
      lines.push(`CREATE TEMPORARY TABLE ${pending} ON COMMIT DROP AS SELECT ${columns} FROM ${q(table)} WITH NO DATA;`,
        ...(order ? [`ALTER TABLE ${pending} ADD COLUMN "in_turn" bigint GENERATED ALWAYS AS IDENTITY;`] : []),
        `\\copy ${pending} (${columns}) FROM ${text(rows)}`,
        `INSERT INTO ${q(table)} (${columns}) SELECT ${columns} FROM ${pending}${order ? ' ORDER BY "in_turn"' : ''} ON CONFLICT ${clash};`);
      brought.push([table, n]);
    }
    // it is all there, or nothing is
    for (const [table, n] of counted) lines.push(`DO $$ BEGIN IF (SELECT count(*) FROM ${q(table)}) <> ${n} THEN RAISE EXCEPTION 'tabel ${table} tidak tersalin utuh'; END IF; END $$;`);
    fs.writeFileSync(part('3-rows.sql'), `${lines.join('\n')}\n`);
    const after = from.counts(own);
    const moving = [...counted].filter(([t, n]) => after.get(t) !== n).map(([t]) => t);
    if (moving.length || from.others().length) throw new Refusal(`isi ${id} berubah selama disalin (${moving.join(', ') || 'ada yang tersambung'})`, 'hentikan semua yang memakai database itu, lalu ulangi');
    there.carryOut(files);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }

  // ── the files people sent, which are not in the database ──
  const folder = (databases, name) => (env.values.FILES_DIR ? path.join(path.resolve(out, env.values.FILES_DIR), databases.length > 1 ? name : '') : path.join(out, localFiles(name)));
  const [old, next] = [folder(before, was.database), folder(now, to)];
  let copied = 0;
  const lost = [];
  const sent = shared.find((s) => s.table === 'stored_file');
  for (const [sum] of sent ? from.rows(`SELECT DISTINCT "sha256" FROM "stored_file" WHERE ${sent.where} AND "deleted_at" IS NULL;`) : []) {
    const [source, dest] = [old, next].map((d) => path.join(d, sum.slice(0, 2), sum));
    if (!fs.existsSync(source)) { lost.push(sum); continue; }
    if (path.resolve(source) === path.resolve(dest)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(source, dest);
    copied += 1;
  }

  const total = [...counted.values()].reduce((a, b) => a + b, 0);
  return [
    `${c.title} (${id}) disalin dari database ${from.name} ke ${there.name}: ${count(own.length)} tabel, ${count(total)} baris`,
    ...(brought.length ? [`  baris di tabel bersama: ${brought.map(([t, n]) => `${t} ${count(n)}`).join(', ')}`] : []),
    ...(copied ? [`  ${count(copied)} file orang disalin ke ${next.split(path.sep).join('/')}`] : []),
    ...(lost.length ? [`  peringatan: ${count(lost.length)} file tidak ada di ${old.split(path.sep).join('/')}; salin folder file aplikasi itu ke ${next.split(path.sep).join('/')} dengan tangan`] : []),
    `  Yang di ${from.name} tidak diubah dan tidak dihapus. Berikutnya: tmfgen solution generate ${app} --moved ${id}`,
  ].join('\n');
}
