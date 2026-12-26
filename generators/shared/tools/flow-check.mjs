#!/usr/bin/env node
/**
 * The contract of flows, and the rules that the services and the browser share.
 *
 *   node generators/shared/tools/flow-check.mjs                    schema, examples, rules (no install, no Go)
 *   node generators/shared/tools/flow-check.mjs --random [n] [seed]   also n random conditions and values in both
 *                                                                  JavaScript and Go (needs Go)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { GENERATORS, REPO } from '../paths.mjs';
import { OPERATORS, TAKES, holds, resolve, valueOf } from '../flow/rules.mjs';

const need = createRequire(path.join(GENERATORS, 'package.json'));
const Ajv = need('ajv/dist/2020').default;
const yaml = need('js-yaml');
const FLOW = path.join(GENERATORS, 'shared', 'flow');
const CONTRACT = path.join(REPO, 'docs', 'solution-engine', 'kontrak');
const text = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

let failures = 0, checks = 0;
function say(ok, label, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`FAIL  ${label}${detail === undefined ? '' : `\n        ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
}
const equal = (label, got, wanted) => say(isDeepStrictEqual(got, wanted), label, `wanted ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`);

// ── schema: the examples pass, and what has the wrong shape does not ──
const valid = new Ajv({ allErrors: true, strict: false }).compile(JSON.parse(text(path.join(FLOW, 'flow.schema.json'))));
const examples = yaml.loadAll(text(path.join(FLOW, 'testdata', 'examples.flow.yaml')));
for (const doc of examples) say(valid(doc), `${doc.name} fits the schema`, valid.errors?.slice(0, 3));
equal('the examples use every type of step', [...new Set(examples.flatMap((d) => d.steps.map((s) => s.type)))].sort(),
  ['action', 'approval', 'decision', 'each', 'end', 'find', 'flow', 'parallel', 'undo', 'wait', 'waitEvent']);
const [first, , third] = examples;
const refused = (what, doc, change) => {
  const broken = structuredClone(doc);
  change(broken, (id) => broken.steps.find((s) => s.id === id));
  say(!valid(broken), `the schema refuses ${what}`);
};
refused('an unknown key', first, (d, s) => { s('approve').wo = 1; });
refused('an unknown type of step', first, (d, s) => { s('approve').type = 'vote'; });
refused('a condition with two operators', first, (d) => { d.start.when = { field: 'start.a', is: 1, isNot: 2 }; });
refused('a condition without one', first, (d) => { d.start.when = { field: 'start.a' }; });
refused('questions that have no order', third, (d) => { d.start.manual.ask = { order: { type: 'text' } }; });
refused('a question named by', third, (d) => { d.start.manual.ask[0].name = 'by'; });
refused('a path that is none', third, (d) => { d.start.about = 'pesanan ini'; });
refused('rows without columns', first, (d, s) => { s('approve').show[2].of = []; });
refused('a step named undo', first, (d, s) => { s('done').id = 'undo'; });
refused('two ways to start', first, (d) => { d.start.manual = {}; });

// ── what the plans show is what is here ──
if (fs.existsSync(CONTRACT)) {
  for (const [ours, theirs] of [['flow.schema.json', 'flow.schema.json'], ['testdata/examples.flow.yaml', 'flow.example.yaml']]) {
    say(text(path.join(FLOW, ours)) === text(path.join(CONTRACT, theirs)), `shared/flow/${ours} is docs/solution-engine/kontrak/${theirs}`);
  }
  const block = text(path.join(CONTRACT, 'flow-api.md')).match(/```json\n(\{ "resources": \[[\s\S]*?)```/)?.[1];
  const { resources } = JSON.parse(text(path.join(FLOW, 'access.json')));
  equal('shared/flow/access.json is the list in flow-api.md, 2', resources, block && JSON.parse(block).resources);
}

// ── the rules, on the cases the Go service is tested with too ──
const vectors = JSON.parse(text(path.join(FLOW, 'vectors.json')));
const scope = { data: vectors.data, zone: vectors.zone };
for (const { title, when, holds: wanted } of vectors.cases) equal(`condition: ${title}`, holds(when, scope), wanted);
for (const { path: where, gives } of vectors.paths) equal(`path: ${where}`, resolve(scope.data, where), gives);
for (const { title, value, gives, unclear } of vectors.values) equal(`value: ${title}`, valueOf(value, scope), unclear ? null : gives);

/** Every condition in a case, also those inside of others. */
const parts = (c) => [c, ...(c.all ?? c.any ?? (c.where ? [c.where] : [])).flatMap(parts)];
const judged = vectors.cases.flatMap((c) => parts(c.when).map((when) => ({ when, holds: c.holds })));
for (const op of OPERATORS) {
  const answers = new Set(judged.filter(({ when }) => Object.hasOwn(when, op)).map((c) => c.holds));
  say(answers.has(true) && answers.has(false), `${op} has a case that holds and one that does not`, [...answers]);
}
for (const take of TAKES) say(judged.some(({ when }) => when.take === take), `take: ${take} has a case`);
for (const key of ['all', 'any', 'some', 'every', 'none']) say(judged.some(({ when }) => Object.hasOwn(when, key)), `${key} has a case`);
equal('the schema knows the same operators', Object.keys(JSON.parse(text(path.join(FLOW, 'flow.schema.json'))).$defs.compare.properties).filter((k) => !['field', 'take'].includes(k)).sort(), [...OPERATORS].sort());
const copy = path.join(GENERATORS, 'be-go', 'internal', 'when', 'testdata', 'vectors.json');
say(text(copy) === text(path.join(FLOW, 'vectors.json')), 'copy generators/shared/flow/vectors.json to generators/be-go/internal/when/testdata/');

// ── random conditions and values: what this file says about them, Go has to say too ──
const at = process.argv.indexOf('--random');
if (at > 0) {
  const [count, seed] = [Number(process.argv[at + 1] ?? 60000), Number(process.argv[at + 2] ?? Date.now() % 1e6)];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-check-'));
  const file = path.join(dir, 'random.ndjson');
  const told = random(count, seed, file);
  const go = spawnSync('go', ['test', '-count=1', '-run', 'TestRandom', '-v', './internal/when'], { cwd: path.join(GENERATORS, 'be-go'), env: { ...process.env, WHEN_RANDOM: file }, encoding: 'utf8' });
  const summary = go.stdout?.match(/\d+ compared, \d+ different/)?.[0];
  say(go.status === 0 && summary, `Go says the same about ${count} random conditions and values (seed ${seed})`, (go.stdout ?? '').slice(0, 3000) + (go.stderr ?? go.error?.message ?? ''));
  console.log(`      random, seed ${seed}: ${JSON.stringify(told)}; ${summary ?? 'no answer from Go'}`);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `${failures} of ${checks} checks failed` : `PASS  flows: ${checks} checks (${vectors.cases.length} conditions, ${vectors.paths.length} paths, ${vectors.values.length} values)`);
process.exit(failures ? 1 : 0);

function random(count, seed, file) {
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const some = (n, make) => Array.from({ length: Math.floor(rnd() * n) }, make);
  const scalars = [0, 1, -1, 10, 0.1, 0.2, 0.3, 1e3, 1.5e-3, 999999999999999, 12345678.91, -0.5, '10', '010', '-3', ' 7 ', '1.50', '1e2', '1e999', 'a', 'A', 'abc', '', ' ', '\u00a0', '\ufeff', 'true', true, false, null,
    '2026-12-26', '2026-02-30', '2026-12-26T10:00:00Z', '2026-12-26T17:00:00+07:00', '2026-12-26T10:00Z', '2026-12-26T10:00:00.123456Z', '2026-12-26T24:00:00Z', '2026-12-26T10:00:00', '2026-13-01', '9999-12-31', '0000-01-01', 'é', 'e\u0301', 'İ', '٣', '１'];
  const written = scalars.filter((x) => x !== null);
  const measure = () => (rnd() < 0.6 ? { value: pick(scalars), unit: pick(['IDR', 'USD', '', null, 3]) } : { amount: pick(scalars), units: pick(['pcs', 'kg']) });
  const thing = (d = 0) => {
    const r = rnd();
    if (r < 0.12) return measure();
    if (r < 0.65 || d > 2) return pick(scalars);
    if (r < 0.83) return some(4, () => thing(d + 1));
    return Object.fromEntries(['id', 'name', 'x', 'y', 'startDateTime'].filter(() => rnd() < 0.45).map((k) => [k, thing(d + 1)]));
  };
  const paths = ['a', 'b', 'c', 'a.x', 'a.y', 'b.id', 'c.x.y', 'a.x.id', 'gone', 'b.x.x', 'item', 'item.x', 'now', 'a[]', 'a[0]', 'b[1].x', 'c[x=10].y', 'a[id=a]', 'b[x.y=1].x', 'c[].x', 'a[x=10', '.a', 'a.', 'a[=1]'];
  const takes = [undefined, undefined, undefined, ...TAKES];
  const spans = ['1d', '12h', '30m', '2w', '24h', 'x', '99999w'];
  const from = () => ({ from: pick(paths), ...(rnd() < 0.3 && { take: pick(TAKES) }), ...(rnd() < 0.2 && { or: pick(written) }), ...(rnd() < 0.2 && { plus: pick(spans) }), ...(rnd() < 0.1 && { minus: pick(spans) }) });
  const side = () => (rnd() < 0.1 ? { value: rnd() < 0.7 ? { value: pick([1, 10, '10', 0.3, 'a']), unit: pick(['IDR', 'USD']) } : { amount: pick([1, 10]), units: 'pcs' } } : rnd() < 0.5 ? pick(written) : from());
  const condition = (d = 0) => {
    const r = rnd();
    if (d < 2 && r < 0.12) return { [pick(['all', 'any'])]: some(4, () => condition(d + 1)) };
    if (d < 2 && r < 0.24) return { [pick(['some', 'every', 'none'])]: pick(paths), where: condition(d + 1) };
    const op = pick(OPERATORS), take = pick(takes);
    const other = op === 'filled' ? rnd() < 0.5 : op === 'in' || op === 'notIn' ? [pick(written), pick(written)] : op === 'between' ? [side(), side()] : side();
    return { field: pick(paths), ...(take && { take }), [op]: other };
  };
  const value = (d = 0) => {
    const r = rnd();
    if (r < 0.1 || d > 2) return pick(scalars);
    if (r < 0.55) return from();
    if (r < 0.7) return { text: some(4, () => pick(['Untuk ', ', ', '{x y}', '{', '}', ...paths.map((p) => `{${p}}`)])).join('') };
    if (r < 0.75) return { value: thing(2) };
    if (r < 0.88) return { each: pick(paths), ...(rnd() < 0.4 && { when: condition(1) }), as: value(d + 1) };
    return Object.fromEntries(['p', 'q', 'r'].filter(() => rnd() < 0.7).map((k) => [k, value(d + 1)]));
  };
  const told = { true: 0, false: 0, null: 0, values: 0, nothing: 0, unclear: 0 };
  const lines = Array.from({ length: count }, () => {
    // through JSON, so both languages read the same numbers
    const x = JSON.parse(JSON.stringify({ data: { now: '2026-12-26T10:00:00.000Z', a: thing(), b: thing(), c: thing() }, when: condition(), value: value() }));
    const s = { data: x.data, zone: 'Asia/Jakarta' }, answer = holds(x.when, s), said = valueOf(x.value, s);
    told[answer] += 1;
    told[said === null ? 'unclear' : said === undefined ? 'nothing' : 'values'] += 1;
    return JSON.stringify({ ...x, holds: answer, ...(said === null ? { unclear: true } : { gives: said }) });
  });
  fs.writeFileSync(file, lines.join('\n'));
  return told;
}
