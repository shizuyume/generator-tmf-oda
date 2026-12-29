#!/usr/bin/env node
// Bridge: run tmfgen's own ingest + IR + entity planning (read-only imports from
// generators/shared and generators/be-nest) and print one JSON document for the Go generator.
//
// Why a bridge instead of a Go port: buildIR + resolveEntityNames hold the naming,
// nesting and table rules proven on the whole corpus. Re-implementing them in Go
// would drift. Node runs at generate time only (decision D-A, approved 2026-12-20).
//
// Usage: node export-plan.mjs --spec <file> [--md <file>] [--overrides <json file>]
//          [--ref-strategy table|flatten] [--soft-delete roots|all] [--nested-routes] [--normal full]
//          [--resources productOffering,category]
// Output (stdout): { bridgeVersion, ir, plans: [{resource, entities, nested}], names, warnings },
// with --normal full also { exceptions, references }: see be-nest/emit/normalPlan.mjs, and with --resources
// { openapi }: the contract with only these resources (shared/solution/subset.mjs)
// Exit: 0 ok, 2 bad args, 3 spec cannot load, 9 planning error (message on stderr).

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BRIDGE_VERSION = 1;
const here = path.dirname(fileURLToPath(import.meta.url));
// The Go CLI always sets TMFGEN_ROOT (it runs an embedded copy of this file from a
// temp dir). The fallback serves direct runs from the source tree.
const genRoot = path.resolve(process.env.TMFGEN_ROOT ?? path.join(here, '..', '..', '..'));
const imp = rel => import(pathToFileURL(path.join(genRoot, rel)).href);

function parseArgs(argv) {
  const o = { refStrategy: 'table', softDelete: 'roots', nestedRoutes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) fail(2, `missing value for ${a}`);
      return argv[++i];
    };
    if (a === '--spec') o.spec = next();
    else if (a === '--md') o.md = next();
    else if (a === '--overrides') o.overrides = next();
    else if (a === '--ref-strategy') o.refStrategy = next();
    else if (a === '--soft-delete') o.softDelete = next();
    else if (a === '--nested-routes') o.nestedRoutes = true;
    else if (a === '--tmf') o.tmf = next();
    else if (a === '--base-path') o.basePath = next();
    else if (a === '--normal') o.normal = next();
    else if (a === '--resources') o.resources = next().split(',').filter(Boolean);
    else fail(2, `unknown argument ${a}`);
  }
  if (!o.spec) fail(2, '--spec is required');
  if (!['table', 'flatten'].includes(o.refStrategy)) fail(2, '--ref-strategy must be table|flatten');
  if (!['roots', 'all'].includes(o.softDelete)) fail(2, '--soft-delete must be roots|all');
  if (o.normal && o.normal !== 'full') fail(2, '--normal must be full');
  if (o.resources && !o.normal) fail(2, '--resources needs --normal full: only there a table is called the same whatever is chosen');
  if (o.normal && (o.refStrategy !== 'table' || o.softDelete !== 'roots')) fail(2, '--normal full has tables for everything, and soft-deletes records only');
  return o;
}

function fail(code, msg) {
  process.stderr.write(`bridge: ${msg}\n`);
  process.exit(code);
}

const opts = parseArgs(process.argv.slice(2));
const { loadSpec } = await imp('shared/ingest/loadSpec.mjs');
const { buildIR } = await imp('shared/ir/buildIR.mjs');
const { mergeMarkdown } = await imp('shared/ir/mergeMarkdown.mjs');
const { buildEntityPlan, resolveEntityNames } = await imp('be-nest/emit/entityPlan.mjs');
const { normalPlans, normalReport } = await imp('be-nest/emit/normalPlan.mjs');
const { nestedRouteInfo, parentKeyColumn } = await imp('be-nest/emit/nestedRoutes.mjs');
const { buildCtk } = await imp('be-nest/ctk/buildCtk.mjs');

let overrides = {};
if (opts.overrides) {
  try {
    overrides = JSON.parse(fs.readFileSync(opts.overrides, 'utf8'));
  } catch (e) {
    fail(2, `cannot read overrides: ${e.message}`);
  }
}

let loaded;
try {
  loaded = await loadSpec(opts.spec);
} catch (e) {
  fail(3, `cannot load spec ${opts.spec}: ${String(e?.message ?? e).split(/\r?\n/)[0]}`);
}

// Postgres is the only target of the Go generator, so column types come out as
// jsonb / timestamptz.
const whole = buildIR(loaded, {
  tmfNumber: opts.tmf,
  basePath: opts.basePath,
  overrides,
  databaseType: 'postgres',
});
const merge = mergeMarkdown(whole, opts.md ?? null);
if (merge.applied.length) whole.meta.markdownEnrichments = merge.applied;
const { subset, asYaml } = opts.resources ? await imp('shared/solution/subset.mjs') : {};
const chosen = subset?.(loaded.doc, whole, opts.resources);
if (chosen?.missing.length) fail(2, `the API has no resource ${chosen.missing.join(', ')} (it has ${whole.resources.map(r => r.pathSegment).join(', ')})`);
const ir = chosen?.ir ?? whole;

const plans = [];
const normal = opts.normal ? normalPlans(loaded.doc, whole, { overrides, only: chosen?.names }) : null;
// in third normal form a value of several kinds has a column for each
const warnings = (ir.warnings ?? []).filter(w => !normal || !/one column cannot hold both/.test(w));
for (const resource of ir.resources) {
  const plan = normal?.plans.find(p => p.resource === resource.name)
    ?? buildEntityPlan(resource, { refStrategy: opts.refStrategy, softDelete: opts.softDelete, overrides });
  warnings.push(...(plan.warnings ?? []));
  const nested = nestedRouteInfo(resource, opts.nestedRoutes);
  if (nested) {
    const root = plan.entities.find(e => e.kind === 'root');
    const parentLabel = (resource.parentSegments ?? []).join('/') || 'parent';
    for (const pp of nested.params) {
      if (!root.columns.some(c => c.name === pp)) root.columns.push(parentKeyColumn(pp, resource.name, parentLabel));
    }
  }
  plans.push({ resource: resource.name, entities: plan.entities, nested: nested ?? null });
}

const { names, merged, errors, collisions } = normal ?? resolveEntityNames(plans.flatMap(p => p.entities));
warnings.push(...collisions);

// tmfgen rejects table names over PostgreSQL's 63-byte limit and asks for a manual
// override. Here a too-long name is shortened deterministically instead: the first
// 54 bytes, "_", then 8 hex chars of its SHA-1, so two long names that share a
// prefix still differ. Every shortening is reported. Other naming errors still fail.
const PG_LIMIT = 63;
const lengthError = /^table name "([^"]+)" is \d+ chars, over PostgreSQL/;
const otherErrors = errors.filter(e => !lengthError.test(e));
if (otherErrors.length) fail(9, `entity naming failed:\n  - ${otherErrors.join('\n  - ')}`);
const shortened = new Map();
for (const [key, n] of names) {
  if (Buffer.byteLength(n.tableName) <= PG_LIMIT) continue;
  if (!shortened.has(n.tableName)) {
    const hash = createHash('sha1').update(n.tableName).digest('hex').slice(0, 8);
    shortened.set(n.tableName, `${n.tableName.slice(0, 54).replace(/_+$/, '')}_${hash}`);
    warnings.push(`table name "${n.tableName}" (${n.tableName.length} chars) shortened to "${shortened.get(n.tableName)}"; add an override to choose a readable name`);
  }
  names.set(key, { ...n, tableName: shortened.get(n.tableName) });
}

// The Open API CTK kit (Postman collection + newman runner) is tmfgen's. Its
// config.json is replaced by the Go generator (payloads validated by the Go
// tests). The runner is adjusted to expand ${VAR} in header values from the
// environment, so no credential is written into config.json.
const ctk = buildCtk(ir).files
  .filter(f => f.path !== 'config.json')
  .map(f => f.path === 'ctk/index.js'
    ? { ...f, text: f.text.replace(
        '.map(([key, value]) => ({ key, value }));',
        ".map(([key, value]) => ({ key, value: String(value).replace(/\\$\\{(\\w+)\\}/g, (_, v) => process.env[v] ?? '') }));") }
    : f);

process.stdout.write(JSON.stringify({
  ctk,
  bridgeVersion: BRIDGE_VERSION,
  options: { refStrategy: opts.refStrategy, softDelete: opts.softDelete, nestedRoutes: opts.nestedRoutes, ...(opts.normal ? { normal: opts.normal } : {}) },
  ir,
  plans,
  names: Object.fromEntries(names),
  merged,
  warnings,
  ...(normal ? normalReport(plans, names) : {}),
  ...(chosen && chosen.doc !== loaded.doc ? { openapi: asYaml(chosen.doc) } : {}),
}, null, 2));
