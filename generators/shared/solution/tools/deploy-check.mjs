#!/usr/bin/env node
/**
 * deploy/ of a solution (01-yaml-aplikasi.md, T8), without Docker or Kubernetes: every setting is one the program
 * knows (config.go.tmpl), nothing secret is written down, each process opens one public port, the ports, COMPONENTS and
 * PEERS are those of the model, each component is in exactly one service, and /metrics always has a port of its own.
 * The security settings are those of a service on its own, the same input gives the same files, and a file changed by
 * hand is a conflict, as with the code.
 *
 *   node generators/shared/solution/tools/deploy-check.mjs
 *
 * Needs neither Go nor documents/: the components are two domains and the orchestrator, in four shapes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { GENERATORS, WORK } from '../../paths.mjs';
import { infraFiles } from '../../infra/infra.mjs';
import { checkSolution } from '../check.mjs';
import { addressesOf, readEnv, SECRET } from '../env.mjs';
import { authOf } from '../model.mjs';
import { METRICS_PORT } from '../processes.mjs';
import { written } from '../report.mjs';
import { portalOf } from '../../../fe-neudela/tools/portalKit.mjs';
import * as deploy from '../steps/deploy.mjs';

const yaml = createRequire(path.join(GENERATORS, 'package.json'))('js-yaml');
let failures = 0;
let checks = 0;
const say = (ok, label, detail) => {
  checks += 1;
  if (ok) return true;
  failures += 1;
  console.log(`FAIL  ${label}${detail === undefined ? '' : `\n        ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  return false;
};
const equal = (label, got, wanted) => say(isDeepStrictEqual(got, wanted), label, { got, wanted });

const TEMPLATES = path.join(GENERATORS, 'be-go', 'templates', 'files');
const known = new Set([
  path.join(TEMPLATES, 'platform', 'config', 'config.go.tmpl'),
  path.join(TEMPLATES, 'service', 'solution', 'internal', 'platform', 'config', 'solution.go.tmpl'),
].flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/\br\.\w+\("([A-Z][A-Z0-9_]*)"/g)].map((m) => m[1])));
known.add('GOMEMLIMIT'); // the Go runtime reads it itself
const SECURITY = fs.readFileSync(path.join(TEMPLATES, 'service', 'k8s-deployment.yaml.tmpl'), 'utf8').split('\n')
  .filter((l) => /automountServiceAccountToken|runAsNonRoot|seccompProfile|allowPrivilegeEscalation|readOnlyRootFilesystem|capabilities|maxUnavailable|terminationGracePeriodSeconds|replicas|minAvailable/.test(l))
  .map((l) => l.trim());

const domain = (name) => path.join(GENERATORS, 'be-go', 'internal', 'domain', 'testdata', `${name}.domain.yaml`).split(path.sep).join('/');
const ROOT = path.join(WORK, 'deploy-check');
fs.rmSync(ROOT, { recursive: true, force: true });

const SHAPES = {
  single: 'topology: { mode: single }',
  'per-component': 'topology: { mode: per-component }',
  custom: 'topology:\n  mode: custom\n  database: per-service\n  services:\n    - { name: shop-front, components: [buy, check] }\n    - { name: shop-back, components: [flow] }',
  sso: 'topology: { mode: per-component }\nidentity: { provider: sso }',
};

// ── the migrations of a database go where its data is, whatever the others have ──
{
  const at = (host, db, who = 'app') => `postgres://${who}:x@${host}/${db}`;
  const all = { DATABASE_URL: at('main', 'any'), MIGRATE_DATABASE_URL: at('main', 'any', 'owner') };
  const old = { DATABASE_URL_OLD_SHOP: at('elsewhere', 'legacy') };
  const both = (own, migrate) => ({ DATABASE_URL: own, MIGRATE_DATABASE_URL: migrate });
  equal('an address of its own is where a database is migrated too', addressesOf({ ...all, ...old }, 'old_shop', true), both(at('elsewhere', 'legacy'), at('elsewhere', 'legacy')));
  equal('…with the account that is named for it', addressesOf({ ...all, ...old, MIGRATE_DATABASE_URL_OLD_SHOP: at('elsewhere', 'legacy', 'owner') }, 'old_shop', true), both(at('elsewhere', 'legacy'), at('elsewhere', 'legacy', 'owner')));
  equal('…also when the others have none', addressesOf({ DATABASE_URL: all.DATABASE_URL, ...old, MIGRATE_DATABASE_URL_OLD_SHOP: at('elsewhere', 'legacy', 'owner') }, 'old_shop', true).MIGRATE_DATABASE_URL, at('elsewhere', 'legacy', 'owner'));
  equal('the others are at the server, by their names', addressesOf({ ...all, ...old }, 'shop', true), both(at('main', 'shop'), at('main', 'shop', 'owner')));
  equal('without an account for migrations it is the ordinary one', addressesOf({ DATABASE_URL: all.DATABASE_URL }, 'shop', true), both(at('main', 'shop'), at('main', 'shop')));
  equal('one database is what .env says', addressesOf({ ...all, ...old }, 'old_shop', false), both(all.DATABASE_URL, all.MIGRATE_DATABASE_URL));
}

/** The model of a shape, from a solution.yaml of its own (each in a folder of its own: their ports may be the same). */
async function modelOf(shape) {
  const dir = path.join(ROOT, shape, 'app');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'solution.yaml'), `apiVersion: oda-solution/v1
kind: Solution
name: shop
title: Toko
port: 4840
components:
  - { id: buy, domain: ${domain('procurement')} }
  - { id: check, domain: ${domain('inspection')} }
  - { id: flow, builtin: orchestrator }
${SHAPES[shape]}
`);
  const found = await checkSolution(path.join(dir, 'solution.yaml'), { results: path.join(ROOT, shape, 'results') });
  if (!found.model) throw new Error(`the fixture ${shape} is wrong:\n${written(found)}`);
  return found.model;
}

/** What the step backend says it writes: here only that check keeps files (internal/check/files.go). */
const given = (model, shape, more = {}) => ({ out: path.join(ROOT, shape, 'results', model.name), known: {}, force: false, steps: [], results: { backend: { written: ['internal/check/files.go'], removed: [] } }, ...more });

const envOf = (text) => readEnv(text);
const docs = (text) => yaml.loadAll(text).filter(Boolean);
const credentials = (text) => [...text.matchAll(/[a-z][a-z0-9+.-]*:\/\/([^\s/@:]+):([^\s/@]+)@/gi)].filter(([, , pass]) => !/^(PASSWORD|<[^>]+>|\$\{[^}]+\})$/.test(pass));

// ── pages from apps at other sites: the front door says so, whoever starts it; the others know nothing of it ──
{
  const model = await modelOf('custom');
  model.portal = { layout: { file: 'portal.layout.yaml' }, remotes: { buy: { entry: 'https://apps.example.com/buy/remoteEntry.js' }, check: { entry: '/apps/check/remoteEntry.js' } } };
  const procs = deploy.deployed(model, given(model, 'custom'));
  const files = deploy.deployFiles(model, { procs, portal: false });
  equal('the front door takes scripts from the sites the portal names, and nobody else does', [...files].filter(([, text]) => text.includes('PORTAL_REMOTES')).map(([f, text]) => [f, /PORTAL_REMOTES[^\n]*?(https?:[^\s"',}]+)/.exec(text)[1]]).sort(),
    [['docker/shop.env', 'https://apps.example.com'], ['k8s/shop.yaml', 'https://apps.example.com'], ['local/shop.env', 'https://apps.example.com']]);
}

for (const shape of Object.keys(SHAPES)) {
  const model = await modelOf(shape);
  const g = given(model, shape);
  const procs = deploy.deployed(model, g);
  const files = deploy.deployFiles(model, { procs, portal: false });
  const at = (file) => files.get(file) ?? '';
  const label = (what) => `${shape}: ${what}`;
  const services = procs.filter((p) => p.role === 'service');
  const door = procs.find((p) => p.role !== 'service');
  const owner = (id) => model.services.find((s) => s.components.includes(id));

  // ── the processes are those of the model ──
  equal(label('a process for each service of the model, with its port and components'), services.map((p) => [p.name, p.port, p.components]).sort(),
    model.services.map((s) => [s.name, s.port, s.components]).sort());
  say(model.services.length > 1 ? door?.port === model.entry.port && door.name === model.name : !door, label('a front door of its own only when there are several services, at the port of the application'), procs.map((p) => p.name));
  if (door) say(door.after.length === services.length && procs.at(-1) === door, label('the front door starts last'), door.after);
  const first = (p) => p.components.some((id) => id === model.identity.login || id === 'flow');
  say(services.every((p) => first(p) || p.after.every((a) => procs.find((q) => q.name === a && first(q)))), label('the orchestrator and where people sign in start first'), services.map((p) => [p.name, p.after]));

  // ── every environment says the same of each process ──
  const settings = {};
  for (const where of ['local', 'docker', 'k8s']) {
    settings[where] = Object.fromEntries(procs.map((p) => {
      if (where === 'k8s') {
        const deployment = docs(at(`k8s/${p.name}.yaml`)).find((d) => d.kind === 'Deployment');
        return [p.name, Object.fromEntries((deployment?.spec.template.spec.containers[0].env ?? []).map((e) => [e.name, e.value]))];
      }
      return [p.name, envOf(at(`${where}/${p.name}.env`))];
    }));
    const all = settings[where];
    for (const p of procs) {
      const s = all[p.name];
      const unknown = Object.keys(s).filter((k) => !known.has(k));
      say(!unknown.length, label(`${where}/${p.name}: every setting is one the program knows`), unknown);
      say(!Object.keys(s).some((k) => SECRET.test(k)) && !credentials(Object.values(s).join('\n')).length, label(`${where}/${p.name}: nothing secret`), s);
      equal(label(`${where}/${p.name}: its port`), s.PORT, String(p.port));
      const peers = Object.fromEntries((s.PEERS ?? '').split(',').filter(Boolean).map((x) => x.split('=')));
      const wanted = Object.fromEntries(model.components.map((c) => c.id).filter((id) => !p.components.includes(id)).map((id) => {
        const s2 = owner(id);
        return [id, where === 'local' ? `http://127.0.0.1:${s2.port}` : `http://${s2.name}:${s2.port}`];
      }));
      equal(label(`${where}/${p.name}: PEERS name every other component, where it is`), peers, wanted);
      if (p.role === 'service') {
        equal(label(`${where}/${p.name}: COMPONENTS`), s.COMPONENTS, p.components.join(','));
        equal(label(`${where}/${p.name}: AUTH_MODE`), s.AUTH_MODE, authOf(model.identity, p.components));
        equal(label(`${where}/${p.name}: BROKER`), s.BROKER, model.broker);
        if (where === 'local') say(s.METRICS_ENABLED === 'false' && !s.METRICS_PORT && s.GOMEMLIMIT === '96MiB' && s.DB_MAX_OPEN === '5', label(`local/${p.name}: takes little, and has no /metrics (3.12)`), s);
        else say(s.METRICS_PORT === String(METRICS_PORT) && s.METRICS_PORT !== s.PORT, label(`${where}/${p.name}: /metrics at a port of its own`), s);
        say(!p.files || s.FILES_DIR, label(`${where}/${p.name}: where it keeps files`), s);
      } else {
        say(!s.COMPONENTS && !s.FILES_DIR && !s.METRICS_PORT, label(`${where}/${p.name}: the front door serves no component`), s);
        equal(label(`${where}/${p.name}: AUTH_MODE of the front door`), s.AUTH_MODE, model.identity.provider === 'sso' ? 'jwt' : 'entry');
      }
    }
    const served = procs.flatMap((p) => (all[p.name].COMPONENTS ?? '').split(',').filter(Boolean));
    equal(label(`${where}: each component in exactly one service`), [...served].sort(), model.components.map((c) => c.id).sort());
  }

  // ── Kubernetes: one public port, and the settings of a service on its own ──
  for (const p of procs) {
    const text = at(`k8s/${p.name}.yaml`);
    const [deployment, service, budget] = docs(text);
    say(deployment?.kind === 'Deployment' && service?.kind === 'Service' && budget?.kind === 'PodDisruptionBudget', label(`k8s/${p.name}: a Deployment, its Service and a disruption budget`), [deployment?.kind, service?.kind, budget?.kind]);
    if (!service) continue;
    const c = deployment.spec.template.spec.containers[0];
    equal(label(`k8s/${p.name}: the Service opens one port, the public one`), service.spec.ports.map((x) => [x.port, x.targetPort]), [[p.port, 'http']]);
    equal(label(`k8s/${p.name}: the container has http${p.role === 'service' ? ' and metrics' : ''}`), c.ports.map((x) => [x.name, x.containerPort]),
      [['http', p.port], ...(p.role === 'service' ? [['metrics', METRICS_PORT]] : [])]);
    equal(label(`k8s/${p.name}: the same image, and what it runs`), [c.image, c.args], [`${model.name}:VERSION`, p.args]);
    equal(label(`k8s/${p.name}: secrets only from Secrets`), c.envFrom.map((x) => x.secretRef.name), [`${model.name}-env`, ...(p.database ? [`${p.database.replaceAll('_', '-')}-database`] : [])]);
    const missing = SECURITY.filter((line) => !text.includes(line));
    say(!missing.length, label(`k8s/${p.name}: the security settings of k8s-deployment.yaml.tmpl`), missing);
    say(!p.files || (deployment.spec.template.spec.volumes?.[0]?.persistentVolumeClaim?.claimName === `${p.database.replaceAll('_', '-')}-files` && /fsGroup: 65532/.test(text)), label(`k8s/${p.name}: the volume of the files of its database`));
  }
  const jobs = docs(at('k8s/migrate.yaml'));
  const databases = [...new Set(services.map((p) => p.database))];
  equal(label('k8s/migrate.yaml: one Job for each database'), jobs.map((j) => [j.kind, j.metadata.name]), databases.map((d) => ['Job', `${d.replaceAll('_', '-')}-migrate`]));
  for (const [i, job] of jobs.entries()) {
    const spec = job.spec.template.spec;
    const steps = [...(spec.initContainers ?? []), ...spec.containers];
    const components = model.components.map((c) => c.id).filter((id) => services.some((p) => p.database === databases[i] && p.components.includes(id)));
    const flows = model.broker === 'rabbitmq' && components.includes('flow');
    equal(label(`${job.metadata.name}: the migrations of its components${flows ? ', then the queues of the flows' : ''}`), steps.map((s) => [s.args, s.env.find((e) => e.name === 'COMPONENTS').value]),
      [[['migrate', 'up'], components.join(',')], ...(flows ? [[['flows', 'queues'], components.join(',')]] : [])]);
    say(spec.automountServiceAccountToken === false && spec.securityContext.runAsNonRoot && steps.every((s) => s.securityContext.readOnlyRootFilesystem && s.securityContext.allowPrivilegeEscalation === false), label(`${job.metadata.name}: the security settings`));
    say(steps.every((s) => s.env.every((e) => known.has(e.name) && !SECRET.test(e.name))), label(`${job.metadata.name}: settings known, nothing secret`));
  }
  equal(label('k8s/files.yaml: a volume for each database whose components keep files'), docs(at('k8s/files.yaml')).map((d) => d.metadata.name),
    [...new Set(services.filter((p) => p.files).map((p) => `${p.database.replaceAll('_', '-')}-files`))]);

  // ── Docker ──
  const compose = yaml.load(at('compose.yaml'));
  const published = Object.entries(compose.services).filter(([, s]) => s.ports);
  equal(label('compose.yaml: only the front door is published, at one port of this computer'), published.map(([name, s]) => [name, s.ports]), [[(door ?? services[0]).name, [`127.0.0.1:${model.port}:${model.port}`]]]);
  for (const [name, s] of Object.entries(compose.services)) {
    const unknown = Object.keys(s.environment ?? {}).filter((k) => !known.has(k));
    say(!unknown.length, label(`compose ${name}: every setting is one the program knows`), unknown);
    const literal = Object.entries(s.environment ?? {}).filter(([k, v]) => !['COMPONENTS', 'BROKER'].includes(k) && !/^\$\{[A-Z][A-Z0-9_]*:[?-][^}]*\}$/.test(v));
    say(!literal.length, label(`compose ${name}: nothing secret is written down, it comes from deploy/.env`), literal);
    say(s.read_only === true && s.cap_drop?.includes('ALL') && s.security_opt?.includes('no-new-privileges:true') && s.restart === 'no' && s.mem_limit, label(`compose ${name}: little room and no new rights`), s);
    say(s.image === `${model.name}:\${VERSION:-dev}`, label(`compose ${name}: the one image`), s.image);
  }
  for (const p of procs) {
    const s = compose.services[p.name];
    if (!say(s, label(`compose: ${p.name} is there`))) continue;
    equal(label(`compose ${p.name}: its settings from docker/`), s.env_file, [`docker/${p.name}.env`]);
    const migrate = p.database && `${p.database.replaceAll('_', '-')}-migrate`;
    say(Object.entries(s.depends_on ?? {}).every(([n, d]) => (n.endsWith('-migrate') || n.endsWith('-queues') ? d.condition === 'service_completed_successfully' : d.condition === 'service_healthy'))
      && (!migrate || s.depends_on?.[migrate]) && p.after.every((a) => s.depends_on?.[a]), label(`compose ${p.name}: after the migrations of its database and the processes before it`), s.depends_on);
    equal(label(`compose ${p.name}: asks itself whether it is ready`), s.healthcheck?.test, ['CMD', `/${model.name}`, 'ready']);
  }
  // the migrations of a database never fall back to the address of another one
  for (const [i, d] of databases.entries()) {
    const mine = databases.length > 1 ? `_${d.toUpperCase()}` : '';
    const job = `${d.replaceAll('_', '-')}-migrate`;
    const { DATABASE_URL, MIGRATE_DATABASE_URL } = compose.services[job].environment;
    say(DATABASE_URL.startsWith(`\${DATABASE_URL${mine}:?`) && MIGRATE_DATABASE_URL === `\${MIGRATE_DATABASE_URL${mine}:-}`, label(`compose ${job}: only the addresses of its own database`), [DATABASE_URL, MIGRATE_DATABASE_URL]);
    const migrate = [...(jobs[i].spec.template.spec.initContainers ?? []), ...jobs[i].spec.template.spec.containers][0];
    say(migrate.envFrom.every((x) => x.secretRef.name.startsWith(`${d.replaceAll('_', '-')}-`)), label(`k8s ${job}: only the Secrets of its own database`), migrate.envFrom);
  }
  const variables = [...new Set([...at('compose.yaml').matchAll(/\$\{([A-Z][A-Z0-9_]*):[?-]/g)].map(([, v]) => v))].sort();
  equal(label('deploy/.env.example has every variable of compose.yaml once, without a value'), [...at('.env.example').matchAll(/^([A-Z][A-Z0-9_]*)=(.*)$/gm)].map(([, k, v]) => [k, v]).sort(), variables.map((v) => [v, '']));
  say(at('.gitignore') === '.env\n', label('deploy/.env is never committed'));
  const dockerfile = at('Dockerfile');
  equal(label('Dockerfile: one port is exposed, that of the application'), [...dockerfile.matchAll(/^EXPOSE (.+)$/gm)].map((m) => m[1]), [String(model.port)]);
  say(/ENTRYPOINT \["\/shop"\]/.test(dockerfile) && /USER nonroot:nonroot/.test(dockerfile) && /ENV HOST=0\.0\.0\.0/.test(dockerfile) && !/^FROM node/m.test(dockerfile), label('Dockerfile: the program, as nonroot, at every network of the container; no portal to build'));
  say(/--chown=65532:65532 \/out\/data \/data/.test(dockerfile) === services.some((p) => p.files), label('Dockerfile: a place for files only when a component keeps them'));
  say(!dockerfile.split('\n').some((l) => /^[A-Z]+ .*\s#/.test(l)), label('Dockerfile: no comment after an instruction (Docker would take it as an argument)'));

  // ── beside deploy/ ──
  const example = envOf(at('../.env.example'));
  say(/^postgres:\/\/USER:PASSWORD@/.test(example.DATABASE_URL) && Object.entries(example).every(([k, v]) => k === 'DATABASE_URL' || k === 'OIDC_CLIENT_ID' || v === ''), label('.env.example: only what has to be filled in, without secrets'), example);
  say(/tmfgen solution run shop/.test(at('../README.md')) && /tmfgen solution stop shop/.test(at('../README.md')), label('README.md: how to run it and stop it'));
  equal(label('.gitignore beside: .env, .run/ and the files people sent'), at('../.gitignore'), '.env\n.run/\ndata/\n');
  equal(label('infra/: RabbitMQ and Keycloak as shared/infra writes them'), [...files].filter(([f]) => f.startsWith('infra/')).map(([f, t]) => [f.slice(6), t]), [...infraFiles(model)]);
  for (const [file, text] of files) {
    say(!credentials(text).length, label(`${file}: no password in an address`), credentials(text).map((m) => m[0]));
    say(!/undefined|\[object Object\]|NaN/.test(text) || file.endsWith('realm.json'), label(`${file}: nothing is missing`));
  }
  equal(label('the same input gives the same files'), [...deploy.deployFiles(model, { procs: deploy.deployed(model, g), portal: false })], [...files]);
}

// ── with a portal it is built into the image, and run shows it at the front door ──
for (const shape of ['single', 'per-component']) {
  const model = { ...(await modelOf(shape)), portal: { layout: { path: 'portal.layout.yaml' } } };
  const label = (what) => `${shape}, with a portal: ${what}`;
  const g = given(model, shape);
  const procs = deploy.deployed(model, g);
  const files = deploy.deployFiles(model, { procs, portal: true });
  const dockerfile = files.get('Dockerfile');
  say(/^FROM node:22-alpine AS portal$/m.test(dockerfile) && /COPY --from=portal \/src\/dist \/portal/.test(dockerfile) && /PORTAL_DIR=\/portal/.test(dockerfile), label('the Dockerfile builds it in a stage of Node, and the program shows it'));
  const door = procs.find((p) => p.role !== 'service') ?? procs[0];
  const shows = (where) => procs.filter((p) => 'PORTAL_DIR' in envOf(files.get(`${where}/${p.name}.env`))).map((p) => [p.name, envOf(files.get(`${where}/${p.name}.env`)).PORTAL_DIR]);
  equal(label('on this computer the front door shows what run builds, and no other process does'), shows('local'), [[door.name, 'portal/dist']]);
  equal(label('in a container that is said by the image'), shows('docker'), []);
  say(files.get('../README.md').includes('`portal/`'), label('README.md says where it is'));
  equal(label('the same step decides it from the model'), deploy.dryRun(model, g).written.length, files.size);

  if (shape !== 'single') continue;
  // what the stage of Node copies and starts is in the portal that generate writes
  const app = portalOf('penjualan').files;
  const [, copied] = /^COPY (portal\/.*) \.\/$/m.exec(dockerfile);
  say(copied.split(' ').every((p) => app.has(p.replace(/^portal\//, ''))), label('what npm ci needs is there'), copied);
  const [pkg, lock] = ['package.json', 'package-lock.json'].map((p) => JSON.parse(app.get(p)));
  equal(label('npm ci accepts the lock file: it is of the same packages'), [lock.packages[''].dependencies, lock.packages[''].devDependencies], [pkg.dependencies, pkg.devDependencies]);
  say(/RUN npm run build/.test(dockerfile) && /\bvite build$/.test(pkg.scripts.build), label('npm run build makes dist/'), pkg.scripts);
  /** A line of a .dockerignore: * is anything but a slash, and **\/ any folders or none. */
  const pattern = (line) => new RegExp(`^${line.replace(/\/$/, '').split('**/').map((p) => p.split('*').map((x) => x.replace(/[.+]/g, '\\$&')).join('[^/]*')).join('(?:.*/)?')}(/|$)`);
  const ignored = files.get('Dockerfile.dockerignore').split('\n').filter((l) => l && !l.startsWith('#')).map(pattern);
  equal(label('and the ignore file keeps nothing of it out but its settings'), [...app.keys()].filter((p) => ignored.some((r) => r.test(`portal/${p}`))).sort(), ['.env.example', '.env.mock']);
}

// ── a file changed by hand is kept; one that is no longer made is removed ──
{
  const model = await modelOf('per-component');
  const g = given(model, 'per-component');
  const first = deploy.dryRun(model, g);
  say(first.written.length > 10 && !first.conflicts.length && !first.removed.length, 'a first run writes everything', first);
  const known = deploy.write(model, g);
  const again = deploy.dryRun(model, { ...g, known });
  say(!again.written.length && again.unchanged === first.written.length, 'a second run has nothing to write', again);
  const compose = path.join(g.out, 'deploy', 'compose.yaml');
  fs.appendFileSync(compose, '# changed by hand\n');
  fs.appendFileSync(path.join(g.out, 'README.md'), '\nmy own words\n');
  const edited = deploy.dryRun(model, { ...g, known });
  equal('a file of deploy/ or beside it that was changed by hand is a conflict', [...edited.conflicts].sort(), ['../README.md', 'compose.yaml']);
  deploy.write(model, { ...g, known });
  say(fs.readFileSync(compose, 'utf8').endsWith('# changed by hand\n'), 'and it is not written over');
  const forced = deploy.dryRun(model, { ...g, known, force: true });
  say(!forced.conflicts.length && forced.written.includes('compose.yaml'), '--force writes over it', forced);
  deploy.write(model, { ...g, known, force: true });
  // the same application in one process: what was made for the other shape goes
  fs.writeFileSync(path.join(ROOT, 'per-component', 'app', 'solution.yaml'), fs.readFileSync(path.join(ROOT, 'per-component', 'app', 'solution.yaml'), 'utf8').replace('mode: per-component', 'mode: single'));
  const single = (await checkSolution(path.join(ROOT, 'per-component', 'app', 'solution.yaml'), { results: path.join(ROOT, 'per-component', 'results') })).model;
  const shrunk = deploy.dryRun(single, { ...g, known: deploy.write(model, { ...g, known, force: true }) });
  say(shrunk.removed.includes('local/shop-buy.env') && shrunk.removed.includes('k8s/shop-check.yaml') && !shrunk.conflicts.length, 'files of processes that are no longer there are removed', shrunk.removed);
}

console.log(failures ? `${failures} of ${checks} checks failed` : `PASS  ${checks} checks of deploy/ in four shapes (contents only; Docker and Kubernetes were not started)`);
process.exit(failures ? 1 : 0);
