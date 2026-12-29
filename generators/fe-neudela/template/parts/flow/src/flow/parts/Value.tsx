import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Pencil, TriangleAlert } from 'lucide-react';
import { NeuronButton } from 'neudela';
import DateInput from '../../components/form/DateInput';
import DateTimeInput from '../../components/form/DateTimeInput';
import { momentOf } from '../../components/form/moments';
import { valueOf } from '../rules.mjs';
import { calledAt, lineOf, sourcesFor } from '../sources';
import type { Here, Source } from '../sources';
import { isEach, isFixed, isFrom, isObject, isText, shown, spanWords } from '../say';
import type { Field, From, Inputs, Money, Quantity, Value } from '../types';
import { WORDS } from '../text';
import { SCREEN } from '../words';
import { TIME_ZONE } from '../../portal/components';
import { Labelled, Pop, useFilling, wrongAt } from './filling';
import { NumberInput, Select, SpanInput, TextInput } from './inputs';
import Mix from './Mix';
import { Records } from './Records';
import { SourceList } from './SourceList';

// One input of a step. It is filled from data that is there, or written by hand; which of the two it is can be seen
// at once: data has a plate with where it comes from.

const S = SCREEN.step;
const TIMES = ['date', 'datetime'];
const NUMBERS = ['number', 'integer'];

/** What it is in the example: what the service would be given. */
export function exampleOf(value: Value | Inputs | undefined, data: Record<string, any> | undefined, field: Field): string {
  if (!data || value === undefined) return '';
  try {
    const v = valueOf(value, { data: { ...data, now: new Date().toISOString() }, zone: TIME_ZONE });
    if (v === null || v === undefined) return '';
    if (field.type === 'list' && Array.isArray(v)) return v.slice(0, 4).map((row) => Object.entries(field.of ?? {}).map(([k, f]) => (row?.[k] === undefined ? '' : shown(row[k], f))).filter(Boolean).reverse().join(' ')).join(', ') + (v.length > 4 ? ' …' : '');
    return shown(v, field);
  } catch {
    return '';
  }
}

/** Something written by hand, by its kind. `onUse` = it is meant; a list of choices needs no button for that. */
function Own({ field, value, onUse }: Readonly<{ field: Field; value: Value | undefined; onUse: (value: Value) => void }>) {
  const { ctx } = useFilling();
  const [now, setNow] = useState<any>(() => (isFixed(value) ? value.value : isObject(value) ? undefined : value));
  const use = (v: Value | undefined) => { if (v !== undefined && v !== '') onUse(v); };
  const label = `${field.title}: ${S.own}`;
  const button = (v: Value | undefined) => <NeuronButton size="sm" variant="secondary" disabled={v === undefined || v === ''} onClick={() => use(v)}>{S.use}</NeuronButton>;
  if (field.options) {
    return <div>{field.options.map((o) => <button key={String(o.value)} type="button" className={`fw-pop__one${now === o.value ? ' is-on' : ''}`} onClick={() => onUse(o.value)}><i /><span>{o.title}</span></button>)}</div>;
  }
  switch (field.type) {
    case 'boolean': return <div className="fw-pickone">{[true, false].map((v) => <button key={String(v)} type="button" aria-pressed={now === v} onClick={() => onUse(v)}>{v ? WORDS.yes : WORDS.no}</button>)}</div>;
    case 'money': {
      const unit = (now as Money | undefined)?.unit ?? ctx.currency;
      const amount = (now as Money | undefined)?.value;
      const v = amount === undefined ? undefined : { value: { value: amount, unit } };
      return <div className="fw-line2"><NumberInput label={label} before={unit === 'IDR' ? 'Rp' : unit} value={amount} onChange={(n) => setNow(n === undefined ? undefined : { value: n, unit })} onEnter={() => use(v)} />{button(v)}</div>;
    }
    case 'quantity': {
      const q = (now ?? {}) as Partial<Quantity>;
      const v = q.amount === undefined || !q.units ? undefined : { value: { amount: q.amount, units: q.units } };
      return <div className="fw-line2"><div className="fw-two"><NumberInput label={label} value={q.amount} onChange={(amount) => setNow({ ...q, amount })} /><TextInput label={WORDS.data.unit} placeholder={WORDS.data.unit} value={q.units} onChange={(units) => setNow({ ...q, units })} /></div>{button(v)}</div>;
    }
    case 'number': case 'integer': return <div className="fw-line2"><NumberInput label={label} whole={field.type === 'integer'} min={field.min} value={typeof now === 'number' ? now : undefined} onChange={setNow} onEnter={() => use(now)} />{button(now)}</div>;
    case 'date': return <><DateInput label="" ariaLabel={label} value={typeof now === 'string' ? now : ''} onChange={setNow} />{button(now)}</>;
    case 'datetime': {
      const local = typeof now === 'string' && now.includes('Z') ? momentOf(new Date(now)) : String(now ?? '');
      const whole = /T\d\d:\d\d/.test(local);
      return <><DateTimeInput label="" ariaLabel={label} value={local} onChange={setNow} />{button(whole ? new Date(local).toISOString() : undefined)}</>;
    }
    case 'reference': case 'record': return <Records catalog={ctx.catalog} to={field.to} picked={(now as { id?: string } | undefined)?.id} onPick={({ id, name }) => onUse({ value: { id, name } })} />;
    default: return <div className="fw-line2"><TextInput label={label} value={typeof now === 'string' ? now : ''} onChange={setNow} onEnter={() => use(now)} />{button(now)}</div>;
  }
}
const canWrite = (field: Field) => (field.type === 'reference' || field.type === 'record' ? [field.to].flat().some(Boolean) : field.type !== 'file' && field.type !== 'period' && field.type !== 'list');

/** The button that says what an input is filled with, and opens what else it can be. */
export function SourceButton({ here, field, value, need, title, onChange, data, empty = true }: Readonly<{ here: Here; field: Field; value: Value | undefined; need?: boolean; title: string; onChange: (value: Value | undefined) => void; /** `data-field`, to find it. */ data?: string; /** It stands out while nothing is chosen. */ empty?: boolean }>) {
  const { fixed } = useFilling();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const from = isFrom(value) ? value : undefined;
  const called = from && calledAt(here, from.from, from.take);
  const has = value !== undefined && value !== '';
  const close = () => { setOpen(false); button.current?.focus({ preventScroll: true }); };
  const pick = (s: Source) => {
    onChange({ from: s.path, ...(s.take ? { take: s.take } : {}), ...(from?.or !== undefined && s.skipped ? { or: from.or } : {}) });
    close();
  };
  return (
    <>
      <button ref={button} type="button" className={`fw-src${has ? (from ? '' : ' fw-src--plain') : need === false || !empty ? ' is-optional' : ' is-empty'}`} data-open-field={data} aria-haspopup="dialog" aria-expanded={open} aria-label={`${title}: ${called ? `${called.plate} ${called.name}` : has ? shown(isFixed(value) ? value.value : value, field) : S.from}`} disabled={fixed} onClick={() => setOpen(!open)}>
        {has ? <>
          {called?.plate && <span className="fw-plate">{called.plate}</span>}
          <span className="fw-src__what">{called ? called.name : from ? WORDS.wrong.code['field-unknown']({}) : shown(isFixed(value) ? value.value : value, field)}</span>
          {(from?.plus ?? from?.minus) && <span className="fw-src__more">{from!.plus ? '+' : '−'} {spanWords(from!.plus ?? from!.minus)}</span>}
        </> : <>{(need !== false && empty) && <TriangleAlert size={16} aria-hidden="true" />}<span>{S.from}</span></>}
        {has && !from ? <Pencil size={15} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
      </button>
      {open && (
        <Pop title={S.fromTitle(title)} opener={button} onClose={() => setOpen(false)}>
          <SourceList
            groups={sourcesFor(here, field)}
            picked={(s) => from?.from === s.path && from.take === s.take}
            onPick={pick}
            after={(
              <>
                {canWrite(field) && <section aria-label={S.own}><h3>{S.own}</h3><div className="fw-pop__own"><Own field={field} value={from ? undefined : value} onUse={(v) => { onChange(v); close(); }} /></div></section>}
                {has && need === false && <button type="button" className="fw-add" onClick={() => { onChange(undefined); close(); }}>{S.clear}</button>}
              </>
            )}
          />
        </Pop>
      )}
    </>
  );
}

/** What is used when the data is not there, and how much later or earlier a time is. */
function Further({ here, field, from, title, onChange }: Readonly<{ here: Here; field: Field; from: From; title: string; onChange: (next: From) => void }>) {
  const { fixed, ctx } = useFilling();
  const step = /^steps\.([a-z0-9-]+)/.exec(from.from)?.[1];
  const source = step ? sourcesFor(here, field).flatMap((g) => g.all).find((s) => s.path === from.from && s.take === from.take) : undefined;
  const skipped = source?.skipped ?? (from.or !== undefined ? step ?? '' : undefined);
  const plain = ['text', 'choice', 'number', 'integer', 'boolean', 'date', 'datetime'].includes(field.type);
  const shift = from.plus ? 'plus' : from.minus ? 'minus' : '';
  return (
    <>
      {TIMES.includes(field.type) && (
        <div className="fw-line2" style={{ marginTop: 8 }}>
          <Select label={`${title}: ${S.exact}`} disabled={fixed} value={shift || 'exact'} options={[{ value: 'exact', title: S.exact }, { value: 'plus', title: S.after }, { value: 'minus', title: S.before }]} onChange={(how) => { const { plus, minus, ...rest } = from; const span = plus ?? minus ?? '1d'; onChange(how === 'exact' ? rest : { ...rest, [how]: span }); }} />
          {shift && <SpanInput label={S.waits} disabled={fixed} value={from[shift]} onChange={(span) => onChange({ ...from, [shift]: span })} />}
        </div>
      )}
      {skipped !== undefined && plain && (
        <div className="fw-or">
          <span>{S.or}</span>
          {field.options ? <Select label={S.or} disabled={fixed} empty value={from.or === undefined ? undefined : String(from.or)} options={field.options.map((o) => ({ value: String(o.value), title: o.title }))} onChange={(v) => onChange({ ...from, or: field.options!.find((o) => String(o.value) === v)!.value })} />
            : NUMBERS.includes(field.type) ? <NumberInput label={S.or} disabled={fixed} empty value={typeof from.or === 'number' ? from.or : undefined} onChange={(or) => onChange({ ...from, or })} />
              : <TextInput label={S.or} disabled={fixed} empty value={from.or === undefined ? '' : String(from.or)} onChange={(or) => onChange({ ...from, or: or || undefined } as From)} />}
          {skipped && <small>{S.orWhy(ctx.graph.steps.get(skipped)?.title ?? '')}</small>}
        </div>
      )}
    </>
  );
}

/** One input of an action, by its kind. `at` = where it is written: `input.amount`. */
export function ValueField({ here, field, value, at, onChange, title = field.title }: Readonly<{ here: Here; field: Field; value: Value | undefined; at: string; onChange: (value: Value | undefined, as?: string) => void; title?: string }>) {
  const { fixed, sample, problems } = useFilling();
  const need = !!field.required;
  const wrong = wrongAt(problems, at);
  if (field.type === 'list') return <RowsField here={here} field={field} value={value} at={at} onChange={onChange} title={title} />;
  const eg = exampleOf(value, sample?.data, field);
  // the record itself says nothing new about itself
  const line = eg && sample && eg !== sample.name && !isText(value) ? S.example(sample.name, eg) : undefined;
  if (field.type === 'text' && !field.options && !isFrom(value)) {
    const text = isText(value) ? value.text : isObject(value) ? '' : String(value ?? '');
    return (
      <Labelled label={title} need={need} field={at}>
        {(id) => <Mix label={title} labelledBy={id} here={here} value={text} disabled={fixed} empty={need || !!wrong} onChange={(next) => onChange(next === '' ? undefined : next.includes('{') ? { text: next } : next, at)} />}
      </Labelled>
    );
  }
  return (
    <Labelled label={title} need={need} field={at} eg={line}>
      {() => <>
        <SourceButton here={here} field={field} value={value} need={need} title={title} data={at} onChange={(v) => onChange(v)} />
        {isFrom(value) && <Further here={here} field={field} from={value} title={title} onChange={(next) => onChange(next, `${at}.or`)} />}
      </>}
    </Labelled>
  );
}

/** A list: one line for each entry of a list that is there. */
function RowsField({ here, field, value, at, onChange, title }: Readonly<{ here: Here; field: Field; value: Value | undefined; at: string; onChange: (value: Value | undefined, as?: string) => void; title: string }>) {
  const { sample } = useFilling();
  const each = isEach(value) ? value : undefined;
  const inside: Here = { ...here, rows: each?.each };
  const as = (each && isObject(each.as) ? each.as : {}) as Inputs;
  const listField: Field = { type: 'list', title };
  const eg = exampleOf(value, sample?.data, field);
  const fixedRows = Array.isArray((value as { value?: unknown } | undefined)?.value) ? shown((value as { value: unknown }).value) : undefined;
  const choose = (v: Value | undefined) => {
    if (!isFrom(v)) { onChange(v); return; }
    const path = v.from;
    // what still fits is filled in again
    onChange({ each: path, as: lineOf({ ...here, rows: path }, field) });
  };
  return (
    <Labelled label={title} need={!!field.required} field={at} eg={eg && sample ? S.example(sample.name, eg) : undefined}>
      {() => (
        <div className="fw-each">
          <div className="fw-each__head">
            {S.each}
            <SourceButton here={{ ...here }} field={listField} value={each ? { from: each.each } : fixedRows ? value : undefined} need={!!field.required} title={title} data={`${at}.each`} onChange={choose} />
          </div>
          {each && (
            <div className="fw-each__body">
              {Object.entries(field.of ?? {}).filter(([, f]) => !f.hidden).map(([name, f]) => (
                <ValueField key={name} here={inside} field={f} value={as[name]} at={`${at}.as.${name}`} onChange={(v, how) => { const { [name]: _old, ...rest } = as; onChange({ ...each, as: v === undefined ? rest : Object.fromEntries([...Object.keys(field.of ?? {}).filter((k) => k === name || k in rest).map((k) => [k, k === name ? v : rest[k]]), ...Object.entries(rest).filter(([k]) => !(k in (field.of ?? {})))]) }, how); }} />
              ))}
            </div>
          )}
        </div>
      )}
    </Labelled>
  );
}

/** Opens what was asked for from elsewhere: the list of what an empty input can be filled with. */
export function useOpenAt(at: string | undefined, root: React.RefObject<HTMLElement | null>, token: unknown) {
  useEffect(() => {
    if (!at || !root.current) return;
    const all = [...root.current.querySelectorAll<HTMLElement>('[data-field]')];
    // the field itself, or the nearest thing around it
    const box = all.find((x) => x.dataset.field === at) ?? all.filter((x) => at.startsWith(`${x.dataset.field}.`)).sort((a, b) => b.dataset.field!.length - a.dataset.field!.length)[0];
    if (!box) return;
    box.scrollIntoView({ block: 'center' });
    const target = box.querySelector<HTMLElement>('.fw-src, .fw-mix, input, select, button, textarea');
    target?.focus({ preventScroll: true });
    if (target?.matches('.fw-src.is-empty')) target.click();
    // as often as it is asked for
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
}
