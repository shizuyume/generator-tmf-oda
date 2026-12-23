// component.mjs — a TMF component folder (documents/tmf620/5.0.0) → its IR.
import fs from 'node:fs';
import path from 'node:path';
import { loadSpec } from '../ingest/loadSpec.mjs';
import { buildIR } from './buildIR.mjs';
import { mergeMarkdown } from './mergeMarkdown.mjs';

/** Locate the spec + optional userguide markdown inside a TMF component folder. */
export function resolveComponentInputs(componentDir) {
  const openapiDir = path.join(componentDir, 'openapi');
  const searchDir = fs.existsSync(openapiDir) ? openapiDir : componentDir;
  const candidates = fs.readdirSync(searchDir)
    .filter(f => /\.(ya?ml|json)$/i.test(f))
    .filter(f => !/postman/i.test(f))
    .map(f => path.join(searchDir, f));
  if (!candidates.length) throw new Error(`No spec file found under ${searchDir}`);

  const mdDir = path.join(componentDir, 'userguide');
  let md = null;
  if (fs.existsSync(mdDir)) {
    const mds = fs.readdirSync(mdDir).filter(f => /\.md$/i.test(f));
    if (mds.length) md = path.join(mdDir, mds[0]);
  }
  return { spec: candidates[0], md };
}

/** The IR `tmfgen ir --component <dir>` writes, built in this process. Throws when the spec cannot be loaded. */
export async function componentIR(componentDir, { overrides = {}, databaseType = 'sqlite' } = {}) {
  const { spec, md } = resolveComponentInputs(componentDir);
  const ir = buildIR(await loadSpec(spec), { overrides, databaseType });
  const merge = mergeMarkdown(ir, md);
  if (merge.applied.length) ir.meta.markdownEnrichments = merge.applied;
  return ir;
}
