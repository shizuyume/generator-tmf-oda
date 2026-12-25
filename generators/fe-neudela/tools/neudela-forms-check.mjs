#!/usr/bin/env node
/**
 * The rules of dynamic forms in the portal (src/fill/engine.ts) against the cases both sides are
 * tested with (generators/shared/forms/vectors.json; the Go service: platform/forms). No install.
 *
 *   node generators/fe-neudela/tools/neudela-forms-check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { GENERATORS, NEUDELA_LAB } from '../../shared/paths.mjs';

const { evaluate, checkAnswers, checkDefinition, inOrder } = await import(url.pathToFileURL(path.join(NEUDELA_LAB, 'src', 'fill', 'engine.ts')).href);
const { forms, visibility, answers, definitions } = JSON.parse(fs.readFileSync(path.join(GENERATORS, 'shared', 'forms', 'vectors.json'), 'utf8'));

let failures = 0;
const same = (label, got, wanted) => {
  if (isDeepStrictEqual(got, wanted)) return;
  failures += 1;
  console.log(`FAIL  ${label}\n        wanted ${JSON.stringify(wanted)}\n        got    ${JSON.stringify(got)}`);
};

for (const { name, form, answers: given, shown, required } of visibility) {
  const { definition } = forms[form];
  const now = evaluate(definition, given);
  const codes = inOrder(definition).map((f) => f.code);
  same(`${form}: ${name}`, { shown: codes.filter((c) => now.shown.has(c)), required: codes.filter((c) => now.required.has(c)) }, { shown, required });
}
for (const { name, form, change, answers: all, files, errors } of answers) {
  const { definition, sample } = forms[form];
  same(`${form}: ${name}`, checkAnswers(definition, all ?? { ...sample.answers, ...change.answers }, files ?? { ...sample.files, ...change.files }), errors);
}
for (const { name, form, definition, attributes, errors } of definitions) same(`definition: ${name}`, checkDefinition(definition ?? forms[form].definition, attributes), errors);

const count = visibility.length + answers.length + definitions.length;
console.log(failures ? `${failures} of ${count} cases failed` : `PASS  the portal decides ${count} cases of a dynamic form as the service does`);
process.exit(failures ? 1 : 0);
