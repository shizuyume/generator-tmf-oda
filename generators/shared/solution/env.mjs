import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The .env of a solution (results/solutions/<name>/.env): one for the whole application, read by `tmfgen solution
 * run` as neudela-go-live.mjs reads that of a service. Its secrets are never shown: every text run prints goes
 * through mask.
 */

/** KEY=value lines: quotes, trailing ` # comments` and ${OTHER} references, as a shell reads them. */
export function readEnv(text) {
  const env = {};
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_]\w*)=(.*)$/.exec(line);
    if (!m) continue;
    const raw = m[2].trim();
    const quoted = /^(["'])(.*)\1\s*(?:#.*)?$/.exec(raw);
    const value = quoted ? quoted[2] : raw.replace(/(^|\s)#.*$/, '').trim();
    env[m[1]] = quoted?.[1] === "'" ? value : value.replace(/\$\{(\w+)\}/g, (_m, k) => env[k] ?? process.env[k] ?? '');
  }
  return env;
}

/** Keys whose values are secret by their name. */
export const SECRET = /SECRET|PASSWORD|PASS$|TOKEN|CREDENTIAL|PRIVATE|(^|_)KEY(_|$)/i;

/** The password in an address such as postgres://user:password@host/db, as it is written and as it is meant. */
function passwordsIn(value) {
  const m = /^[a-z][a-z0-9+.-]*:\/\/[^/@\s:]*:([^@/\s]+)@/i.exec(value);
  if (!m) return [];
  let meant = m[1];
  try {
    meant = decodeURIComponent(m[1]);
  } catch { /* written as it is meant */ }
  return [m[1], meant];
}

/** The values that are never shown: those of secret keys, and the passwords in addresses. */
export function secretsOf(env, more = []) {
  const out = new Set(more);
  for (const [key, value] of Object.entries(env)) {
    if (!value) continue;
    if (SECRET.test(key)) out.add(value);
    for (const p of passwordsIn(value)) out.add(p);
  }
  return [...out].filter((s) => s.length >= 3).sort((a, b) => b.length - a.length);
}

/** A function that masks the secrets in a text. */
export const maskOf = (secrets) => (text) => secrets.reduce((out, secret) => out.split(secret).join('•••'), String(text ?? ''));

/** Settings that run gives every process itself: a value in .env would be wrong for all but one of them. */
export const OWN = ['SERVICE_NAME', 'PORT', 'COMPONENTS', 'PEERS', 'AUTH_MODE', 'BROKER', 'RUN_WITH_PARENT'];

const PLACEHOLDER = /USER:PASSWORD@/;
export const MIN_SECRET = 32;
export const MIN_KEY = 16;

/** What the address of one of several databases is called in .env: DATABASE_URL_SHOP_FRONT is that of shop_front. */
export const ofDatabase = (key, database) => `${key}_${database.toUpperCase()}`;

/**
 * The address of a database: the one .env names. With one for each service that is the server and the account, and the
 * database has its own name there, unless .env has an address for it alone (ofDatabase): one that was there before.
 */
export function databaseURL(values, key, database, several) {
  const url = values[key];
  if (several && values[ofDatabase(key, database)]) return values[ofDatabase(key, database)];
  if (!url || !several) return url;
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

/**
 * Both addresses of a database, for whatever runs on it. The migrations go where the data is: a database with an address
 * of its own is migrated there, and not at the server MIGRATE_DATABASE_URL names for the others, unless
 * MIGRATE_DATABASE_URL_<DATABASE> names an account for it.
 */
export function addressesOf(values, database, several) {
  const own = databaseURL(values, 'DATABASE_URL', database, several);
  const elsewhere = several && values[ofDatabase('DATABASE_URL', database)] && !values[ofDatabase('MIGRATE_DATABASE_URL', database)];
  return { DATABASE_URL: own, MIGRATE_DATABASE_URL: (!elsewhere && databaseURL(values, 'MIGRATE_DATABASE_URL', database, several)) || own };
}

/**
 * The .env of a solution, read and looked at. Nothing is missing when problems is empty.
 *
 * @returns {{ file, values, problems: { what, fix }[], warnings: string[], made: string[], secrets: string[], mask }}
 *   made: what run filled in for one run (an empty ENTRY_SECRET)
 */
export function solutionEnv(out, model) {
  const file = path.join(out, '.env');
  const problems = [];
  const warnings = [];
  const made = [];
  const rel = (f) => (path.relative(process.cwd(), f) || '.').split(path.sep).join('/');
  if (!fs.existsSync(file)) {
    const example = path.join(out, '.env.example');
    problems.push({
      what: `${rel(file)} belum ada`,
      fix: fs.existsSync(example) ? `salin ${rel(example)} menjadi .env di folder itu, lalu isi DATABASE_URL` : `buat file itu, berisi DATABASE_URL=postgres://nama:katasandi@127.0.0.1:5432/${model.services[0].database}?sslmode=disable`,
    });
    return { file, values: {}, problems, warnings, made, secrets: [], mask: (t) => String(t ?? '') };
  }
  const values = readEnv(fs.readFileSync(file, 'utf8'));
  const url = values.DATABASE_URL ?? '';
  if (!url || PLACEHOLDER.test(url)) {
    problems.push({ what: `DATABASE_URL di ${rel(file)} belum diisi`, fix: `alamat PostgreSQL, misalnya postgres://nama:katasandi@127.0.0.1:5432/${model.services[0].database}?sslmode=disable` });
  } else if (!/^postgres(ql)?:\/\/[^/]+/.test(url)) {
    problems.push({ what: `DATABASE_URL di ${rel(file)} bukan alamat PostgreSQL`, fix: 'bentuknya postgres://nama:katasandi@host:5432/database?sslmode=disable' });
  }
  if (!values.ENTRY_SECRET) {
    values.ENTRY_SECRET = crypto.randomBytes(MIN_SECRET).toString('base64url');
    made.push('ENTRY_SECRET');
  }
  for (const key of ['ENTRY_SECRET', 'ENTRY_SECRET_PREVIOUS']) {
    if (values[key] && values[key].length < MIN_SECRET) problems.push({ what: `${key} di ${rel(file)} terlalu pendek`, fix: `paling sedikit ${MIN_SECRET} huruf, atau kosongkan supaya run membuatnya sendiri` });
  }
  for (const key of ['API_KEY', 'API_KEY_PREVIOUS']) {
    if (values[key] && values[key].length < MIN_KEY) problems.push({ what: `${key} di ${rel(file)} terlalu pendek`, fix: `paling sedikit ${MIN_KEY} huruf` });
  }
  if (values.RBAC_FILE && values.RBAC_FILE !== 'none' && !fs.existsSync(path.resolve(out, values.RBAC_FILE))) {
    problems.push({ what: `RBAC_FILE di ${rel(file)} menunjuk ${values.RBAC_FILE}, dan file itu tidak ada`, fix: `alamatnya dihitung dari ${rel(out)}; contohnya backend/configs/rbac.example.yaml` });
  }
  if (values.API_KEY && !values.RBAC_FILE) warnings.push('API_KEY diisi tanpa RBAC_FILE: sistem luar yang memakainya mendapat 403 di semua alamat. RBAC_FILE menyebut apa yang boleh bagi peran api-key');
  for (const key of OWN) if (values[key]) warnings.push(`${key} di .env tidak dipakai: run memberi tiap proses nilainya sendiri dari solution.yaml`);
  const secrets = secretsOf(values);
  return { file, values, problems, warnings, made, secrets, mask: maskOf(secrets) };
}

/**
 * .env.example of a solution: only what has to be filled in, without secrets (3.9). run reads .env beside it; the
 * settings of each process are in deploy/local/.
 */
export function envExample(model) {
  const databases = [...new Set(model.services.map((s) => s.database))];
  const several = databases.length > 1;
  const lines = [
    `# What \`tmfgen solution run\` needs for ${model.title}. Copy this file to .env in the same folder and fill it in;`,
    '# .env is never committed, and the secrets are only there. What each process gets besides is in deploy/local/.',
    '',
    several
      ? `# PostgreSQL. Every service has a database of its own (${databases.join(', ')}): this address names the server and the`
      : `# PostgreSQL. The database has to exist: \`tmfgen solution run <app> --create-database\` makes it.`,
    ...(several ? ['# account, and run puts the name of each database in it. `run --create-database` makes them. One that is there under another',
      `# name or elsewhere has an address of its own: ${databases.map((d) => ofDatabase('DATABASE_URL', d)).join(', ')}`] : []),
    `DATABASE_URL=postgres://USER:PASSWORD@127.0.0.1:5432/${databases[0]}?sslmode=disable`,
    '# An account that may change tables, for the migrations; empty = DATABASE_URL',
    ...(several ? [`# A database with an address of its own is migrated there; its account: ${databases.map((d) => ofDatabase('MIGRATE_DATABASE_URL', d)).join(', ')}`] : []),
    'MIGRATE_DATABASE_URL=',
    '',
    `# Signs what the processes ask one another: at least ${MIN_SECRET} characters. Empty = a new one for every run`,
    'ENTRY_SECRET=',
    '',
    `# Outside systems: their key (at least ${MIN_KEY} characters), and a file that says what the role api-key may do`,
    '# (as backend/configs/rbac.example.yaml, from this folder). Without RBAC_FILE they get 403 everywhere.',
    'API_KEY=',
    'RBAC_FILE=',
  ];
  if (model.identity.login) lines.push('', '# The password of the people that `run --seed` puts in, so that they can sign in (at least 10 characters)', 'SEED_PASSWORD=');
  if (model.broker === 'rabbitmq') lines.push('', '# Events between the services: RabbitMQ, one virtual host for this application (deploy/infra/). Without it:', '# `run --broker none`', 'RABBITMQ_URL=');
  if (model.identity.sso) lines.push('', '# People sign in at an OpenID Connect provider such as Keycloak (deploy/infra/); empty = here, with a password', 'OIDC_ISSUER=', `OIDC_CLIENT_ID=${model.name}`, 'OIDC_CLIENT_SECRET=');
  if (model.identity.provider === 'sso') lines.push('', '# People sign in at the gateway of the company: where its keys are, and what its tokens say', 'JWT_JWKS_URL=', 'JWT_ISSUER=', 'JWT_AUDIENCE=');
  lines.push('', '# Signs notifications to subscribers of the hubs: at least 16 characters', 'WEBHOOK_SECRET=');
  return `${lines.join('\n')}\n`;
}
