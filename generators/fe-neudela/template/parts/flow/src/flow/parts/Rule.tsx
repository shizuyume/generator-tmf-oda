import { useRef, useState } from 'react';
import { ChevronDown, Database, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { calledAt, fieldAt, sourcesFor } from '../sources';
import type { Here, Source } from '../sources';
import { isFixed, isFrom, isObject, operatorOf } from '../say';
import type { All, Any, Compare, Field, Lines, Money, Operator, Quantity, Scalar, Side, Take, Value, When } from '../types';
import { WORDS } from '../text';
import { SCREEN } from '../words';
import { Tool } from './bits';
import { Pop, useFilling } from './filling';
import { NumberInput, Select, TextInput } from './inputs';
import { SourceButton } from './Value';
import { SourceList } from './SourceList';

// A rule: what is looked at, how it is compared, and with what. It reads as the sentence it becomes in the picture.

const S = SCREEN.step;
/** How things of a kind can be compared, the usual way first. `empty`, `yes` and `no` are the other side of one. */
type How = Operator | 'empty' | 'yes' | 'no' | 'some' | 'every' | 'none';
const NUMERIC: How[] = ['atLeast', 'atMost', 'moreThan', 'lessThan', 'between', 'is', 'filled', 'empty'];
const TIME: How[] = ['before', 'after', 'on', 'filled', 'empty'];
const WAYS: Record<string, How[]> = {
  money: NUMERIC, quantity: NUMERIC, number: NUMERIC, integer: NUMERIC,
  choice: ['is', 'isNot', 'in', 'notIn', 'filled', 'empty'], reference: ['is', 'isNot', 'filled', 'empty'], record: ['filled', 'empty'],
  text: ['is', 'isNot', 'contains', 'filled', 'empty'], date: TIME, datetime: TIME, time: TIME,
  boolean: ['yes', 'no', 'filled', 'empty'], list: ['some', 'every', 'none', 'filled', 'empty'],
};
const waysOf = (type: string) => WAYS[type] ?? ['is', 'isNot', 'filled', 'empty'];

/** Records that were picked for a rule: it only keeps their id, and this is what they are called. */
const NAMES = new Map<string, string>();

const isGroup = (w: When): w is All | Any => 'all' in w || 'any' in w;
const partsIn = (w: All | Any): When[] => ('all' in w ? w.all : w.any);
const grouped = (how: 'all' | 'any', parts: When[]): When => (how === 'all' ? { all: parts } : { any: parts });
/** Not said yet what it is about. */
const EMPTY: Compare = { field: '' };

export default function Rule({ here, value, at, onChange, deep = false }: Readonly<{ here: Here; value: When | undefined; at: string; onChange: (value: When | undefined, as?: string) => void; deep?: boolean }>) {
  const { fixed } = useFilling();
  const how = value && 'any' in value ? 'any' : 'all';
  const parts = !value ? [] : isGroup(value) ? partsIn(value) : [value];
  const shown = parts.length ? parts : [EMPTY];
  const put = (i: number, next: When | undefined, as?: string) => {
    const all = next === undefined ? shown.filter((_, k) => k !== i) : shown.map((p, k) => (k === i ? next : p));
    onChange(all.length ? grouped(how, all) : undefined, as);
  };
  return (
    <div data-field={deep ? undefined : at}>
      {shown.length > 1 && (
        <div className="fw-join"><Select label={S.if} disabled={fixed} value={how} options={[{ value: 'all', title: `${S.if} ${S.all}` }, { value: 'any', title: `${S.if} ${S.any}` }]} onChange={(next) => onChange(grouped(next, shown))} /></div>
      )}
      {shown.map((part, i) => (
        <div key={i} className="fw-rule">
          <div className="fw-rule__top">
            <span>{shown.length > 1 ? (i === 0 ? S.if : how === 'all' ? WORDS.and : WORDS.or) : S.if}</span>
            {!fixed && (shown.length > 1 || deep) && <Tool icon={Trash2} size={15} label={S.unset} onClick={() => put(i, undefined)} />}
          </div>
          {isGroup(part) ? <Rule deep here={here} at={at} value={part} onChange={(next, as) => put(i, next, as)} /> : <One here={here} at={`${at}.${i}`} value={part} onChange={(next, as) => put(i, next, as)} />}
        </div>
      ))}
      {!fixed && value && <button type="button" className="fw-add" style={{ marginTop: 6 }} onClick={() => onChange(grouped(how, [...shown, EMPTY]))}><Plus size={16} aria-hidden="true" />{S.addRule}</button>}
    </div>
  );
}

/** One comparison, or one about the lines of a list. */
function One({ here, value, at, onChange }: Readonly<{ here: Here; value: Compare | Lines; at: string; onChange: (value: When, as?: string) => void }>) {
  const { fixed } = useFilling();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const lines = 'where' in value ? value : undefined;
  const [quantor, path] = !lines ? [undefined, (value as Compare).field] : 'some' in lines ? ['some' as const, lines.some] : 'every' in lines ? ['every' as const, lines.every] : ['none' as const, lines.none];
  const compare = lines ? undefined : value as Compare;
  const found = path ? fieldAt(here, path) : undefined;
  const called = path ? calledAt(here, path, compare?.take) : undefined;
  const field: Field | undefined = found && (compare?.take === 'count' ? { type: 'integer', title: found.field.title } : found.field);
  const ways = field ? waysOf(field.type) : [];
  const operator = compare && path ? operatorOf(compare) : undefined;
  const now: How | undefined = quantor ?? (operator === 'filled' ? (compare!.filled ? 'filled' : 'empty') : field?.type === 'boolean' && operator === 'is' ? (compare!.is === false ? 'no' : 'yes') : operator);

  const compose = (p: string, take: Take | undefined, how: How, side?: Side | Scalar[] | [Side, Side]): When => {
    const base = { field: p, ...(take ? { take } : {}) };
    if (how === 'some') return { some: p, where: { all: [] } };
    if (how === 'every') return { every: p, where: { all: [] } };
    if (how === 'none') return { none: p, where: { all: [] } };
    if (how === 'filled' || how === 'empty') return { ...base, filled: how === 'filled' };
    if (how === 'yes' || how === 'no') return { ...base, is: how === 'yes' };
    return { ...base, [how]: side ?? (how === 'in' || how === 'notIn' ? [] : how === 'between' ? ['', ''] : '') } as Compare;
  };
  const pick = (s: Source) => {
    const type = s.take === 'count' ? 'integer' : s.field.type;
    onChange(compose(s.path, s.take, waysOf(type)[0]));
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const change = (how: How) => {
    if (lines && (how === 'some' || how === 'every' || how === 'none')) { onChange({ [how]: path, where: lines.where } as Lines); return; }
    // the value stays while it is of the same kind
    const side = operator && operator !== 'filled' ? compare![operator] : undefined;
    const [was, will] = [Array.isArray(side), how === 'in' || how === 'notIn' || how === 'between'];
    const kept = side === undefined || typeof side === 'boolean' ? undefined : was === will && (how === 'between') === (operator === 'between') ? side : how === 'in' || how === 'notIn' ? (isObject(side) || side === '' ? [] : [side as Scalar]) : how === 'between' ? [side as Side, ''] as [Side, Side] : Array.isArray(side) ? side[0] : side;
    onChange(compose(path, compare?.take, how, kept as Side));
  };
  const T = WORDS.sign as Record<string, string>;

  return (
    <>
      <button ref={button} type="button" className={`fw-src${path ? '' : ' is-empty'}`} aria-haspopup="dialog" aria-expanded={open} disabled={fixed} aria-label={called ? `${called.plate} ${called.name}` : SCREEN.step.from} onClick={() => setOpen(!open)}>
        {called ? <>{called.plate && <span className="fw-plate">{called.plate}</span>}<span className="fw-src__what">{called.name}</span></>
          : path ? <span>{WORDS.wrong.code['field-unknown']({})}</span> : <><TriangleAlert size={16} aria-hidden="true" /><span>{SCREEN.step.from}</span></>}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && <Pop title={S.if} opener={button} onClose={() => setOpen(false)}><SourceList groups={sourcesFor(here, 'rule')} picked={(s) => s.path === path && s.take === compare?.take} onPick={pick} /></Pop>}
      {field && now && (
        <Select label={S.if} disabled={fixed} value={now} options={(ways.includes(now) ? ways : [now, ...ways]).map((w) => ({ value: w, title: S.linesWhere[w] ?? T[w] }))} onChange={change} />
      )}
      {lines && field && <div className="fw-rule" style={{ paddingLeft: 10, borderLeft: '2px solid var(--color-border)' }}><Rule deep here={{ ...here, rows: path }} at={at} value={lines.where} onChange={(where, as) => onChange({ ...lines, where: where ?? { all: [] } }, as)} /></div>}
      {compare && field && operator && operator !== 'filled' && now !== 'yes' && now !== 'no' && (
        operator === 'between'
          ? <div className="fw-two">{(compare.between ?? ['', '']).map((side, i) => <SideField key={i} here={here} field={field} value={side} at={`${at}.${i}`} onChange={(next, as) => onChange({ ...compare, between: (compare.between ?? ['', '']).map((x, k) => (k === i ? next : x)) as [Side, Side] }, as)} />)}</div>
          : operator === 'in' || operator === 'notIn'
            ? <Several field={field} value={compare[operator] ?? []} onChange={(all) => onChange({ ...compare, [operator]: all })} />
            : <SideField here={here} field={field} value={compare[operator] as Side} at={at} onChange={(next, as) => onChange({ ...compare, [operator]: next }, as)} />
      )}
    </>
  );
}

/** Any of several choices. */
function Several({ field, value, onChange }: Readonly<{ field: Field; value: Scalar[]; onChange: (value: Scalar[]) => void }>) {
  const { fixed } = useFilling();
  if (!field.options) return <TextInput label={field.title} disabled={fixed} value={value.join(', ')} onChange={(text) => onChange(text.split(/\s*,\s*/).filter(Boolean))} />;
  return <div className="fw-pickone">{field.options.map((o) => { const on = value.includes(o.value); return <button key={String(o.value)} type="button" aria-pressed={on} disabled={fixed} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}>{o.title}</button>; })}</div>;
}

/** What it is compared with: written by hand, or other data. */
function SideField({ here, field, value, at, onChange }: Readonly<{ here: Here; field: Field; value: Side | undefined; at: string; onChange: (value: Side, as?: string) => void }>) {
  const { ctx, fixed } = useFilling();
  const other = isFrom(value);
  const plain = isFixed(value) ? value.value : value;
  const data = !fixed && ['money', 'quantity', 'number', 'integer', 'text'].includes(field.type) && <Tool icon={Database} size={16} label={other ? S.own : S.from} aria-pressed={other} onClick={() => onChange(other ? '' : { from: '' })} />;
  const label = `${field.title}`;
  const of: Field = { ...field, required: true, ...(field.type === 'datetime' ? { type: 'date' as const } : {}) };
  const asSide = (v: Value | undefined): Side => {
    if (isFixed(v) && isObject(v.value) && 'id' in v.value) { NAMES.set(String(v.value.id), String(v.value.name)); return String(v.value.id); }
    return (v ?? '') as Side;
  };
  if (other || field.type === 'reference' || field.type === 'date' || field.type === 'datetime') {
    const now: Value | undefined = value === '' || (isFrom(value) && !value.from) ? undefined : field.type === 'reference' && typeof value === 'string' ? { value: { id: value, name: NAMES.get(value) ?? value } } : value as Value;
    return <div className="fw-line2"><div><SourceButton here={here} field={of} value={now} need title={field.title} data={at} onChange={(v) => onChange(asSide(v))} /></div>{data}</div>;
  }
  if (field.options) return <Select label={label} empty disabled={fixed} placeholder={S.record} value={value === '' || value === undefined ? undefined : String(value)} options={field.options.map((o) => ({ value: String(o.value), title: o.title }))} onChange={(v) => onChange(field.options!.find((o) => String(o.value) === v)!.value)} />;
  switch (field.type) {
    case 'money': {
      const unit = isObject(plain) ? (plain as Money).unit : ctx.currency;
      const amount = isObject(plain) ? (plain as Money).value : typeof plain === 'number' ? plain : undefined;
      return <div className="fw-line2"><NumberInput label={label} empty before={unit === 'IDR' ? 'Rp' : unit} disabled={fixed} value={amount} onChange={(n) => onChange(n === undefined ? '' : { value: { value: n, unit } }, at)} />{data}</div>;
    }
    case 'quantity': {
      const units = isObject(plain) ? (plain as Quantity).units : '';
      const amount = isObject(plain) ? (plain as Quantity).amount : typeof plain === 'number' ? plain : undefined;
      return <div className="fw-line2"><NumberInput label={label} empty disabled={fixed} value={amount} after={units && <span>{units}</span>} onChange={(n) => onChange(n === undefined ? '' : units ? { value: { amount: n, units } } : n, at)} />{data}</div>;
    }
    case 'number': case 'integer': return <div className="fw-line2"><NumberInput label={label} empty whole={field.type === 'integer'} disabled={fixed} value={typeof plain === 'number' ? plain : undefined} onChange={(n) => onChange(n ?? '', at)} />{data}</div>;
    default: return <div className="fw-line2"><TextInput label={label} empty disabled={fixed} value={typeof plain === 'string' ? plain : plain === undefined ? '' : String(plain)} onChange={(text) => onChange(text, at)} />{data}</div>;
  }
}
