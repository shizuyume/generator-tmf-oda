import type { ReactNode } from 'react';
import { hasOptions, takesAnswer, takesFiles } from '../fill/engine';
import type { Definition, FormField } from '../fill/engine';
import { fileKind } from './Limits';
import { optionsOf, rulesAbout } from './definition';
import type { Spot } from './definition';
import { answerText, ruleText } from './sentences';
import { WORDS } from './text';

const F = WORDS.facts;
const T = WORDS.settings;

const has = (limit?: string | number) => limit !== undefined && limit !== '';
function between(min: string | number | undefined, max: string | number | undefined, say: (limit: string | number) => string = String) {
  if (has(min) && has(max)) return F.between(say(min!), say(max!));
  if (has(min)) return F.atLeast(say(min!));
  return has(max) ? F.atMost(say(max!)) : undefined;
}

function limitsOf(d: Definition, f: FormField) {
  if (f.type === 'digital_signature') return undefined;
  if (takesFiles(f.type)) return between(f.minFiles, f.maxFiles);
  // of a text or several choices they are numbers of characters and of choices
  const counted = ['short_text', 'long_text', 'multi_select'].includes(f.type);
  return between(f.minValue, f.maxValue, (limit) => (counted ? String(limit) : answerText(d, { ...f, unit: undefined }, String(limit))));
}

const firstOf = (d: Definition, f: FormField) => f.defaultValue && (f.type === 'checkbox' ? T.firstTicked : f.defaultValue.split(',').map((v) => answerText(d, f, v)).join(', '));
const list = (all: string[]) => all.length > 0 && <ul>{all.map((x, i) => <li key={i}>{x}</li>)}</ul>;

const ofField = (d: Definition, f: FormField): [string, ReactNode][] => [
  [T.mandatory, takesAnswer(f.type) && (f.required ? F.yes : F.no)],
  [takesAnswer(f.type) ? T.help : T.content, f.content],
  [F.options, hasOptions(f.type) && list(optionsOf(d, f.code).map((o) => o.label))],
  [T.limits, limitsOf(d, f)],
  [T.unit, f.unit],
  [T.files, d.files.filter((x) => x.fieldCode === f.code).map((x) => fileKind(x.mimeType)).join(', ')],
  [T.first, firstOf(d, f)],
];

/** What is set for a question or a section, to be read: for a form that cannot be changed. */
export default function Facts({ d, spot }: Readonly<{ d: Definition; spot: Spot }>) {
  const field = spot.kind === 'field' ? d.fields.find((f) => f.code === spot.code) : undefined;
  const facts: [string, ReactNode][] = [...(field ? ofField(d, field) : []), [F.rules, list(rulesAbout(d, spot).map((r) => ruleText(d, r))) || T.nothing]];
  return <dl className="bd-facts">{facts.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}
