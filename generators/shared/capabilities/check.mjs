#!/usr/bin/env node
/**
 * node generators/shared/capabilities/check.mjs
 *
 * The contract of capabilities (schema, example) and the rules the services and the browser share: vectors.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { GENERATORS, REPO } from '../paths.mjs';
import { allowed, answer, referenceTo, request, search } from './rules.mjs';

const Ajv = createRequire(path.join(GENERATORS, 'package.json'))('ajv/dist/2020').default;
const HERE = path.join(GENERATORS, 'shared', 'capabilities');
const text = (...file) => fs.readFileSync(path.join(...file), 'utf8').replaceAll('\r\n', '\n');
const vectors = JSON.parse(text(HERE, 'vectors.json'));

let failures = 0, checks = 0;
function say(ok, label, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`FAIL  ${label}${detail === undefined ? '' : `\n        ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
}

const schema = text(HERE, 'capabilities.schema.json');
const valid = new Ajv({ strict: false, allErrors: true }).compile(JSON.parse(schema));
for (const [name, list] of Object.entries(vectors.lists)) say(valid(list), `list ${name} fits the schema`, valid.errors);
const contract = path.join(REPO, 'docs', 'solution-engine', 'kontrak');
if (fs.existsSync(contract)) {
  say(text(contract, 'capabilities.schema.json') === schema, 'the schema is that of the contract');
  const example = JSON.parse(text(contract, 'capabilities.example.json'));
  say(valid(example), 'the example of the contract fits the schema', valid.errors);
}
const twin = path.join(GENERATORS, 'be-go', 'internal', 'capability', 'testdata', 'vectors.json');
say(text(twin) === text(HERE, 'vectors.json'), 'the Go services are held to the same vectors.json');

const keys = (o) => Object.fromEntries(['resources', 'events', 'actions', 'queries'].map((k) => [k, Object.keys(o[k])]));
const DO = {
  request: (l, c) => request(l, c.name, c.input),
  search: (l, c) => search(l, c.name, c.input, c.page),
  answer: (l, c) => answer(l, c.name, c.status, c.headers, c.said),
  reference: (l, c) => referenceTo(l, c.name, c.doc, c.zone),
  allowed: (l, c) => keys(allowed(l, (p) => c.may.includes(p))),
};
for (const c of vectors.cases) {
  let is, problem;
  try { is = DO[c.what](structuredClone(vectors.lists[c.list]), structuredClone(c)); } catch (e) { problem = 'code' in e ? { input: e.input, code: e.code } : e.stack; }
  say(isDeepStrictEqual(is, c.is) && isDeepStrictEqual(problem, c.problem), `${c.what}: ${c.case}`, problem ?? is);
}
console.log(failures ? `${failures} of ${checks} checks failed` : `PASS  capabilities: ${checks} checks, ${vectors.cases.length} shared cases`);
process.exitCode = failures ? 1 : 0;
