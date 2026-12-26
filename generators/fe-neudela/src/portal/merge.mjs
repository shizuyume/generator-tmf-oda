// merge.mjs — a portal as the one app it is: the blocks of its components under names that say whose they are,
// in the shape of a neudela-fe/v1 app. With that the checks and the emitters of an app work for a portal too.
import { fileOf, keyOf, serviceOf, slugOf, topOf } from './names.mjs';

/** Keys of a page config that name a page. */
const PAGE_KEYS = new Set(['page']);

/** A page config with the names of the portal: pages, pickers and collections. */
function renamed(component, value, basePath) {
  const walk = (v, key) => {
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    if (typeof v !== 'string') return v;
    if (PAGE_KEYS.has(key)) return keyOf(component, v);
    if (key === 'lookup') return `${component}.${v}`;
    return key === 'matrix' ? `${basePath}/${v}` : v;
  };
  return walk(value);
}

/** The name of a service, from the collection it is about. */
const nameOfService = (component, service) => serviceOf(`${component}.${service.name.replace(/Service$/, '')}`);
const typeOf = (component, type) => fileOf(`${component}.${type}`);

function schemasOf(component, schemas) {
  const own = (name) => typeOf(component, name);
  return Object.fromEntries(Object.entries(schemas).filter(([, s]) => s.kind !== 'error').map(([name, { properties, ...schema }]) => [own(name), {
    ...schema,
    properties: Object.fromEntries(Object.entries(properties).map(([k, p]) => [k, { ...p, ...(p.ref ? { ref: own(p.ref) } : {}), ...(p.array ? { array: own(p.array) } : {}) }])),
  }]));
}

/** What one component adds to the app. */
export function componentParts(id, { title, api: { basePath }, pages, services, lookups, schemas }, app) {
  const named = new Map(services.map((s) => [s.name, nameOfService(id, s)]));
  return {
    services: services.map((s) => ({
      name: named.get(s.name), path: `${basePath}${s.path}`, type: typeOf(id, s.type),
      ...(s.create ? { create: suffixed(id, s.create) } : {}), ...(s.update ? { update: suffixed(id, s.update) } : {}),
    })),
    lookups: Object.fromEntries(Object.entries(lookups).map(([k, { to, ...lookup }]) => [`${id}.${k}`, { ...lookup, to: to.map((x) => keyOf(id, x)) }])),
    schemas: schemasOf(id, schemas),
    pages: Object.fromEntries(Object.entries(pages).map(([name, { part: _part, ...page }]) => {
      const key = keyOf(id, name);
      const file = fileOf(key);
      return [key, { ...page, dir: slugOf(key), component: `${file}Page`, expose: { key: `./${file}`, file, pageName: file }, service: named.get(page.service), config: withCrumbs(renamed(id, page.config, basePath), title, app) }];
    })),
  };
}
/** From the app to the page, past its component when that is called something else. */
const withCrumbs = ({ list, ...config }, component, app) => ({ list: { ...list, breadcrumb: [app, component, list.title].filter((x, i, all) => all.indexOf(x) === i) }, ...config });
/** `Person_FVO` is a shape of `Person`. */
const suffixed = (id, type) => type.replace(/^(.*?)(_[FM]VO)?$/, (_m, name, shape = '') => `${typeOf(id, name)}${shape}`);

/** Where the records of a page are. */
export const collectionOf = (app, key) => {
  const [id, name] = key.split('.');
  const component = app.components[id];
  const service = component?.services.find((s) => s.name === component.pages[name]?.service);
  return service && `${component.api.basePath}${service.path}`;
};

/** @returns the portal as a neudela-fe/v1 app; `lookups` of it keep `to`, the pages one can choose from. */
export function mergedApp(spec) {
  const { app } = spec;
  const parts = Object.entries(app.components).filter(([, c]) => c.pages).map(([id, c]) => componentParts(id, c, app.brand.title));
  const all = (name) => Object.assign({}, ...parts.map((p) => p[name]));
  const lookups = Object.fromEntries(Object.entries(all('lookups')).map(([k, { to, ref, noun, labelFields = ['name'], detail = '', where }]) => [k, {
    api: 'own', path: collectionOf(app, to[0]) ?? '/', noun, ref: ref ?? fileOf(to[0]), labelFields, detail, ...(where ? { where } : {}),
  }]));
  const people = app.identity && app.components[app.identity.component];
  const services = parts.flatMap((p) => p.services);
  const { currency: _currency, timeZone: _timeZone, unit: _unit, ...meta } = app.meta;
  return {
    apiVersion: 'neudela-fe/v1',
    kind: 'FrontendApp',
    generation: spec.generation,
    template: spec.template,
    app: {
      meta: { ...meta, typesFile: 'portal' },
      brand: app.brand,
      api: {
        basePath: '/',
        authHeader: 'X-API-Key',
        ...(people ? { access: `${people.api.basePath}/access` } : {}),
        ...(people && app.identity.session ? { session: `${people.api.basePath}${app.identity.session}` } : {}),
      },
      environment: { ...app.environment, lookupMockBase: '/mock-lookup-api', mock: [] },
      navigation: [{ path: '/', label: app.navigation[0].label, icon: app.navigation[0].icon, page: 'home' }, ...app.navigation.filter((n) => n.page?.includes('.'))],
      services,
      lookups: { apis: Object.keys(lookups).length ? { own: { service: app.meta.title, own: true, limit: 20 } } : {}, items: lookups },
      schemas: all('schemas'),
      pages: {
        home: {
          kind: 'overview',
          summary: {
            apiInfo: { tmfNumber: '', title: app.meta.title, version: app.meta.version, description: app.meta.description, basePath: '/', authHeader: 'X-API-Key' },
            resources: [], operations: [], events: [], primaryResourceNoun: app.navigation.find((n) => n.page?.includes('.'))?.label ?? '', countService: services[0]?.name ?? '',
          },
        },
        ...all('pages'),
      },
      ...(app.theme ? { theme: app.theme } : {}),
      mock: { backend: 'go', latencyMs: 0, lookups: {}, resources: [] },
    },
  };
}

export { topOf };
