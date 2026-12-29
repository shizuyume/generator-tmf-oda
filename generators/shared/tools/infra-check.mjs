#!/usr/bin/env node
/**
 * deploy/infra/ (RabbitMQ and Keycloak): what is in the files, without Docker. Every port is open to this
 * computer only, no secret is written down, and the realm has the roles and the address of the application.
 *
 *   node generators/shared/tools/infra-check.mjs
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { GENERATORS } from '../paths.mjs';
import { loadDomain } from '../ir/domain.mjs';
import { infraFiles } from '../infra/infra.mjs';

const yaml = createRequire(path.join(GENERATORS, 'package.json'))('js-yaml');
let failures = 0, checks = 0;
const say = (ok, label, detail) => { checks += 1; if (ok) return; failures += 1; console.log(`FAIL  ${label}${detail === undefined ? '' : `\n        ${JSON.stringify(detail)}`}`); };
const equal = (label, got, wanted) => say(isDeepStrictEqual(got, wanted), label, { got, wanted });

const ir = loadDomain(path.join(GENERATORS, 'be-go', 'internal', 'domain', 'testdata', 'inspection.domain.yaml'));
const model = (more = {}) => ({ name: 'shop', title: 'Toko', language: 'id', port: 4800, components: [{ id: 'people', ir }], identity: { login: 'people', sso: { kind: 'oidc', roles: { 'kepala-gudang': 'role-check' } } }, ...more });

const files = infraFiles(model());
const compose = yaml.load(files.get('compose.yaml'));
equal('it has both', Object.keys(compose.services), ['rabbitmq', 'keycloak']);
for (const [name, s] of Object.entries(compose.services)) {
  say(s.ports.every((p) => /^127\.0\.0\.1:\d+:\d+$/.test(p)), `${name}: only this computer can connect`, s.ports);
  say(/:\d+\.\d+\.\d+(-management)?$/.test(s.image), `${name}: one version, not the newest of the day`, s.image);
  say(s.mem_limit && s.restart === 'no', `${name}: it takes a limited part of the memory and does not start by itself`);
  for (const [key, value] of Object.entries(s.environment)) if (/PASS|SECRET/.test(key)) say(/^\$\{[A-Z_]+:\?.+\}$/.test(value), `${name}.${key} comes from .env, and is asked for when it is missing`, value);
}
const wanted = [...files.get('compose.yaml').matchAll(/\$\{([A-Z_]+):\?/g)].map(([, v]) => v).sort();
equal('.env.example has each of them once, without a value', [...files.get('.env.example').matchAll(/^([A-Z_]+)=(\S*)/gm)].map(([, k, v]) => [k, v]).sort(), [...new Set(wanted)].map((k) => [k, '']));

const realm = JSON.parse(files.get('keycloak/shop-realm.json'));
const roles = ir.resources.find((r) => r.name === 'Role').seedExamples.map((e) => e.value);
equal('the realm has the roles of the application, by the names they have there', realm.roles.realm.map((r) => r.name), roles.map((r) => (r.id === 'role-check' ? 'kepala-gudang' : r.id)));
say(realm.roles.realm.every((r) => r.description), 'and says what they are called');
const [client] = realm.clients;
equal('the application is the only client, and only from its own address', [realm.clients.length, client.clientId, client.redirectUris, client.webOrigins], [1, 'shop', ['http://127.0.0.1:4800/bff/callback'], []]);
say(client.standardFlowEnabled && !client.publicClient && !client.implicitFlowEnabled && !client.directAccessGrantsEnabled && !client.serviceAccountsEnabled && client.attributes['pkce.code.challenge.method'] === 'S256', 'it signs people in with a code and PKCE, and no other way', client);
const mapper = client.protocolMappers[0].config;
equal('the ID token says the roles where the application looks for them', [mapper['claim.name'], mapper['id.token.claim'], mapper.multivalued], ['roles', 'true', 'true']);
say(realm.bruteForceProtected && !realm.registrationAllowed && !realm.editUsernameAllowed && realm.accessTokenLifespan <= 300, 'nobody registers themselves, or takes the name of another', realm);
const [first] = realm.users;
equal('the first person has their role, and a password for one time', [first.username, first.realmRoles, first.credentials], ['ana', ['role-admin'], [{ type: 'password', value: '${FIRST_USER_PASSWORD}', temporary: true }]]);
for (const [name, text] of files) {
  // (.env.example was read above: each of its values is empty)
  if (name !== '.env.example') for (const [, key, value] of text.matchAll(/"?(\w*(?:password|secret|pass)\w*)"?[ \t]*[:=][ \t]*"?([^\s",}]+)/gi)) {
    say(/^(\$\{|<|\\?\$\{|true|false|client-secret|length|isi|of|the|for)/.test(value) || /Allowed|Policy/.test(key), `${name}: no secret is written down`, [key, value]);
  }
  say(!text.includes('undefined') || name.endsWith('realm.json'), `${name}: nothing is missing`);
}
const steps = files.get('LANGKAH.md');
for (const part of ['docker compose up -d', 'OIDC_ISSUER=http://localhost:8080/realms/shop', 'RABBITMQ_URL=amqp://shop:', 'PUBLIC_URL=http://127.0.0.1:4800', '| `kepala-gudang` |']) say(steps.includes(part), `the steps say ${part}`);

// ── without people of its own there is nobody for Keycloak ──
const alone = infraFiles(model({ identity: { login: null } }));
equal('without a component that keeps people: only RabbitMQ', Object.keys(yaml.load(alone.get('compose.yaml')).services), ['rabbitmq']);
say(![...alone].some(([name, text]) => /keycloak|OIDC/i.test(name + text)), 'and no word about Keycloak');
say(infraFiles(model({ language: 'en' })).get('README.md').includes('docker compose up -d'), 'in English when the application is');
equal('the same input gives the same files', [...infraFiles(model())], [...files]);

console.log(failures ? `${failures} of ${checks} checks failed` : `PASS  ${checks} checks of deploy/infra (contents only; Docker was not started)`);
process.exit(failures ? 1 : 0);
