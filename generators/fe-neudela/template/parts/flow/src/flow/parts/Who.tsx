import { Plus, X } from 'lucide-react';
import { sourcesFor } from '../sources';
import type { Here } from '../sources';
import { fromWords, isFrom, whoWords } from '../say';
import type { Side, Who } from '../types';
import { SCREEN } from '../words';
import { Tool } from './bits';
import { useFilling } from './filling';

const S = SCREEN.step;

/** Who decides, or looks after something: whoever has a role, or somebody the data names. One of them is enough. */
export default function WhoField({ here, value, at, label, onChange }: Readonly<{ here: Here; value: Who | undefined; at: string; label: string; onChange: (value: Who | undefined) => void }>) {
  const { ctx, fixed } = useFilling();
  const all: Who[] = !value ? [] : 'any' in value ? value.any : [value];
  const roles = ctx.catalog?.roles ?? [];
  const people = sourcesFor(here, { type: 'reference', title: '', to: null }).flatMap((g) => g.all).filter((s) => /\.by$/.test(s.path));
  const keyOf = (w: Who | undefined) => (!w ? '' : 'role' in w ? `role:${w.role}` : 'person' in w && isFrom(w.person) ? `from:${w.person.from}` : 'other');
  const whoOf = (key: string): Who => (key.startsWith('role:') ? { role: key.slice(5) } : { person: { from: key.slice(5) } as Side });
  const put = (next: Who[]) => onChange(next.length === 0 ? undefined : next.length === 1 ? next[0] : { any: next });
  const rows: (Who | undefined)[] = all.length ? all : [undefined];
  return (
    <div data-field={at} style={{ display: 'grid', gap: 8 }}>
      {rows.map((w, i) => {
        const key = keyOf(w);
        const known = key === '' || (w && 'role' in w ? roles.some((r) => r.id === w.role) : people.some((s) => `from:${s.path}` === key));
        return (
          <div key={i} className="fw-line2">
            <span className={`fw-input${!w || key === 'role:' ? ' is-empty' : ''}`}>
              <select aria-label={label} disabled={fixed} value={key === 'role:' ? '' : key} onChange={(e) => put(rows.map((x, k) => (k === i ? whoOf(e.target.value) : x)).filter((x): x is Who => !!x))}>
                {(!w || key === 'role:') && <option value="" disabled hidden>{S.roles}</option>}
                {!known && w && key !== 'role:' && <option value={key}>{whoWords(here, w)}</option>}
                <optgroup label={S.role}>{roles.map((r) => <option key={r.id} value={`role:${r.id}`}>{r.title}</option>)}</optgroup>
                {people.length > 0 && <optgroup label={S.person}>{people.map((s) => <option key={s.path} value={`from:${s.path}`}>{`${s.plate}: ${fromWords(here, { from: s.path })}`}</option>)}</optgroup>}
              </select>
            </span>
            {rows.length > 1 && !fixed && <Tool icon={X} size={16} label={S.unset} onClick={() => put(all.filter((_, k) => k !== i))} />}
          </div>
        );
      })}
      {!fixed && all.length > 0 && all.length < 10 && <button type="button" className="fw-add" onClick={() => put([...all, { role: '' }])}><Plus size={16} aria-hidden="true" />{S.addWho}</button>}
    </div>
  );
}
