import fs from 'node:fs';
import path from 'node:path';

/**
 * A service generated before there was a solution.yaml, whose data a component goes on with (01-yaml-aplikasi.md, 3.11).
 * What it was called there stays: its tables without the id in front, its exchange, its permissions and its history of
 * migrations. The Go generator takes over its migrations and what people wrote in it (be-go/internal/emit/adopt.go).
 */

const MANIFEST = '.tmfoda-manifest.json';

/**
 * What the service says about itself.
 *
 * @returns {{ components: Record<string, object>, port: number } | null} null: there is no generated service in that folder
 */
export function oldService(dir) {
  const file = path.join(dir, MANIFEST);
  if (!fs.existsSync(file)) return null;
  const { components = {}, solution } = JSON.parse(fs.readFileSync(file, 'utf8'));
  return solution ? null : { components, port: portOf(dir) };
}

/** Where it listens: as its .env says, or the example of that. Nothing else of the file is looked at. */
function portOf(dir) {
  for (const name of ['.env', '.env.example']) {
    const file = path.join(dir, name);
    const [, port] = (fs.existsSync(file) && /^\s*(?:export\s+)?PORT=["']?(\d+)/m.exec(fs.readFileSync(file, 'utf8'))) || [];
    if (port) return Number(port);
  }
  return 0;
}

const plain = (basePath) => String(basePath ?? '').replace(/^\/|\/$/g, '');

/** The component of the old service that is made from the same source; null when it has none. */
export function sameOf(service, component) {
  return Object.values(service.components).find((c) => (component.kind === 'spec' ? !c.definition && c.tmfNumber === component.tmf : !!c.definition && plain(c.basePath) === plain(component.basePath))) ?? null;
}

const snake = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').toLowerCase();

/** The attributes no two records shared there: resource → attributes, in the names of the API. */
export function uniqueOf(old, component) {
  const out = {};
  for (const [name, r] of component.all) {
    const columns = old.unique?.[snake(r.type)] ?? [];
    const attributes = columns.map((column) => r.tree().values.map((v) => v.wire).find((wire) => snake(wire) === column)).filter(Boolean);
    if (attributes.length) out[name] = attributes;
  }
  return out;
}
