// Writes parts.bridge.json again after a change of parts.oas.yaml or of the bridge: node internal/ir/testdata/parts.mjs
// What the tests do not need is left out, so that a change can be read.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bridge = path.join(here, '..', '..', 'bridge', 'export-plan.mjs');
const doc = JSON.parse(execFileSync(process.execPath, [bridge, '--spec', path.join(here, 'parts.oas.yaml'), '--tmf', '900', '--normal', 'full'], { encoding: 'utf8', maxBuffer: 1 << 26 }));
delete doc.ctk;
delete doc.openapi;
doc.ir.meta.sourceSpec = 'parts.oas.yaml';
const trim = (v) => {
  if (Array.isArray(v)) return v.map(trim);
  if (v === null || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null && k !== 'description').map(([k, x]) => [k, trim(x)]));
};
const lines = Object.entries(trim(doc)).map(([k, v]) => `${JSON.stringify(k)}: ${Array.isArray(v) && v.length ? `[\n${v.map((x) => JSON.stringify(x)).join(',\n')}\n]` : JSON.stringify(v)}`);
fs.writeFileSync(path.join(here, 'parts.bridge.json'), `{\n${lines.join(',\n')}\n}\n`);
