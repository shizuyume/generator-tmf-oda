#!/usr/bin/env node
/**
 * shared/ir-cache/*.ir.json == the IR built from documents/ today.
 *
 *   node shared/tools/ir-cache.mjs            check
 *   node shared/tools/ir-cache.mjs --update   rewrite the stale ones
 *
 * The cache is what checkouts without documents/ (not in git) and the corpus gates read, so a
 * change in shared/ingest or shared/ir has to refresh it. A cached component whose spec is not in
 * documents/ (a custom API) is left alone.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DOCUMENTS, IR_CACHE, loadConfig } from '../paths.mjs';
import { componentIR } from '../ir/component.mjs';

const UPDATE = process.argv.includes('--update');
const { overrides = {} } = loadConfig();
/** The absolute path of the spec differs per machine. */
const comparable = (ir) => JSON.stringify({ ...ir, meta: { ...ir.meta, sourceSpec: null } });

const stale = [];
let checked = 0;
let without = 0;
for (const file of fs.readdirSync(IR_CACHE).filter((f) => f.endsWith('.ir.json')).sort()) {
  const [, tmf, version] = /^tmf(\d+)-(.+)\.ir\.json$/.exec(file);
  const component = path.join(DOCUMENTS, `tmf${tmf}`, version);
  if (!fs.existsSync(component)) {
    without += 1;
    continue;
  }
  const ir = await componentIR(component, { overrides });
  ir.meta.sourceSpec = path.relative(path.dirname(DOCUMENTS), ir.meta.sourceSpec).split(path.sep).join('/');
  const target = path.join(IR_CACHE, file);
  checked += 1;
  if (comparable(ir) === comparable(JSON.parse(fs.readFileSync(target, 'utf8')))) continue;
  stale.push(file);
  if (UPDATE) fs.writeFileSync(target, `${JSON.stringify(ir, null, 2)}\n`);
}
if (UPDATE) console.log(`${stale.length} of ${checked} rewritten`);
else if (stale.length) console.log(`FAIL  ${stale.length} of ${checked} cached IRs differ from the spec: ${stale.join(', ')}\n      run node shared/tools/ir-cache.mjs --update`);
else console.log(`OK  ${checked} cached IRs match documents/ (${without} without a spec there)`);
process.exit(stale.length && !UPDATE ? 1 : 0);
