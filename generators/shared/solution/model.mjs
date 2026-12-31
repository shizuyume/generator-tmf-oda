import path from 'node:path';
import { readLock } from './lock.mjs';
import { inLanguage } from './names.mjs';
import { portsOf } from './ports.mjs';
import { sourceOf } from './sources/index.mjs';

export const MODEL = 'oda-solution-model/v1';

/** Which services there are and what they serve, in the order of solution.yaml. */
export function servicesIn(data) {
  const ids = data.components.map((c) => c.id);
  const { mode = 'single', services = [] } = data.topology ?? {};
  if (mode === 'custom') return services.map(({ name, components }) => ({ name, components }));
  if (mode === 'per-component' && ids.length > 1) return ids.map((id) => ({ name: `${data.name}-${id}`, components: [id] }));
  return [{ name: data.name, components: ids }];
}
export const serviceNames = (data) => servicesIn(data).map((s) => s.name);

const databaseName = (name) => name.replaceAll('-', '_');

/**
 * How people come into a process that serves some components: with a password where they sign in, or at a gateway
 * in front of the application. The others are asked by those that know who it is; with a gateway alone, everybody
 * brings its token. identity is { provider, login } of the model.
 */
export const authOf = ({ provider, login }, components) =>
  provider === 'sso' && (!login || components.includes(login)) ? 'jwt' : components.includes(login) ? 'password' : 'entry';

/**
 * The solution as everything that is generated from it reads it: checked, with what was left out filled
 * in, and files as absolute paths. The Go generator gets it as JSON (be-go/internal/cli/solution.go);
 * in Node every component also has its `ir`.
 */
export function modelOf(solution) {
  const { data, dir, components, language } = solution;
  const had = Object.fromEntries(Object.entries(readLock(solution.results, data.name)?.services ?? {}).map(([name, s]) => [name, s.port]));
  const port = data.port ?? 4800;
  const { database = 'shared' } = data.topology ?? {};
  const signIn = [...components.values()].find((c) => c.login)?.id ?? null;
  const provider = data.identity?.provider ?? signIn;
  const places = servicesIn(data);
  const ports = portsOf(port, places.map((s) => s.name), had);
  const services = places.map((s) => ({
    name: s.name,
    port: ports[s.name],
    auth: authOf({ provider, login: signIn }, s.components),
    database: databaseName(database === 'shared' || places.length === 1 ? data.name : s.name.startsWith(`${data.name}-`) ? s.name : `${data.name}-${s.name}`),
    components: s.components,
  }));
  const broker = data.messaging?.broker ?? 'auto';
  const file = (name) => ({ path: name, file: path.resolve(dir, name) });
  return {
    apiVersion: MODEL,
    name: data.name,
    title: inLanguage(data.title, language),
    language,
    timeZone: data.timeZone ?? 'Asia/Jakarta',
    currency: data.currency ?? 'IDR',
    port,
    broker: broker === 'auto' ? (services.length > 1 ? 'rabbitmq' : 'none') : broker,
    file: solution.file,
    components: [...components.values()].map((c) => ({
      id: c.id,
      title: c.title,
      kind: c.kind,
      source: c.written[sourceOf(c.written)],
      file: c.file,
      builtin: c.written.builtin ?? null,
      profile: c.kind === 'spec' ? 'tmf-openapi' : 'enterprise',
      resources: [...c.resources.keys()],
      unique: c.written.unique ?? {},
      behavior: c.behavior,
      basePath: c.basePath,
      // one that goes on with the data of an older service keeps what things were called there (adopt.mjs)
      exchange: c.adopted?.exchange ?? `${c.id}.events`,
      tables: c.adopted ? '' : `${c.id}_`,
      adopt: c.adopted?.dir ?? null,
      service: places.find((s) => s.components.includes(c.id)).name,
      ir: c.ir,
    })),
    references: (data.references ?? []).map((r) => {
      const [component, resource, ...attribute] = r.from.split('.');
      return {
        component,
        resource,
        path: attribute.join('.').replaceAll('[]', ''),
        to: [r.to].flat().map((t) => {
          const [id, name] = t.split('.');
          return { component: id, resource: name, type: components.get(id).resources.get(name).type };
        }),
      };
    }),
    services,
    entry: { port, inside: services.length === 1 ? services[0].name : null },
    identity: { provider: provider ?? null, login: signIn, sso: data.identity?.sso ?? null, grants: data.identity?.grants ?? {} },
    flows: (data.orchestration?.flows ?? []).map(file),
    bff: (data.bff ?? []).map(file),
    portal: { layout: data.portal ? file(data.portal.layout) : null, ...(data.portal?.remotes ? { remotes: data.portal.remotes } : {}) },
  };
}

/**
 * The model for the Go generator: without what only Node reads. bff is what the front door carries out, combined
 * and checked (bff.mjs); without it the door has nothing of its own to do.
 */
export const asJSON = ({ definitions, ...model }) =>
  JSON.stringify({ ...model, bff: definitions, components: model.components.map(({ ir, ...c }) => c) }, null, 2);
