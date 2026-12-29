import fs from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { meant } from './names.mjs';
import { part } from './lines.mjs';

const TYPES = { string: 'teks', integer: 'bilangan bulat', number: 'angka', boolean: 'true atau false', array: 'daftar', object: 'kumpulan kunci', null: 'kosong' };
const validators = new Map();

const place = (pointer) => pointer.split('/').filter(Boolean).map((p) => (/^\d+$/.test(p) ? `[${Number(p) + 1}]` : p.replaceAll('~1', '/').replaceAll('~0', '~'))).join('.').replaceAll('.[', '[');

/** One error of the validator in words: what is wrong, how to make it right, and where. */
function explain(e) {
  const where = place(e.instancePath);
  const about = where ? `${where}: ` : '';
  switch (e.keyword) {
    case 'additionalProperties': {
      const key = e.params.additionalProperty;
      return { what: `${about}kunci "${key}" tidak dikenal`, fix: meant(key, Object.keys(e.parentSchema.properties ?? {})), at: `${e.instancePath}/${part(key)}` };
    }
    case 'required': return { what: `${about}kunci "${e.params.missingProperty}" belum ada`, fix: e.parentSchema.properties?.[e.params.missingProperty]?.description ?? '' };
    case 'type': return { what: `${about}harus berupa ${[e.params.type].flat().map((t) => TYPES[t]).join(' atau ')}`, fix: '' };
    case 'enum': return { what: `${about}"${e.data}" tidak dikenal`, fix: meant(e.data, e.params.allowedValues.map(String)) };
    case 'const': return { what: `${about}harus ${e.params.allowedValue}`, fix: '' };
    case 'pattern': return { what: `${about}"${e.data}" tidak sesuai bentuknya`, fix: e.parentSchema.description ?? `bentuknya ${e.params.pattern}` };
    case 'uniqueItems': return { what: `${about}ada yang ditulis dua kali`, fix: '' };
    case 'minLength': case 'minItems': case 'minProperties': return { what: `${about}tidak boleh kosong`, fix: e.parentSchema.description ?? '' };
    case 'maxLength': return { what: `${about}terlalu panjang`, fix: `paling panjang ${e.params.limit} huruf` };
    case 'minimum': case 'maximum': return { what: `${about}${e.data} di luar batas`, fix: `${e.keyword === 'minimum' ? 'paling kecil' : 'paling besar'} ${e.params.limit}` };
    default: return { what: `${about}tidak sesuai bentuknya`, fix: e.parentSchema.description ?? '' };
  }
}

/**
 * Checks data against a schema.
 *
 * @param {string} schemaFile
 * @param {(e: object) => object | null | undefined} own  a better explanation for some errors: undefined =
 *   the usual one, null = this one says nothing by itself
 * @returns {{ what: string, fix: string, at: string }[]} each thing once
 */
export function shapeProblems(schemaFile, data, own = () => undefined) {
  if (!validators.has(schemaFile)) {
    const ajv = new Ajv2020({ allErrors: true, strict: false, verbose: true });
    validators.set(schemaFile, ajv.compile(JSON.parse(fs.readFileSync(schemaFile, 'utf8'))));
  }
  const validate = validators.get(schemaFile);
  if (validate(data)) return [];
  // of a choice, only what is said about the choice itself: its members all complain in their own way
  const choices = validate.errors.filter((e) => ['anyOf', 'oneOf'].includes(e.keyword));
  const inChoice = (e) => choices.some((c) => e !== c && e.schemaPath.startsWith(`${c.schemaPath}/`));
  const out = new Map();
  for (const e of validate.errors) {
    const said = own(e);
    if (said === null || (said === undefined && (inChoice(e) || ['if', 'not', 'propertyNames'].includes(e.keyword)))) continue;
    const problem = { at: e.instancePath, fix: '', ...(said ?? explain(e)) };
    out.set(`${problem.at} ${problem.what}`, problem);
  }
  return [...out.values()];
}
