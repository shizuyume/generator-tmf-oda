#!/usr/bin/env node
/**
 * neudela adapter golden gate (static, no install).
 *
 *   node fe-neudela/tools/fe-neudela-golden.mjs            check
 *   node fe-neudela/tools/fe-neudela-golden.mjs --update   re-record golden/spec/neudela-tmf736.yaml + golden/app/neudela-tmf736/
 *
 * Proves, through the real CLI:
 *   1. `fe-spec --ui neudela --overrides …` on the TMF736 IR is deterministic (two runs, same bytes)
 *      and equals golden/spec/neudela-tmf736.yaml.
 *   2. `fe-gen scaffold` of that spec is deterministic and equals golden/app/neudela-tmf736/.
 *   3. the golden app == results/fe-neudela/neudela-lab, file for file (the lab is the design reference;
 *      only lab-only files — README, the template YAML, e2e scripts — and what the generator notes for itself (.neudela-manifest.json) may differ).
 *   4. a mistake in the input is refused with its place named, and nothing is written.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLI, DOCUMENTS, FE_NEUDELA, GENERATORS as root, NEUDELA_LAB as LAB } from '../../shared/paths.mjs';
import { execFile, execFileSync } from 'node:child_process';
import yaml from 'js-yaml';
import { readFile, writeFile } from '../src/scaffold.mjs';

const UPDATE = process.argv.includes('--update');
const GOLDEN_SPEC = path.join(FE_NEUDELA, 'golden', 'spec', 'neudela-tmf736.yaml');
const OVERRIDES = path.join(FE_NEUDELA, 'golden', 'spec', 'neudela-tmf736.overrides.yaml');
const GOLDEN_APP = path.join(FE_NEUDELA, 'golden', 'app', 'neudela-tmf736');
const LAB_ONLY = [/^README\.md$/, /^neudela-fe-template\.yaml$/, /^e2e\//, /^node_modules\//, /^dist\//];
const SKIP = new Set(['node_modules', 'dist', '.git']);

let failures = 0;
const pass = (m) => console.log(`PASS  ${m}`);
const fail = (m) => { failures += 1; console.log(`FAIL  ${m}`); };

const cli = (...args) => execFileSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8' });
const lf = (b) => b.toString('utf8').replace(/\r\n/g, '\n');

function tree(dir, base = dir, out = new Map()) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) tree(abs, base, out);
    else out.set(path.relative(base, abs).split(path.sep).join('/'), readFile(abs));
  }
  return out;
}

function compare(label, a, b, { ignoreA = [], ignoreB = [] } = {}) {
  const diffs = [];
  for (const [f, c] of a) {
    if (ignoreA.some((re) => re.test(f))) continue;
    if (!b.has(f)) diffs.push(`only in first: ${f}`);
    else if (b.get(f) !== c) diffs.push(`differs: ${f}`);
  }
  for (const f of b.keys()) if (!a.has(f) && !ignoreB.some((re) => re.test(f))) diffs.push(`only in second: ${f}`);
  if (diffs.length) fail(`${label}\n        ${diffs.slice(0, 12).join('\n        ')}${diffs.length > 12 ? `\n        … ${diffs.length - 12} more` : ''}`);
  else pass(`${label} (${a.size} files)`);
  return diffs.length === 0;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-neudela-golden-'));
try {
  // 1. spec
  const spec1 = path.join(tmp, 'spec1.yaml');
  const spec2 = path.join(tmp, 'spec2.yaml');
  for (const out of [spec1, spec2]) cli('fe-spec', '--component', path.join(DOCUMENTS, 'tmf736', '5.0.0'), '--ui', 'neudela', '--backend', 'nest', '--overrides', OVERRIDES, '--out', out);
  const s1 = lf(fs.readFileSync(spec1));
  if (s1 === lf(fs.readFileSync(spec2))) pass('fe-spec --ui neudela: two runs byte-identical');
  else fail('fe-spec --ui neudela: two runs differ');
  if (UPDATE) fs.writeFileSync(GOLDEN_SPEC, s1);
  if (fs.existsSync(GOLDEN_SPEC) && lf(fs.readFileSync(GOLDEN_SPEC)) === s1) pass('fe-spec --ui neudela == golden/spec/neudela-tmf736.yaml');
  else fail('fe-spec --ui neudela differs from golden/spec/neudela-tmf736.yaml (run --update after reviewing)');

  // 2. app
  const apps = ['a', 'b'].map((k) => {
    const out = path.join(tmp, k);
    cli('fe-gen', 'scaffold', '--spec', GOLDEN_SPEC, '--out', out);
    const [name] = fs.readdirSync(out);
    return tree(path.join(out, name));
  });
  compare('fe-gen scaffold: two runs byte-identical', apps[0], apps[1]);
  if (UPDATE) {
    fs.rmSync(GOLDEN_APP, { recursive: true, force: true });
    for (const [f, c] of apps[0]) {
      writeFile(path.join(GOLDEN_APP, f), c);
    }
    console.log(`      recorded golden/app/neudela-tmf736 (${apps[0].size} files)`);
  }
  compare('fe-gen scaffold == golden/app/neudela-tmf736', apps[0], tree(GOLDEN_APP));

  // 3. golden == lab
  if (fs.existsSync(LAB)) compare('golden/app/neudela-tmf736 == results/fe-neudela/neudela-lab', tree(GOLDEN_APP), tree(LAB), { ignoreA: [/^\.neudela-manifest\.json$/], ignoreB: LAB_ONLY });
  else console.log('SKIP  results/fe-neudela/neudela-lab not present — golden vs lab not checked');

  // 4. mistakes
  const refused = (label, expected, args, out) => new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8' }, (err, stdout, stderr) => {
      const said = `${stdout}${stderr}`;
      if (!err) fail(`refuses ${label}: accepted`);
      else if (!said.includes(expected) || /\n\s+at /.test(said)) fail(`refuses ${label}: expected "${expected}", got\n        ${said.trim().split('\n').slice(0, 6).join('\n        ')}`);
      else if (out && fs.existsSync(out) && tree(out).size) fail(`refuses ${label}: left files in the output folder`);
      else pass(`refuses ${label}`);
      resolve();
    });
  });
  const mistake = (name, change) => {
    const spec = yaml.load(s1);
    change(spec.app);
    const file = path.join(tmp, `${name}.yaml`);
    fs.writeFileSync(file, yaml.dump(spec));
    const out = path.join(tmp, `out-${name}`);
    return [['fe-gen', 'scaffold', '--spec', file, '--out', out], out];
  };
  await Promise.all([
    refused('a request shape with an unknown attribute', '.shapes.FVO: "nama" is not one of the properties of ', ...mistake('shape', (app) => { Object.values(app.schemas).find((x) => x.shapes).shapes.FVO.push('nama'); })),
    refused('a lookup nobody defined', 'unknown lookup "nobody"', ...mistake('lookup', (app) => {
      const [page] = Object.values(app.pages).filter((p) => JSON.stringify(p.config?.form?.fields ?? []).includes('"lookup"'));
      page.config.form.fields.find((f) => f.item).item.fields.find((f) => f.lookup).lookup = 'nobody';
    })),
    refused('a limit that means nothing for its field', 'maxLength is no rule for a repeatable field', ...mistake('limit', (app) => {
      Object.values(app.pages).flatMap((p) => p.config?.form?.fields ?? []).find((f) => f.kind === 'repeatable').maxLength = 5;
    })),
    refused('a component folder that does not exist', 'does not exist', ['fe-spec', '--ui', 'neudela', '--component', '../documents/tmf000/1.0.0']),
  ]);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failures ? `${failures} failure(s)` : 'all neudela golden checks passed');
process.exit(failures ? 1 : 0);
