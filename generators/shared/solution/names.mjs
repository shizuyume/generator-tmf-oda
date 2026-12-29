import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { GENERATORS, SPECS } from '../paths.mjs';

/**
 * Words the generated Go code needs itself, so no component can be called so. The same as in
 * be-go/internal/naming/naming.go; tools/solution-check-test.mjs compares them.
 */
export const RESERVED = new Set(`
  app platform internal cmd migrations api main test testdata context errors time http json sql gin gorm config
  filter event hub listener outbox apperr auth resources runtime webhook
  any bool byte comparable error false float32 float64 int int64 iota len make new nil string true uint append cap
  close copy delete panic print recover max min clear
  break case chan const continue default defer else fallthrough for func go goto if import interface map package
  range return select struct switch type var`.trim().split(/\s+/));

let platform;
/**
 * What the platform has in every database: a component with one of these names would share its
 * directory of migrations, or its tables could be taken for those of the platform.
 */
export function platformNames() {
  if (platform) return platform;
  const dir = path.join(GENERATORS, 'be-go', 'templates', 'files', 'service');
  platform = new Set(['schema']); // schema_migrations_<directory>
  for (const file of fs.readdirSync(dir)) {
    const [, name] = /^([a-z]+)(?:\.\d+)?\.up\.sql\.tmpl$/.exec(file) ?? [];
    if (!name) continue;
    platform.add(name);
    for (const [, first] of fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/CREATE TABLE "([a-z]+)/g)) platform.add(first);
  }
  return platform;
}

/** Edits between two words, for guessing what was meant. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The name somebody meant with one that is not there; null when none is close. */
export function nearest(name, known) {
  const near = [...known].map((k) => ({ k, d: distance(String(name).toLowerCase(), k.toLowerCase()) })).sort((a, b) => a.d - b.d)[0];
  return near && near.d <= Math.max(1, Math.floor(near.k.length / 3)) ? near.k : null;
}

/** The same in words, or all there are. */
export function meant(name, known) {
  const list = [...known];
  const near = nearest(name, list);
  return near ? `mungkin maksudnya ${near}` : list.length ? `yang ada: ${list.join(', ')}` : '';
}

/** A text of the solution in a language: written once for all of them, or once for each. */
export const inLanguage = (label, language) => (label && typeof label === 'object' ? label[language] ?? Object.values(label)[0] : label ?? null);

/** What people call an API of TM Forum (specs/names/tmf687.yaml). */
export function namesOf(tmf) {
  const file = path.join(SPECS, 'names', `tmf${tmf}.yaml`);
  return fs.existsSync(file) ? yaml.load(fs.readFileSync(file, 'utf8')) : {};
}
