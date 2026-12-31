import fs from 'node:fs';
import path from 'node:path';
import { authOf } from './model.mjs';
import { meant } from './names.mjs';
import { portsOf } from './ports.mjs';
import { Refusal } from './refusal.mjs';

/**
 * The processes of an application, from one list: what `tmfgen solution run` starts and what deploy/ describes. A
 * service is the one program run with some of the components (`serve`). When there are several, the front door is a
 * process of its own (`bff`) at the port of the application, and it keeps no data. A step can add more
 * (steps/index.mjs, `processes`); one with the name of a process here takes its place.
 *
 *   { name, role, args, port, components, database, auth, files, after }
 *     role        service, entry, or the name of the step that added it
 *     components  what it serves; the front door serves none and knows where all of them are
 *     database    the one it uses; null for the front door
 *     auth        its AUTH_MODE: password where people sign in, jwt behind a gateway, entry for the others
 *     files       it keeps files that people send
 *     after       the processes that have to be ready before it starts: the orchestrator and the component where
 *                 people sign in come first, the front door last
 *
 * @param {{ split?: string[], steps?: object[], files?: Set<string> }} options split: components that run in
 *   processes of their own, without changing solution.yaml; files: the components that keep files (keepingFiles)
 */
export function processesOf(model, { split = [], steps = [], files = new Set() } = {}) {
  const services = splitOff(model, split);
  const first = (s) => s.components.some((id) => id === model.identity.login || builtinOf(model, id) === 'orchestrator');
  const leading = services.filter(first).map((s) => s.name);
  const list = [...services.filter(first), ...services.filter((s) => !first(s))].map((s) => ({
    name: s.name, role: 'service', args: ['serve'], port: s.port, components: [...s.components], database: s.database,
    auth: s.auth, files: s.components.some((id) => files.has(id)), after: first(s) ? [] : leading,
  }));
  if (services.length > 1) {
    list.push({
      name: entryName(model, services), role: 'entry', args: ['bff'], port: model.entry.port, components: [], database: null,
      auth: model.identity.provider === 'sso' ? 'jwt' : 'entry', files: false, after: services.map((s) => s.name),
    });
  }
  for (const step of steps) {
    for (const p of step.processes?.(model) ?? []) {
      const one = { role: step.name, components: [], database: null, auth: null, files: false, after: [], ...p };
      const at = list.findIndex((q) => q.name === one.name);
      if (at >= 0) list[at] = one;
      else list.push(one);
    }
  }
  return list;
}

const builtinOf = (model, id) => model.components.find((c) => c.id === id)?.builtin;

/** The services of the model, with the components of `ids` each in a process of its own. */
function splitOff(model, ids) {
  if (!ids.length) return model.services;
  const known = model.components.map((c) => c.id);
  for (const id of ids) if (!known.includes(id)) throw Object.assign(new Refusal(`--split: tidak ada component "${id}"`, meant(id, known)), { code: 2 });
  const names = new Set(model.services.map((s) => s.name));
  const out = [];
  for (const s of model.services) {
    const apart = s.components.filter((id) => ids.includes(id));
    const rest = s.components.filter((id) => !ids.includes(id));
    if (!apart.length || s.components.length === 1) {
      out.push(s);
      continue;
    }
    if (rest.length) out.push({ ...s, components: rest, auth: authOf(model.identity, rest) });
    for (const id of apart) {
      let name = `${model.name}-${id}`;
      for (let i = 2; names.has(name); i += 1) name = `${model.name}-${id}-${i}`;
      names.add(name);
      out.push({ name, components: [id], database: s.database, auth: authOf(model.identity, [id]) });
    }
  }
  if (out.length === model.services.length) return model.services; // each was alone already
  // the front door takes the port of the application; the services keep theirs where they can
  const ports = portsOf(model.port, out.map((s) => s.name), Object.fromEntries(model.services.map((s) => [s.name, s.port])));
  return out.map((s) => ({ ...s, port: ports[s.name] }));
}

/** The front door is called as the application, unless a service is. */
function entryName(model, services) {
  const taken = new Set(services.map((s) => s.name));
  if (!taken.has(model.name)) return model.name;
  let name = `${model.name}-entry`;
  for (let i = 2; taken.has(name); i += 1) name = `${model.name}-entry-${i}`;
  return name;
}

/**
 * The components that keep files people send: the Go generator gives each of them internal/<id>/files.go. backend is
 * what the step backend reported, when it ran; else what is in the folder of the solution counts.
 */
export function keepingFiles(model, out, backend = null) {
  return new Set(model.components.map((c) => c.id).filter((id) => {
    const file = `internal/${id}/files.go`;
    if (backend?.written?.includes(file)) return true;
    if (backend?.removed?.includes(file)) return false;
    return fs.existsSync(path.join(out, 'backend', file));
  }));
}

/** Where a process serves /metrics in a container: a port of its own, never part of what is published (3.9). */
export const METRICS_PORT = 9090;

/** Where files are kept in a container: a volume of each database (K10). */
export const FILES_DIR = '/data/files';

/** The built portal for `run`, from the folder of the solution. */
export const LOCAL_PORTAL = 'portal/dist';

/** The folder of the files of a database for `run`, from the folder of the solution. */
export const localFiles = (database) => `data/${database}/files`;

/**
 * The settings of a process where it runs, without anything secret: secrets come from .env (local), deploy/.env
 * (docker) or the Secrets of Kubernetes. The keys are those of the program (config.go.tmpl), and GOMEMLIMIT of Go.
 *
 *   local   `tmfgen solution run` on this computer: the others are at 127.0.0.1, and every process takes little (3.12)
 *   docker  deploy/compose.yaml: the others are found by their names, and only the front door is published
 *   k8s     deploy/k8s: the same, each process behind a Service of its own
 *
 * @param {{ broker?: string, listen?: string }} options broker: none instead of what the model says; listen: HOST of
 *   the processes on this computer
 * @returns {Record<string, string>} in the order a person reads them
 */
export function settingsOf(model, processes, p, where, { broker = model.broker, listen = '127.0.0.1' } = {}) {
  const local = where === 'local';
  const near = ['', '0.0.0.0', '::'].includes(listen) ? '127.0.0.1' : listen;
  const at = (q) => (local ? `http://${near}:${q.port}` : `http://${q.name}:${q.port}`);
  const service = p.role === 'service';
  const peers = model.components.map((c) => c.id).filter((id) => !p.components.includes(id)).map((id) => {
    const q = processes.find((x) => x.role === 'service' && x.components.includes(id));
    return `${id}=${at(q)}`;
  });
  const out = { SERVICE_NAME: p.name, PORT: String(p.port) };
  if (service) out.COMPONENTS = p.components.join(',');
  if (peers.length) out.PEERS = peers.join(',');
  if (p.auth) out.AUTH_MODE = p.auth;
  if (service) out.BROKER = broker;
  const signsIn = service && model.identity.login && p.components.includes(model.identity.login);
  const door = processes.find((q) => q.role !== 'service');
  if (local) {
    out.HOST = listen;
    if (service) Object.assign(out, { DB_MAX_OPEN: '5', DB_MAX_IDLE: '1' });
    out.GOMEMLIMIT = '96MiB';
    if (service) out.METRICS_ENABLED = 'false';
    Object.assign(out, { SHUTDOWN_DELAY: '0s', LOG_FORMAT: 'text' }); // nobody has to be sent elsewhere first
    if (service && door) out.TRUSTED_PROXIES = near; // the front door says who asks
    if (model.portal.layout && p === (door ?? processes[0])) out.PORTAL_DIR = LOCAL_PORTAL; // in a container it is in the image (Dockerfile)
  } else if (service) {
    out.METRICS_PORT = String(METRICS_PORT);
  }
  if (p === (door ?? processes[0])) {
    // sites that pages of the portal come from: the front door lets the browser load them
    const sites = [...new Set(Object.values(model.portal.remotes ?? {}).map((r) => /^https?:\/\/[^/]+/.exec(r.entry)?.[0]).filter(Boolean))];
    if (sites.length) out.PORTAL_REMOTES = sites.join(',');
  }
  if (signsIn && where !== 'k8s') out.SESSION_COOKIE_SECURE = 'false'; // http on this computer
  if (signsIn && model.identity.sso && where !== 'k8s') out.PUBLIC_URL = `http://${near}:${model.entry.port}`;
  if (p.files) out.FILES_DIR = local ? localFiles(p.database) : FILES_DIR;
  return out;
}

/** Settings as lines of an env file, below a comment. */
export const envText = (comment, settings) =>
  `${comment.trim().split('\n').map((l) => `# ${l}`.trimEnd()).join('\n')}\n${Object.entries(settings).map(([k, v]) => `${k}=${v}`).join('\n')}\n`;

/** What a process is, in words: its components, or what it is for. */
export function describe(model, p, language = model.language) {
  const en = language === 'en';
  if (p.role === 'entry') return en ? 'the front door: portal, and every component behind it' : 'pintu masuk: portal, dan semua component di belakangnya';
  if (p.role !== 'service') return p.role;
  return p.components.map((id) => `${id} (${model.components.find((c) => c.id === id).title})`).join(', ');
}
