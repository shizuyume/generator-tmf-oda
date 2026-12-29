#!/usr/bin/env node
/**
 * Some resources of an API instead of all: every table keeps its name, the contract is a sound one, and
 * nothing in it, or in the kit that tests it, is about a resource that was not chosen.
 *
 *   node shared/solution/tools/subset-check.mjs         each resource of a few APIs by itself
 *   node shared/solution/tools/subset-check.mjs --all   … of every spec in documents/ (some minutes)
 */
import fs from 'node:fs';
import path from 'node:path';
import SwaggerParser from '@apidevtools/swagger-parser';
import { DOCUMENTS } from '../../paths.mjs';
import { loadSpec } from '../../ingest/loadSpec.mjs';
import { buildIR } from '../../ir/buildIR.mjs';
import { resolveComponentInputs } from '../../ir/component.mjs';
import { normalPlans } from '../../../be-nest/emit/normalPlan.mjs';
import { buildCtk } from '../../../be-nest/ctk/buildCtk.mjs';
import { subset } from '../subset.mjs';

const SOME = ['tmf632/5.0.0', 'tmf620/5.0.0', 'tmf622/5.0.0', 'tmf687/4.0.0', 'tmf678/5.0.0', 'tmf641/4.1.0', 'tmf921/5.0.0'];
if (!fs.existsSync(DOCUMENTS)) {
  console.log(`SKIP  no ${DOCUMENTS}`);
  process.exit(0);
}
const versions = fs.readdirSync(DOCUMENTS).filter((d) => /^tmf\d+$/.test(d)).flatMap((d) => fs.readdirSync(path.join(DOCUMENTS, d)).map((v) => `${d}/${v}`));
const specs = process.argv.includes('--all') ? versions : SOME.filter((s) => versions.includes(s));

const failures = [];
const unreadable = [];
let chosen = 0;
for (const name of specs) {
  let loaded;
  let ir;
  try {
    loaded = await loadSpec(resolveComponentInputs(path.join(DOCUMENTS, name)).spec);
    ir = buildIR(loaded, { databaseType: 'postgres' });
  } catch {
    unreadable.push(name);
    continue;
  }
  const { doc } = loaded;
  const fail = (what) => failures.push(`${name}: ${what}`);
  const tables = normalPlans(doc, ir).names;
  const sound = await SwaggerParser.validate(structuredClone(doc)).then(() => true, () => false);
  for (const resource of ir.resources) {
    chosen += 1;
    const some = subset(doc, ir, [resource.pathSegment]);
    const own = normalPlans(doc, ir, { only: some.names });
    for (const [key, { tableName }] of own.names) if (tables.get(key)?.tableName !== tableName) fail(`${resource.name} alone calls ${tables.get(key)?.tableName} ${tableName}`);
    if (own.plans.length !== 1 || some.ir.resources.length !== 1) fail(`${resource.name}: ${own.plans.length} plans`);

    const about = Object.keys(some.doc.paths).filter((p) => !p.startsWith('/hub') && !p.startsWith('/listener/') && p !== resource.paths.collection && p !== resource.paths.item && ![resource.paths.collection, resource.paths.item].some((own) => own && p.startsWith(`${own}/`)));
    if (about.length || !some.doc.paths[resource.paths.collection ?? resource.paths.item]) fail(`the contract of ${resource.name} has ${about.join(', ') || 'no paths'}`);
    // a spec that is not sound itself cannot be made so by taking things away
    if (sound) await SwaggerParser.validate(structuredClone(some.doc)).catch((err) => fail(`the contract of ${resource.name}: ${String(err.message).split('\n')[0]}`));

    const others = ir.resources.filter((r) => r !== resource && r.paths.collection).map((r) => r.paths.collection);
    const kit = buildCtk(some.ir).files.find((f) => /postman_collection|collection\.json/.test(f.path))?.text ?? '';
    for (const other of others) if (other !== resource.paths.collection && kit.includes(`${other.slice(1)}"`)) fail(`the kit of ${resource.name} tests ${other}`);
  }
  const all = subset(doc, ir, ir.resources.map((r) => r.pathSegment));
  if (all.doc !== doc || all.ir !== ir) fail('all resources are not the API itself');
  if (subset(doc, ir, ['nothing']).missing[0] !== 'nothing') fail('a resource that is not there was not noticed');
}
for (const f of failures.slice(0, 40)) console.log(`FAIL  ${f}`);
console.log(failures.length ? `${failures.length} failures` : `PASS  ${chosen} resources of ${specs.length - unreadable.length} APIs by themselves${unreadable.length ? ` (cannot be read: ${unreadable.join(', ')})` : ''}`);
process.exit(failures.length ? 1 : 0);
