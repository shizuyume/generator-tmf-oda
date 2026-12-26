import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from '../refusal.mjs';

/** The API of another system, that only flows call. Nothing is generated for it, and it has no tables. */
export async function load(component, { dir }) {
  const file = path.resolve(dir, component.openapi);
  if (!fs.existsSync(file)) throw new Refusal(`file ${component.openapi} tidak ada`, `alamatnya dihitung dari ${path.basename(dir)}/`, '/openapi');
  return {
    kind: 'openapi', file, title: null, spoken: component.id, basePath: null, resources: new Map(), login: false, roles: [], ir: null,
    notYet: 'component dari openapi belum bisa dihasilkan',
  };
}
