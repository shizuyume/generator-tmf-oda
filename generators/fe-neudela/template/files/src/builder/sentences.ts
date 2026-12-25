// What a form says in words: its conditions, the answers they ask for, and what is still wrong with it.

import { fromDay, fromMoment } from '../components/form/moments';
import { formatDateRangeLabel, formatDateTime, formatNumber } from '../components/list-table/format';
import { checkDefinition, isEmpty } from '../fill/engine';
import type { Definition, FormCondition, FormField, FormProblem, FormRule } from '../fill/engine';
import { capital } from '../text';
import { comparesWith, conditionsOf, isThere, optionsOf, targetOf } from './definition';
import type { Spot } from './definition';
import { WORDS } from './text';

const fieldAt = (d: Definition, code: string) => d.fields.find((f) => f.code === code);

/** The words of a question or a section; undefined = it has none yet. */
const wordsOf = (d: Definition, { kind, code }: Spot) => (kind === 'field' ? fieldAt(d, code)?.label : d.sections.find((s) => s.code === code)?.name)?.trim() || undefined;
/** What it is called, on its own and within a sentence. */
export const titleOf = (d: Definition, spot: Spot) => wordsOf(d, spot) ?? (spot.kind === 'field' ? WORDS.noQuestion : WORDS.noSection);
export const nameOf = (d: Definition, spot: Spot) => (wordsOf(d, spot) ? WORDS.quoted(wordsOf(d, spot)!) : titleOf(d, spot));

/** What the answer is chosen from; [] = it is typed. */
export function choicesOf(d: Definition, field: FormField): { value: string; label: string }[] {
  if (field.type === 'yes_no') return ['yes', 'no'].map((value) => ({ value, label: WORDS.answers[value] }));
  if (field.type === 'pass_fail') return ['pass', 'fail'].map((value) => ({ value, label: WORDS.answers[value] }));
  if (field.type === 'rating') {
    const [from, to] = [Number(field.minValue || 1), Number(field.maxValue || 5)];
    // a scale that is being typed may be anything
    return to >= from && to - from <= 100 ? Array.from({ length: to - from + 1 }, (_, i) => ({ value: String(from + i), label: String(from + i) })) : [];
  }
  return optionsOf(d, field.code).map(({ value, label }, i) => ({ value, label: label.trim() || WORDS.settings.option(i + 1) }));
}

/** An answer, or a limit of one, as somebody reads it. */
export function answerText(d: Definition, field: FormField, value?: string): string {
  if (isEmpty(value)) return WORDS.noAnswer;
  const text = value!;
  const choice = choicesOf(d, field).find((o) => o.value === text);
  if (choice) return choice.label;
  if (field.type === 'number' || field.type === 'decimal') return [Number.isNaN(Number(text)) ? text : formatNumber(Number(text)), field.unit].filter(Boolean).join(' ');
  if (field.type === 'date' && fromDay(text)) return formatDateRangeLabel(fromDay(text), fromDay(text));
  if (field.type === 'date_time' && fromMoment(text)) return formatDateTime(fromMoment(text)!.toISOString());
  return text;
}

const COUNTED = ['number', 'decimal', 'rating'];
export function operatorText(field: FormField, operator: FormCondition['operator']): string {
  if (COUNTED.includes(field.type) && operator === 'equals') return WORDS.equalNumber;
  if (COUNTED.includes(field.type) && operator === 'not_equals') return WORDS.unequalNumber;
  return WORDS.operators[operator];
}

/** `“Sisa tisu” kurang dari 2 gulung` */
function conditionText(d: Definition, { triggerFieldCode, operator, value, valueTo }: FormCondition): string {
  const trigger = fieldAt(d, triggerFieldCode);
  if (!trigger) return `${WORDS.broken.goneField} ${WORDS.operators[operator]} ${value ?? ''}`.trim();
  const said = [nameOf(d, { kind: 'field', code: trigger.code }), operatorText(trigger, operator)];
  if (operator === 'in_range' || operator === 'out_of_range') said.push(`${answerText(d, { ...trigger, unit: undefined }, value)}${WORDS.to}${answerText(d, trigger, valueTo)}`);
  else if (comparesWith(operator)) said.push(answerText(d, trigger, value));
  return said.join(' ');
}

/** `Tampil jika “Apakah toilet sudah bersih?” adalah Tidak` */
export const ruleText = (d: Definition, rule: FormRule) => `${WORDS.when[rule.action]} ${conditionsOf(d, rule).map((c) => conditionText(d, c)).join(rule.conjunction === 'or' ? WORDS.or : WORDS.and)}`;

/** The same said about its question or section, for where that is not in sight. */
export function ruleAbout(d: Definition, rule: FormRule): string {
  const target = targetOf(rule);
  const name = isThere(d, target) ? nameOf(d, target) : capital(target.kind === 'field' ? WORDS.broken.goneField : WORDS.broken.goneSection);
  return `${name}: ${ruleText(d, rule)}`;
}

/** One condition of a rule, with what it decides about. */
export function conditionAbout(d: Definition, c: FormCondition): string {
  const rule = d.rules.find((r) => r.code === c.ruleCode)!;
  return `${nameOf(d, targetOf(rule))}: ${WORDS.when[rule.action]} ${conditionText(d, c)}`;
}

// ── what is wrong ──

/** Where in the settings something is put right. */
export type Part = 'name' | 'content' | 'options' | 'limits' | 'first' | 'pattern' | 'files' | 'rules';

export interface Found {
  text: string;
  /** Something has not been filled in yet; otherwise it contradicts something. */
  missing?: boolean;
  /** Absent: it is about the form as a whole. */
  spot?: Spot;
  part?: Part;
  /** An attribute of the record around the form. */
  attribute?: string;
}

const F = WORDS.fault;
const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** Would the question be right with these values? */
function isRight(d: Definition, field: FormField, values: Partial<FormField>): boolean {
  const alone = { sections: [{ code: field.sectionCode, name: 's' }], fields: [{ ...field, ...values }], options: optionsOf(d, field.code), files: [], rules: [], conditions: [] };
  return !checkDefinition(alone).some((p) => p.path === `field.${field.code}`);
}

function aboutField(d: Definition, f: FormField, code: string): Pick<Found, 'text' | 'part' | 'missing'> {
  switch (code) {
    case 'VP-04': return isEmpty(f.label) ? { text: F.noText, part: 'name', missing: true } : { text: F.noContent, part: 'content', missing: true };
    case 'VP-05': {
      const labels = optionsOf(d, f.code).map((o) => o.label);
      const twin = labels.find((l, i) => !isEmpty(l) && labels.findIndex((x) => plain(x) === plain(l)) !== i);
      if (twin) return { text: F.sameOption(twin.trim()), part: 'options' };
      return { text: labels.filter((l) => !isEmpty(l)).length < 2 ? F.fewOptions : F.emptyOption, part: 'options', missing: true };
    }
    case 'VP-06': {
      if (!isRight(d, f, { defaultValue: undefined, format: undefined })) {
        const order = isRight(d, f, { defaultValue: undefined, format: undefined, minValue: undefined }) && isRight(d, f, { defaultValue: undefined, format: undefined, maxValue: undefined });
        return { text: order ? F.limits : F.limit, part: 'limits' };
      }
      return isRight(d, f, { defaultValue: undefined }) ? { text: F.first, part: 'first' } : { text: F.pattern, part: 'pattern' };
    }
    case 'VP-07':
      if (!d.files.some((x) => x.fieldCode === f.code)) return { text: F.noFiles, part: 'files' };
      return { text: (f.minFiles ?? 0) > (f.maxFiles ?? Infinity) ? F.fileCount : F.needsFile, part: 'limits' };
    default: return { text: isThere(d, { kind: 'section', code: f.sectionCode }) ? F.twin : F.lost, part: 'name' };
  }
}

/** What the check of a definition found, in words and with its place. `labelOf` = what an attribute of the record is called. */
export function inWords(d: Definition, { path, code }: FormProblem, labelOf: (attribute: string) => string): Found {
  const [, kind, own = ''] = /^(section|field|rule)\.(.*)$/s.exec(path) ?? [];
  if (kind === 'rule') {
    const rule = d.rules.find((r) => r.code === own);
    return { text: code === 'VP-09' ? F.late : F.condition, part: 'rules', ...(rule ? { spot: targetOf(rule) } : {}) };
  }
  if (kind === 'section') {
    const name = d.sections.find((s) => s.code === own)?.name;
    return { spot: { kind, code: own }, part: 'name', text: code === 'VP-00' ? F.twin : isEmpty(name) ? F.nameless : F.noQuestions };
  }
  if (kind === 'field') {
    const field = fieldAt(d, own);
    return { spot: { kind, code: own }, ...(field ? aboutField(d, field, code) : { text: F.lost }) };
  }
  return path ? { attribute: path, text: F.attribute(labelOf(path)) } : { text: d.fields.length ? F.nothingToAnswer : F.nothing };
}
