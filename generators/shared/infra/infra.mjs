/**
 * deploy/infra/: what an application can use beside its own program, in Docker on this computer. RabbitMQ
 * carries events between several services, and at Keycloak people sign in. Its realm is made from the roles of
 * the application, so nothing has to be typed over. Secrets are never in these files: they come from .env.
 */
const IMAGES = { rabbitmq: 'rabbitmq:4.4.2-management', keycloak: 'quay.io/keycloak/keycloak:26.8.4' };
const KEYCLOAK_PORT = 8080;

/** The component that keeps the people, with its roles and its first person; null when there is none. */
function peopleOf(model) {
  const people = model.components.find((c) => c.id === model.identity?.login);
  const access = people?.ir?.app?.access;
  if (!access?.login) return null;
  const records = (name) => people.ir.resources.find((r) => r.name === name)?.seedExamples.map((e) => e.value) ?? [];
  const nameOf = (r) => r.name ?? r.id;
  const roles = records(access.role.resource).map((r) => ({ id: r.id, title: nameOf(r) }));
  const grants = records(access.grant.resource);
  const [first] = records(access.login.resource);
  const refId = (v) => (v && typeof v === 'object' ? v.id : v);
  return {
    roles,
    first: first && {
      login: first[access.login.name], name: first[access.login.display] ?? first[access.login.name],
      roles: grants.filter((g) => refId(g[access.grant.user]) === first.id).map((g) => refId(g[access.grant.role])),
    },
  };
}

/** The realm of Keycloak: the roles people can have, and the application as the only one that asks. */
export function realmOf(model) {
  const people = peopleOf(model);
  if (!people) return null;
  // what a role is called there, when solution.yaml says that it has another name
  const theirs = Object.fromEntries(Object.entries(model.identity.sso?.roles ?? {}).map(([there, here]) => [here, there]));
  const role = (id) => theirs[id] ?? id;
  const [firstName, ...rest] = (people.first?.name ?? '').split(' ');
  return {
    realm: model.name, displayName: model.title, enabled: true, sslRequired: 'external',
    registrationAllowed: false, editUsernameAllowed: false, resetPasswordAllowed: false, loginWithEmailAllowed: false,
    bruteForceProtected: true, failureFactor: 5, waitIncrementSeconds: 60, maxFailureWaitSeconds: 900,
    passwordPolicy: 'length(10) and notUsername(undefined)',
    accessTokenLifespan: 300, ssoSessionIdleTimeout: 1800, ssoSessionMaxLifespan: 43200,
    internationalizationEnabled: true, supportedLocales: ['id', 'en'], defaultLocale: model.language ?? 'id',
    roles: { realm: people.roles.map(({ id, title }) => ({ name: role(id), description: title })) },
    clients: [{
      clientId: model.name, name: model.title, protocol: 'openid-connect', enabled: true,
      publicClient: false, clientAuthenticatorType: 'client-secret', secret: '${OIDC_CLIENT_SECRET}',
      standardFlowEnabled: true, implicitFlowEnabled: false, directAccessGrantsEnabled: false, serviceAccountsEnabled: false,
      redirectUris: [`http://127.0.0.1:${model.port}/bff/callback`], webOrigins: [],
      attributes: { 'pkce.code.challenge.method': 'S256' },
      protocolMappers: [{
        name: 'roles', protocol: 'openid-connect', protocolMapper: 'oidc-usermodel-realm-role-mapper', consentRequired: false,
        config: { 'claim.name': 'roles', 'jsonType.label': 'String', multivalued: 'true', 'id.token.claim': 'true', 'access.token.claim': 'true', 'userinfo.token.claim': 'false' },
      }],
    }],
    users: people.first ? [{
      username: people.first.login, enabled: true, firstName, lastName: rest.join(' ') || firstName, realmRoles: [...new Set(people.first.roles)].map(role),
      credentials: [{ type: 'password', value: '${FIRST_USER_PASSWORD}', temporary: true }],
    }] : [],
  };
}

const compose = (model, realm) => `# RabbitMQ${realm ? ' and Keycloak' : ''} for ${model.title}, on this computer only. Generated: change solution.yaml instead.
# Every port is open to this computer alone, and every password comes from .env next to this file.
name: ${model.name}-infra

services:
  rabbitmq:
    image: ${IMAGES.rabbitmq}
    hostname: rabbitmq                          # its data belongs to this name
    environment:
      RABBITMQ_DEFAULT_USER: ${model.name}
      RABBITMQ_DEFAULT_PASS: \${RABBITMQ_PASSWORD:?isi RABBITMQ_PASSWORD di .env}
      RABBITMQ_DEFAULT_VHOST: ${model.name}
    ports:
      - "127.0.0.1:5672:5672"                   # events
      - "127.0.0.1:15672:15672"                 # its own page
    volumes:
      - rabbitmq:/var/lib/rabbitmq
      - ./rabbitmq/limits.conf:/etc/rabbitmq/conf.d/20-limits.conf:ro
    healthcheck:
      test: ["CMD", "rabbitmq-diagnostics", "-q", "check_running"]
      interval: 15s
      timeout: 10s
      retries: 10
    mem_limit: 512m
    restart: "no"                               # nothing starts by itself with the computer
${realm ? `
  keycloak:
    image: ${IMAGES.keycloak}
    command: ["start-dev", "--import-realm"]    # for this computer; production needs https and a database of its own
    environment:
      KC_BOOTSTRAP_ADMIN_USERNAME: admin
      KC_BOOTSTRAP_ADMIN_PASSWORD: \${KEYCLOAK_ADMIN_PASSWORD:?isi KEYCLOAK_ADMIN_PASSWORD di .env}
      KC_HEALTH_ENABLED: "true"
      JAVA_OPTS_KC_HEAP: "-XX:MaxRAMPercentage=60"
      OIDC_CLIENT_SECRET: \${OIDC_CLIENT_SECRET:?isi OIDC_CLIENT_SECRET di .env}
      FIRST_USER_PASSWORD: \${FIRST_USER_PASSWORD:?isi FIRST_USER_PASSWORD di .env}
    ports:
      - "127.0.0.1:${KEYCLOAK_PORT}:8080"
    volumes:
      - keycloak:/opt/keycloak/data
      - ./keycloak/${model.name}-realm.json:/opt/keycloak/data/import/${model.name}-realm.json:ro
    mem_limit: 1g
    restart: "no"
` : ''}
volumes:
  rabbitmq:
${realm ? '  keycloak:\n' : ''}`;

const example = (realm) => `# Copy to .env in this folder and fill in. .env is never committed.
# A good password: node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
RABBITMQ_PASSWORD=
${realm ? `KEYCLOAK_ADMIN_PASSWORD=   # of the page where Keycloak is administered (user: admin)
OIDC_CLIENT_SECRET=        # the same as OIDC_CLIENT_SECRET in the .env of the application
FIRST_USER_PASSWORD=       # for the first sign-in of ${realm.users[0]?.username ?? 'the first person'}; Keycloak asks for a new one
` : ''}`;

const limits = `# A computer that does other things as well: take little, and stop taking messages before the disk is full.
vm_memory_high_watermark.absolute = 256MB
disk_free_limit.absolute = 1GB
`;

const steps = {
  id: (model, realm) => `# Menjalankan RabbitMQ${realm ? ' dan Keycloak' : ''} untuk ${model.title}

Aplikasi ini berjalan **tanpa** keduanya: orang masuk dengan kata sandi, dan kejadian diteruskan lewat database. Pasang bila memang diperlukan.

| | Diperlukan bila |
|---|---|
| RabbitMQ | aplikasinya dijalankan sebagai beberapa service dengan database terpisah |
${realm ? '| Keycloak | orang masuk dengan satu akun untuk beberapa aplikasi (SSO) |\n' : ''}
## 1. Menyiapkan

1. Pasang Docker Desktop, lalu jalankan. Keduanya memakai paling banyak ${realm ? '1,5 GB' : '512 MB'} memori.
2. Salin \`.env.example\` menjadi \`.env\` di folder ini, lalu isi semua kata sandinya. Aturannya ada di file itu.

## 2. Menjalankan

\`\`\`powershell
docker compose up -d
\`\`\`
\`\`\`powershell
docker compose ps
\`\`\`

Tunggu sampai \`rabbitmq\` tertulis \`healthy\`${realm ? `, dan http://localhost:${KEYCLOAK_PORT} bisa dibuka` : ''}. Yang pertama kali bisa memakan beberapa menit karena image-nya diunduh.

## 3. Menyambungkan aplikasi

Isi \`.env\` aplikasi (bukan yang di folder ini), lalu jalankan ulang aplikasinya.

\`\`\`
RABBITMQ_URL=amqp://${model.name}:<RABBITMQ_PASSWORD>@127.0.0.1:5672/${model.name}
${realm ? `OIDC_ISSUER=http://localhost:${KEYCLOAK_PORT}/realms/${model.name}
OIDC_CLIENT_ID=${model.name}
OIDC_CLIENT_SECRET=<sama dengan OIDC_CLIENT_SECRET di folder ini>
PUBLIC_URL=http://127.0.0.1:${model.port}
` : ''}\`\`\`

RabbitMQ baru dipakai bila \`messaging.broker\` di \`solution.yaml\` bernilai \`rabbitmq\`, atau \`auto\` dengan beberapa service.
${realm ? `
## 4. Orang dan perannya

- Orang harus terdaftar di **dua tempat**: di Keycloak (untuk masuk) dan di halaman orang milik aplikasi (untuk haknya). Pengenal masuk di aplikasi = *username* di Keycloak. Yang belum terdaftar di aplikasi mendapat pesan yang mengatakan itu.
- Orang pertama, \`${realm.users[0]?.username ?? '-'}\`, sudah ada di keduanya. Kata sandinya \`FIRST_USER_PASSWORD\`, dan harus langsung diganti.
- Peran di bawah sudah dibuat di Keycloak. Peran yang diberikan di sana berlaku di samping peran yang diberikan di aplikasi, paling lambat 5 menit kemudian.

| Peran di Keycloak | Artinya |
|---|---|
${realm.roles.realm.map((r) => `| \`${r.name}\` | ${r.description} |`).join('\n')}

Menambah orang: buka http://localhost:${KEYCLOAK_PORT}/admin, masuk sebagai \`admin\`, pilih realm \`${model.name}\`, lalu *Users*.

**Kembali memakai kata sandi aplikasi:** kosongkan \`OIDC_ISSUER\`, lalu jalankan ulang aplikasinya. Peran dari Keycloak berhenti berlaku saat itu juga.
` : ''}
## ${realm ? 5 : 4}. Menghentikan

\`\`\`powershell
docker compose stop
\`\`\`

Datanya tetap ada. \`docker compose down --volumes\` menghapus semuanya, termasuk ${realm ? 'orang di Keycloak' : 'pesan yang belum terkirim'}.

## Untuk server sungguhan

Berkas ini hanya untuk satu komputer. Di server, ${realm ? 'Keycloak dijalankan dengan `start`, https, dan database sendiri; ' : ''}kata sandi disimpan di penyimpan rahasia, dan \`SESSION_COOKIE_SECURE=true\`.
`,
};
steps.en = (model, realm) => `# RabbitMQ${realm ? ' and Keycloak' : ''} for ${model.title}

The application runs **without** them: people sign in with a password, and events go through the database.

1. Install Docker Desktop and start it. Copy \`.env.example\` to \`.env\` in this folder and fill it in.
2. \`docker compose up -d\`, then \`docker compose ps\` until \`rabbitmq\` is \`healthy\`${realm ? ` and http://localhost:${KEYCLOAK_PORT} opens` : ''}.
3. Put this into the \`.env\` of the application and start it again:

\`\`\`
RABBITMQ_URL=amqp://${model.name}:<RABBITMQ_PASSWORD>@127.0.0.1:5672/${model.name}
${realm ? `OIDC_ISSUER=http://localhost:${KEYCLOAK_PORT}/realms/${model.name}
OIDC_CLIENT_ID=${model.name}
OIDC_CLIENT_SECRET=<the same as in this folder>
PUBLIC_URL=http://127.0.0.1:${model.port}
` : ''}\`\`\`
${realm ? `
People have to be known in two places: at Keycloak, to sign in, and in the application, for their rights. The login there is the *username* here. Roles that are given at Keycloak count beside those that are given in the application: ${realm.roles.realm.map((r) => `\`${r.name}\` (${r.description})`).join(', ')}. Without \`OIDC_ISSUER\` people sign in with a password again.
` : ''}
\`docker compose stop\` keeps the data; \`docker compose down --volumes\` deletes it. These files are for one computer: a server needs https${realm ? ', `start` instead of `start-dev`, and a database for Keycloak' : ''}.
`;

/** @returns {Map<string, string>} path below deploy/infra/ → text */
export function infraFiles(model) {
  const realm = realmOf(model);
  const files = new Map([
    ['compose.yaml', compose(model, realm)],
    ['.env.example', example(realm)],
    ['.gitignore', '.env\n'],
    ['rabbitmq/limits.conf', limits],
    [model.language === 'en' ? 'README.md' : 'LANGKAH.md', (steps[model.language] ?? steps.id)(model, realm)],
  ]);
  if (realm) files.set(`keycloak/${model.name}-realm.json`, `${JSON.stringify(realm, null, 2)}\n`);
  return files;
}
