import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Lock, Search } from 'lucide-react';
import { resolve } from '../rules.mjs';
import { shown } from '../say';
import type { Source, SourceGroup } from '../sources';
import { WORDS } from '../text';
import { SCREEN } from '../words';
import { useFilling } from './filling';

/** What data there is, by where it comes from; next to each what it is in the example. */
export function SourceList({ groups, picked, onPick, before, after }: Readonly<{ groups: SourceGroup[]; picked?: (s: Source) => boolean; onPick: (s: Source) => void; before?: ReactNode; after?: ReactNode }>) {
  const { sample } = useFilling();
  const [words, setWords] = useState('');
  const many = groups.reduce((n, g) => n + g.all.length, 0) > 8;
  const wanted = words.trim().toLowerCase();
  const found = useMemo(() => groups.map((g) => ({ ...g, all: g.all.filter((s) => `${s.name} ${s.plate} ${g.title}`.toLowerCase().includes(wanted)) })).filter((g) => g.all.length), [groups, wanted]);
  const eg = (s: Source) => {
    if (!sample || !s.path.startsWith('start')) return '';
    const values = resolve(sample.data, s.path);
    if (s.take === 'count' || s.field.type === 'list') return WORDS.lines(values.length);
    if (s.take && s.take !== 'first' && s.take !== 'last') return '';
    const value = s.take === 'last' ? values.at(-1) : values[0];
    return value === undefined ? '' : shown(value, s.field);
  };
  return (
    <>
      {many && <label className="fw-find"><Search size={16} aria-hidden="true" /><input data-first type="search" placeholder={SCREEN.step.search} aria-label={SCREEN.step.search} value={words} onChange={(e) => setWords(e.target.value)} /></label>}
      {before}
      {found.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h3>{g.title}</h3>
          {g.all.map((s) => {
            const key = `${s.path} ${s.take ?? ''}`;
            const on = !!picked?.(s);
            return s.not
              ? <div key={key} className="fw-pop__one is-shut"><Lock size={15} aria-hidden="true" /><span>{s.not}</span></div>
              : <button key={key} type="button" className={`fw-pop__one${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => onPick(s)}>{on ? <Check size={16} aria-hidden="true" /> : <i />}<span>{s.name}</span><small>{s.skipped ? SCREEN.step.skipped : eg(s)}</small></button>;
          })}
        </section>
      ))}
      {found.length === 0 && wanted && <p className="fw-muted" style={{ margin: 8 }}>{SCREEN.step.recordNone}</p>}
      {after}
    </>
  );
}
