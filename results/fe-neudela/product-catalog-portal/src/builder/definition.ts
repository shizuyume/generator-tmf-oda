// A form while it is put together: every change takes the definition and gives another one. No React in here.
// What a form has to be before somebody can fill it in is in fill/engine.ts.

import { NO_WORDS, hasOptions, inOrder, operatorsOf } from '../fill/engine';
import type { Answers, Definition, FieldType, FormCondition, FormField, FormFile, FormOption, FormRule, FormSection, Operator } from '../fill/engine';
import type { BuilderConfig } from '../resource/types';

export type Lists = BuilderConfig['lists'];

/** One thing in the form that can be picked: a section, or a question. */
export interface Spot { kind: 'section' | 'field'; code: string }
export const sameSpot = (a: Spot | null | undefined, b: Spot | null | undefined) => !!a && !!b && a.kind === b.kind && a.code === b.code;

/** Where a question is, or goes: how many of its section come before it. */
export interface Position { section: string; index: number }

/** The list with something more in it, before what was at this place. */
export const putIn = <T>(list: T[], at: number, ...added: T[]): T[] => [...list.slice(0, at), ...added, ...list.slice(at)];

export const fieldsIn = (d: Definition, section: string) => d.fields.filter((f) => f.sectionCode === section);
export const optionsOf = (d: Definition, field: string) => d.options.filter((o) => o.fieldCode === field);
export const conditionsOf = (d: Definition, rule: FormRule) => d.conditions.filter((c) => c.ruleCode === rule.code);
export const rulesAbout = (d: Definition, { kind, code }: Spot) => d.rules.filter((r) => (kind === 'field' ? r.targetFieldCode : r.targetSectionCode) === code);
/** What the answers are at the start. */
export const firstAnswers = (fields: FormField[]): Answers => Object.fromEntries(fields.filter((f) => f.defaultValue).map((f) => [f.code, f.type === 'multi_select' ? f.defaultValue!.split(',') : f.defaultValue]));
export const targetOf = (r: FormRule): Spot => (r.targetFieldCode ? { kind: 'field', code: r.targetFieldCode } : { kind: 'section', code: r.targetSectionCode ?? '' });
export const isThere = (d: Definition, { kind, code }: Spot) => (kind === 'field' ? d.fields : d.sections).some((x) => x.code === code);

// ── codes ──
// What refers to a question does so by its code, and so do the answers later on. Nobody sees one: what is
// added here has a number at first, and gets a code from its words when it is written down.

let count = 0;
const newCode = () => `+${(count += 1)}`;
const isNew = (code: string) => code.startsWith('+');

/** The service keeps codes of up to 50 characters; the end is for a number. */
const LONGEST = 44;

/** `Apakah toilet sudah bersih?` → `apakah_toilet_sudah_bersih`, unless another one has it. */
function codeFrom(words: string, taken: string[], otherwise: string): string {
  const all = words.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const code = (all.length > LONGEST ? all.slice(0, LONGEST).replace(/_[^_]*$/, '') : all) || otherwise;
  let n = 1;
  while (taken.includes(n === 1 ? code : `${code}_${n}`)) n += 1;
  return n === 1 ? code : `${code}_${n}`;
}

/** The codes for what was added, by its number. Those that are `made` stay, whatever the words are by now. */
export function codesFor(d: Definition, made: ReadonlyMap<string, string>): Map<string, string> {
  const codes = new Map<string, string>();
  const give = (all: { code: string; words: string }[], otherwise: string) => {
    const taken = all.flatMap(({ code }) => (isNew(code) ? made.get(code) ?? [] : code));
    for (const { code, words } of all.filter((x) => isNew(x.code))) {
      const own = made.get(code) ?? codeFrom(words, taken, otherwise);
      codes.set(code, own);
      taken.push(own);
    }
  };
  give(d.sections.map((s) => ({ code: s.code, words: s.name })), 'section');
  give(d.fields.map((f) => ({ code: f.code, words: f.label })), 'question');
  for (const f of d.fields) give(optionsOf(d, f.code).map((o) => ({ code: o.value, words: o.label })), 'option');
  return codes;
}

// ── from the record, and back into it ──

const words = (text?: string) => (text === NO_WORDS ? '' : text ?? '');
/** What stands in for words is none here. */
export const spoken = (d: Definition): Definition => ({
  ...d,
  sections: d.sections.map((s) => ({ ...s, name: words(s.name) })),
  fields: d.fields.map((f) => ({ ...f, label: words(f.label) })),
  options: d.options.map((o) => ({ ...o, label: words(o.label) })),
});

/** An entry has an id of its own at every save, which means nothing: what refers to it does so by its code. */
const entry = ({ id: _id, href: _href, ...values }: Record<string, any>) => values;

export function read(record: Record<string, any>, lists: Lists): Definition {
  const list = <T>(name: keyof Lists): T[] => (record[lists[name]] ?? []).map(entry);
  const [fields, rules] = [list<FormField>('fields'), list<FormRule>('rules')];
  // what belongs to nothing would turn up again at the next question that gets the code
  const owned = <T extends { fieldCode: string }>(all: T[]) => all.filter((x) => fields.some((f) => f.code === x.fieldCode));
  return spoken({
    sections: list<FormSection>('sections'),
    fields,
    options: owned(list<FormOption>('options')),
    files: owned(list<FormFile>('files')),
    rules,
    conditions: list<FormCondition>('conditions').filter((c) => rules.some((r) => r.code === c.ruleCode)),
  });
}

/** Without what is empty: an attribute that was cleared is none. */
const kept = <T extends object>(x: T) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== '' && v !== null && v !== undefined)) as T;
const said = (text: string) => text.trim() || NO_WORDS;

/** A line that was left empty at the end of a list of options is none, once there are two others. */
export function withoutBlanks(d: Definition): Definition {
  const filled = (o: FormOption) => o.label.trim() !== '';
  const enough = new Set(d.fields.map((f) => f.code).filter((code) => optionsOf(d, code).filter(filled).length >= 2));
  return d.options.every((o) => filled(o) || !enough.has(o.fieldCode)) ? d : { ...d, options: d.options.filter((o) => filled(o) || !enough.has(o.fieldCode)) };
}

/** The definition as the service keeps it. */
export function written(whole: Definition, made: ReadonlyMap<string, string> = new Map()): Definition {
  const d = withoutBlanks(whole);
  const codes = codesFor(d, made);
  const to = <T extends string | undefined>(code: T) => (codes.get(code ?? '') ?? code) as T;
  const chosen = (value: string | undefined, by: string) => (d.options.some((o) => o.fieldCode === by) ? value?.split(',').map(to).join() : value);
  return {
    sections: d.sections.map((s) => kept({ ...s, code: to(s.code), name: said(s.name) })),
    fields: d.fields.map((f) => kept({ ...f, code: to(f.code), sectionCode: to(f.sectionCode), label: said(f.label), defaultValue: chosen(f.defaultValue, f.code) })),
    options: d.options.map((o) => kept({ ...o, fieldCode: to(o.fieldCode), value: to(o.value), label: said(o.label) })),
    files: d.files.map((x) => kept({ ...x, fieldCode: to(x.fieldCode) })),
    rules: d.rules.map((r) => kept({ ...r, targetFieldCode: to(r.targetFieldCode), targetSectionCode: to(r.targetSectionCode) })),
    conditions: d.conditions.map((c) => kept({ ...c, triggerFieldCode: to(c.triggerFieldCode), value: chosen(c.value, c.triggerFieldCode) })),
  };
}

const text = (x: object) => JSON.stringify(Object.entries(kept(x)).sort(([a], [b]) => (a < b ? -1 : 1)));

/** What to send so that the service has `to` instead of `from`, both as they are written: the lists that differ. null = nothing. */
export function changes(from: Definition, to: Definition, lists: Lists): Record<string, object[]> | null {
  const differ = (Object.keys(lists) as (keyof Lists)[]).filter((k) => from[k].length !== to[k].length || from[k].some((x, i) => text(x) !== text(to[k][i])));
  return differ.length ? Object.fromEntries(differ.map((k) => [lists[k], to[k]])) : null;
}

/** Everything that belongs to a question or a section, as one text. */
const contentOf = (d: Definition, spot: Spot) => [
  ...(spot.kind === 'field' ? d.fields : d.sections).filter((x) => x.code === spot.code).map(text),
  ...optionsOf(d, spot.kind === 'field' ? spot.code : '').map(text),
  ...d.files.filter((x) => spot.kind === 'field' && x.fieldCode === spot.code).map(text),
  ...rulesAbout(d, spot).map((r) => text({ ...r, code: '' }) + conditionsOf(d, r).map((c) => text({ ...c, ruleCode: '' })).join()),
].join('\n');

/** How two versions of a form differ, both as they are written: what only one of them has, and what is in both but not the same. */
export function differences(mine: Definition, theirs: Definition): { mine: Spot[]; theirs: Spot[]; both: Spot[]; order: boolean } {
  const spots = (d: Definition): Spot[] => [...d.sections.map(({ code }) => ({ kind: 'section' as const, code })), ...inOrder(d).map(({ code }) => ({ kind: 'field' as const, code }))];
  const [here, there] = [spots(mine).filter((s) => isThere(theirs, s)), spots(theirs).filter((s) => isThere(mine, s))];
  return {
    mine: spots(mine).filter((s) => !isThere(theirs, s)),
    theirs: spots(theirs).filter((s) => !isThere(mine, s)),
    both: here.filter((s) => contentOf(mine, s) !== contentOf(theirs, s)),
    order: here.some((s, i) => !sameSpot(s, there[i])),
  };
}

// ── adding ──

export interface Made { definition: Definition; spot: Spot }

/** What a question of a kind starts with. */
const START: Partial<Record<FieldType, Partial<FormField>>> = {
  rating: { minValue: '1', maxValue: '5' },
  photo_upload: { minFiles: 1, maxFiles: 3, maxFileSizeKb: 5120 },
  file_attachment: { minFiles: 1, maxFiles: 1, maxFileSizeKb: 5120 },
};
const FILES: Partial<Record<FieldType, string[]>> = {
  photo_upload: ['image/jpeg', 'image/png'],
  file_attachment: ['application/pdf', 'image/jpeg', 'image/png'],
};
const STATIC: FieldType[] = ['instruction', 'section_header', 'static_information'];

/** After the section with this code; without one at the end. */
export function addSection(d: Definition, name: string, after?: string): Made {
  const code = newCode();
  const at = after === undefined ? d.sections.length : d.sections.findIndex((s) => s.code === after) + 1;
  return { definition: { ...d, sections: putIn(d.sections, at, { code, name }) }, spot: { kind: 'section', code } };
}

/** Puts questions where they belong; the list of them is always in the order of the form. */
const placed = (d: Definition, fields: FormField[], { section, index }: Position): Definition => {
  const [there, others] = [fieldsIn(d, section), d.fields.filter((f) => f.sectionCode !== section)];
  const next = { ...d, fields: [...others, ...putIn(there, index, ...fields.map((f) => ({ ...f, sectionCode: section })))] };
  return { ...next, fields: inOrder(next) };
};

export function addField(d: Definition, type: FieldType, at: Position): Made {
  const code = newCode();
  const field: FormField = { code, sectionCode: at.section, type, label: '', ...(STATIC.includes(type) ? {} : { required: false }), ...START[type] };
  const next = placed(d, [field], at);
  return {
    definition: {
      ...next,
      ...(hasOptions(type) ? { options: [...d.options, ...[1, 2].map(() => newOption(code))] } : {}),
      ...(FILES[type] ? { files: [...d.files, ...FILES[type].map((mimeType) => ({ fieldCode: code, mimeType }))] } : {}),
    },
    spot: { kind: 'field', code },
  };
}

export const newOption = (field: string, label = ''): FormOption => ({ fieldCode: field, value: newCode(), label });

// ── changing ──

export const withField = (d: Definition, code: string, values: Partial<FormField>): Definition => ({ ...d, fields: d.fields.map((f) => (f.code === code ? { ...f, ...values } : f)) });
export const withSection = (d: Definition, code: string, values: Partial<FormSection>): Definition => ({ ...d, sections: d.sections.map((s) => (s.code === code ? { ...s, ...values } : s)) });

/** The options of a question, all of them. One that is gone is no longer chosen from the start either. */
export function withOptions(d: Definition, code: string, options: FormOption[]): Definition {
  const first = d.fields.find((f) => f.code === code)!.defaultValue;
  const left = first?.split(',').filter((v) => options.some((o) => o.value === v)).join();
  const next = left === first ? d : withField(d, code, { defaultValue: left });
  return { ...next, options: d.fields.flatMap((f) => (f.code === code ? options : optionsOf(d, f.code))) };
}

export const withFiles = (d: Definition, code: string, types: string[]): Definition => ({
  ...d, files: [...d.files.filter((x) => x.fieldCode !== code), ...types.map((mimeType) => ({ fieldCode: code, mimeType }))],
});

// ── moving ──

export function positionOf(d: Definition, code: string): Position {
  const section = d.fields.find((f) => f.code === code)!.sectionCode;
  return { section, index: fieldsIn(d, section).findIndex((f) => f.code === code) };
}

/** One further up or down; past the end of its section it goes into the next one. null = there is no further. */
export function further(d: Definition, code: string, by: 1 | -1): Position | null {
  const { section, index } = positionOf(d, code);
  if (index + by >= 0 && index + by < fieldsIn(d, section).length) return { section, index: index + by };
  const next = d.sections[d.sections.findIndex((s) => s.code === section) + by];
  return next ? { section: next.code, index: by === 1 ? 0 : fieldsIn(d, next.code).length } : null;
}

/** `index` does not count the question itself. */
export function moveField(d: Definition, code: string, to: Position): Definition {
  return placed({ ...d, fields: d.fields.filter((f) => f.code !== code) }, d.fields.filter((f) => f.code === code), to);
}

export function moveSection(d: Definition, code: string, index: number): Definition {
  const next = { ...d, sections: putIn(d.sections.filter((s) => s.code !== code), index, d.sections.find((s) => s.code === code)!) };
  return { ...next, fields: inOrder(next) };
}

// ── taking away ──

/** Without these questions, and the rules about them. What asks for their answers is left to `loose`. */
function withoutFields(d: Definition, codes: string[]): Definition {
  const rules = d.rules.filter((r) => !codes.includes(r.targetFieldCode ?? ''));
  return {
    ...d,
    fields: d.fields.filter((f) => !codes.includes(f.code)),
    options: d.options.filter((o) => !codes.includes(o.fieldCode)),
    files: d.files.filter((x) => !codes.includes(x.fieldCode)),
    rules,
    conditions: d.conditions.filter((c) => rules.some((r) => r.code === c.ruleCode)),
  };
}

export function remove(d: Definition, { kind, code }: Spot): Definition {
  if (kind === 'field') return withoutFields(d, [code]);
  const next = withoutFields(d, fieldsIn(d, code).map((f) => f.code));
  const rules = next.rules.filter((r) => r.targetSectionCode !== code);
  return { ...next, sections: next.sections.filter((s) => s.code !== code), rules, conditions: next.conditions.filter((c) => rules.some((r) => r.code === c.ruleCode)) };
}

// ── rules ──

/** What decides about something has been answered before one gets there: its question comes before, for a section in an earlier one. */
function isBefore(d: Definition): (trigger: FormField, target: Spot) => boolean {
  const sections = new Map(d.sections.map((s, i) => [s.code, i]));
  const fields = new Map(inOrder(d).map((f, i) => [f.code, i]));
  return (trigger, { kind, code }) => (kind === 'field' ? fields.get(trigger.code)! < (fields.get(code) ?? -1) : sections.get(trigger.sectionCode)! < (sections.get(code) ?? -1));
}

/** The questions a condition about this can ask for, in the order of the form. */
export function triggersFor(d: Definition, spot: Spot): FormField[] {
  const before = isBefore(d);
  return inOrder(d).filter((f) => operatorsOf(f.type).length > 0 && before(f, spot));
}

/** Conditions that no longer work: what they ask for is gone, is no option any more, or comes too late. */
export function loose(d: Definition): FormCondition[] {
  const before = isBefore(d);
  return d.conditions.filter((c) => {
    const rule = d.rules.find((r) => r.code === c.ruleCode);
    const trigger = d.fields.find((f) => f.code === c.triggerFieldCode);
    if (!rule || !trigger || !before(trigger, targetOf(rule))) return true;
    return hasOptions(trigger.type) && !!c.value && !optionsOf(d, trigger.code).some((o) => o.value === c.value);
  });
}

/** Without these conditions; a rule goes with its last one. */
export function without(d: Definition, lost: FormCondition[]): Definition {
  const conditions = d.conditions.filter((c) => !lost.includes(c));
  const left = (r: FormRule) => conditions.filter((c) => c.ruleCode === r.code).length;
  return { ...d, conditions, rules: d.rules.filter((r) => left(r) > 0).map((r) => (left(r) === 1 && r.conjunction ? { ...r, conjunction: undefined } : r)) };
}

const nextRule = (rules: FormRule[]) => {
  let n = rules.length + 1;
  while (rules.some((r) => r.code === `r${n}`)) n += 1;
  return `r${n}`;
};

const FIRST: Partial<Record<FieldType, string>> = { yes_no: 'yes', pass_fail: 'pass' };
/** Does it compare the answer with something? */
export const comparesWith = (operator: Operator) => !['checked', 'unchecked', 'filled', 'empty'].includes(operator);

/** A condition about a question, as it starts: what one can choose from is chosen. */
export function conditionOn(d: Definition, rule: string, trigger: FormField, operator: Operator = operatorsOf(trigger.type)[0]): FormCondition {
  const first = trigger.type === 'rating' ? trigger.minValue || '1' : FIRST[trigger.type] ?? optionsOf(d, trigger.code)[0]?.value;
  const value = comparesWith(operator) ? first : undefined;
  return { ruleCode: rule, triggerFieldCode: trigger.code, operator, ...(value === undefined ? {} : { value }) };
}

/** The question right before it is the one it most likely depends on. */
const nearest = (d: Definition, spot: Spot) => triggersFor(d, spot).at(-1)!;

export function addRule(d: Definition, spot: Spot, action: FormRule['action']): Definition {
  const code = nextRule(d.rules);
  const rule: FormRule = { code, action, ...(spot.kind === 'field' ? { targetFieldCode: spot.code } : { targetSectionCode: spot.code }) };
  return { ...d, rules: [...d.rules, rule], conditions: [...d.conditions, conditionOn(d, code, nearest(d, spot))] };
}

export function addCondition(d: Definition, rule: FormRule): Definition {
  return {
    ...d,
    rules: d.rules.map((r) => (r === rule ? { ...r, conjunction: r.conjunction ?? 'and' } : r)),
    conditions: [...d.conditions, conditionOn(d, rule.code, nearest(d, targetOf(rule)))],
  };
}

export const withRule = (d: Definition, rule: FormRule, values: Partial<FormRule>): Definition => ({ ...d, rules: d.rules.map((r) => (r === rule ? { ...r, ...values } : r)) });
export const withCondition = (d: Definition, condition: FormCondition, next: FormCondition): Definition => ({ ...d, conditions: d.conditions.map((c) => (c === condition ? next : c)) });

// ── copying ──

/** The same question once more, right after it, or a section with all its questions. What belongs to it is copied too, and what the copies ask of each other. */
export function duplicate(d: Definition, { kind, code }: Spot, nameOf: (name: string) => string): Made {
  const sections = new Map(kind === 'section' ? [[code, newCode()]] : []);
  const fields = new Map((kind === 'section' ? fieldsIn(d, code).map((f) => f.code) : [code]).map((c) => [c, newCode()]));
  const options = new Map(d.options.filter((o) => fields.has(o.fieldCode)).map((o) => [o, newCode()]));
  const rules: FormRule[] = [];
  const conditions: FormCondition[] = [];
  for (const r of d.rules) {
    const [field, section] = [fields.get(r.targetFieldCode ?? ''), sections.get(r.targetSectionCode ?? '')];
    if (!field && !section) continue;
    const copy = { ...r, code: nextRule([...d.rules, ...rules]), ...(field ? { targetFieldCode: field } : { targetSectionCode: section }) };
    rules.push(copy);
    for (const c of conditionsOf(d, r)) {
      const option = [...options].find(([o]) => o.fieldCode === c.triggerFieldCode && o.value === c.value)?.[1];
      conditions.push({ ...c, ruleCode: copy.code, triggerFieldCode: fields.get(c.triggerFieldCode) ?? c.triggerFieldCode, ...(option ? { value: option } : {}) });
    }
  }
  const chosen = (f: FormField) => f.defaultValue && f.defaultValue.split(',').map((v) => [...options].find(([o]) => o.fieldCode === f.code && o.value === v)?.[1] ?? v).join();
  const copies = d.fields.filter((f) => fields.has(f.code)).map((f): FormField => ({
    ...f, code: fields.get(f.code)!, label: kind === 'field' ? nameOf(f.label) : f.label, ...(f.defaultValue ? { defaultValue: chosen(f) } : {}),
  }));
  const at = d.sections.findIndex((s) => s.code === code);
  const next = {
    ...d,
    sections: kind === 'section' ? putIn(d.sections, at + 1, { ...d.sections[at], code: sections.get(code)!, name: nameOf(d.sections[at].name) }) : d.sections,
    options: [...d.options, ...[...options].map(([o, value]) => ({ ...o, fieldCode: fields.get(o.fieldCode)!, value }))],
    files: [...d.files, ...d.files.filter((x) => fields.has(x.fieldCode)).map((x) => ({ ...x, fieldCode: fields.get(x.fieldCode)! }))],
    rules: [...d.rules, ...rules],
    conditions: [...d.conditions, ...conditions],
  };
  const { section, index } = kind === 'section' ? { section: sections.get(code)!, index: 0 } : positionOf(d, code);
  return { definition: placed(next, copies, { section, index: index + (kind === 'field' ? 1 : 0) }), spot: { kind, code: kind === 'section' ? section : fields.get(code)! } };
}

// ── a form that arrives broken ──
// On this screen nothing can lose what it belongs to. A form that was put together elsewhere may have.

const twins = <T extends { code: string }>(all: T[]) => all.filter((x, i) => !x.code?.trim() || all.findIndex((y) => y.code === x.code) !== i);
const sameOptions = (d: Definition) => d.options.filter((o, i) => d.options.findIndex((x) => x.fieldCode === o.fieldCode && x.value === o.value) !== i);

export interface Faults {
  /** Questions of no section. */
  lost: FormField[];
  /** What has the code of another one: only one of the two can be meant by it. */
  twins: string[];
  /** Rules about something that is gone. */
  rules: FormRule[];
}

/** Is it about one thing, and is that there? */
const aims = (d: Definition, r: FormRule) => !r.targetFieldCode !== !r.targetSectionCode && isThere(d, targetOf(r));
const asks = (d: Definition, c: FormCondition) => isThere(d, { kind: 'field', code: c.triggerFieldCode });

/** null = it is whole. */
export function faultsOf(d: Definition): Faults | null {
  const found = {
    lost: d.fields.filter((f) => !isThere(d, { kind: 'section', code: f.sectionCode })),
    twins: [...twins(d.sections).map((s) => s.name), ...twins(d.fields).map((f) => f.label), ...sameOptions(d).map((o) => o.label), ...twins(d.rules).map(() => '')],
    rules: d.rules.filter((r) => !aims(d, r) || conditionsOf(d, r).length === 0 || !conditionsOf(d, r).every((c) => asks(d, c))),
  };
  return found.lost.length || found.twins.length || found.rules.length ? found : null;
}

/** The form with what is wrong put right: lost questions in a section of that name, everything told apart, and no rule about what is gone. */
export function repaired(d: Definition, name: string): Definition {
  const once = <T extends { code: string }>(all: T[], codeOf: (done: T[]) => string, copy: (from: string, to: string) => void) => {
    const second = twins(all);
    return all.reduce<T[]>((done, x) => {
      const code = second.includes(x) ? codeOf(done) : x.code;
      if (code !== x.code) copy(x.code, code);
      return [...done, { ...x, code }];
    }, []);
  };
  const same = sameOptions(d);
  let options = d.options.map((o) => (same.includes(o) ? { ...o, value: newCode() } : o));
  let { files, conditions } = d;
  const sections = once(d.sections, newCode, () => {});
  const fields = once(d.fields, newCode, (from, to) => {
    options = [...options, ...options.filter((o) => o.fieldCode === from).map((o) => ({ ...o, fieldCode: to }))];
    files = [...files, ...files.filter((x) => x.fieldCode === from).map((x) => ({ ...x, fieldCode: to }))];
  });
  const rules = once(d.rules, (done) => nextRule([...d.rules, ...done]), (from, to) => {
    conditions = [...conditions, ...conditions.filter((c) => c.ruleCode === from).map((c) => ({ ...c, ruleCode: to }))];
  });

  const home = { code: newCode(), name };
  const there = (code: string) => sections.some((s) => s.code === code);
  const whole: Definition = {
    sections: fields.every((f) => there(f.sectionCode)) ? sections : [...sections, home],
    fields: fields.map((f) => (there(f.sectionCode) ? f : { ...f, sectionCode: home.code })),
    options,
    files,
    rules,
    conditions,
  };
  const aimed = { ...whole, rules: rules.filter((r) => aims(whole, r)) };
  const next = without(aimed, conditions.filter((c) => !asks(whole, c) || !aimed.rules.some((r) => r.code === c.ruleCode)));
  return { ...next, fields: inOrder(next) };
}
