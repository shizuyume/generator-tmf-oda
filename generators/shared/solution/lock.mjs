import fs from 'node:fs';
import path from 'node:path';

export const LOCK = 'solution.lock.json';
const VERSION = 'oda-solution-lock/v1';

/**
 * What the last generate left: components with their source, address, tables, service and database; the
 * port of every service; the hashes of what was written outside of the Go module. null: never generated.
 */
export function readLock(results, name) {
  const dir = path.join(results, name);
  const file = path.join(dir, LOCK);
  if (!fs.existsSync(file)) return null;
  const lock = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (lock.apiVersion !== VERSION) throw new Error(`${file}: ${lock.apiVersion} tidak dikenal (yang dibaca ${VERSION})`);
  return lock;
}

export function writeLock(dir, lock) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, LOCK), `${JSON.stringify({ apiVersion: VERSION, ...lock }, null, 2)}\n`);
}

/** The part of the lock that a model decides. */
export function lockOf(model) {
  return {
    name: model.name,
    components: Object.fromEntries(model.components.map((c) => [c.id, {
      source: c.source, basePath: c.basePath, tables: c.tables, service: c.service,
      database: model.services.find((s) => s.name === c.service)?.database ?? null,
    }])),
    entry: { port: model.entry.port },
    services: Object.fromEntries(model.services.map((s) => [s.name, { port: s.port }])),
  };
}
