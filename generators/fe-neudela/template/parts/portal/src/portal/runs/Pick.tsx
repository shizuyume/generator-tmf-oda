import { useEffect, useId, useState } from 'react';
import { SOURCES } from '../../app/lookups';
import { isAborted } from '../../service/api';
import type { LookupOption } from '../../service/lookupService';
import { RESOURCES } from '../components';
import { searchPortal } from '../lookups';
import type { PortalLookup } from '../lookups';
import { people } from './service';
import type { Person } from './types';

// Somebody or a record chosen by what it is called: two letters, and what has them. A record is searched where its
// component keeps it, with the rights of whoever is choosing.

interface Option { id: string; name: string; detail?: string | null }

function Picker({ value, onChange, find, invalid, placeholder, none, label }: Readonly<{
  value: Option | null;
  onChange: (o: Option | null) => void;
  find: (text: string, signal: AbortSignal) => Promise<Option[]>;
  invalid?: boolean;
  placeholder: string;
  none: string;
  label?: string;
}>) {
  const [text, setText] = useState(value?.name ?? '');
  const [found, setFound] = useState<Option[] | null>(null);
  const list = useId();
  useEffect(() => {
    if (text.trim().length < 2 || text === value?.name) { setFound(null); return undefined; }
    const request = new AbortController();
    const timer = setTimeout(() => { find(text.trim(), request.signal).then(setFound, (err: unknown) => { if (!isAborted(err)) setFound([]); }); }, 200);
    return () => { clearTimeout(timer); request.abort(); };
  }, [text, value?.name, find]);
  return (
    <div className="pr-pick">
      <input type="search" role="combobox" aria-label={label} aria-expanded={!!found} aria-controls={list} aria-autocomplete="list" aria-invalid={invalid || undefined} placeholder={placeholder} value={text}
        onChange={(e) => { setText(e.target.value); if (value) onChange(null); }} />
      {found && (
        <ul id={list} role="listbox" className="pr-pick__list">
          {found.length === 0 && <li className="pr-muted" role="presentation">{none}</li>}
          {found.map((o) => (
            <li key={o.id} role="option" aria-selected={value?.id === o.id}>
              <button type="button" onClick={() => { onChange(o); setText(o.name); setFound(null); }}>
                <strong>{o.name}</strong>{o.detail && <small>{o.detail}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const findPeople = (text: string, signal: AbortSignal) => people(text, signal).then((all) => all.map((p) => ({ id: p.id, name: p.name ?? p.id, detail: p.detail })));

export function PersonPicker({ value, onChange, invalid, placeholder, none, label }: Readonly<{ value: Person | null; onChange: (p: Person | null) => void; invalid?: boolean; placeholder: string; none: string; label?: string }>) {
  return <Picker value={value && { id: value.id, name: value.name ?? value.id }} onChange={(o) => onChange(o && { id: o.id, name: o.name })} find={findPeople} invalid={invalid} placeholder={placeholder} none={none} label={label} />;
}

/** Whether records of these kinds can be chosen here: the app has a page of them. */
export const pickable = (to: unknown) => [to].flat().some((r) => typeof r === 'string' && RESOURCES[r] && SOURCES[RESOURCES[r].page]);

/** A record of one or several kinds; its id says which kind when there are several (`party.organization/org-1`). */
export function RecordPicker({ to, value, onChange, invalid, placeholder, none, label }: Readonly<{ to: unknown; value: Option | null; onChange: (o: Option | null) => void; invalid?: boolean; placeholder: string; none: string; label?: string }>) {
  const sources = [to].flat().flatMap((r) => (typeof r === 'string' && RESOURCES[r] && SOURCES[RESOURCES[r].page] ? [SOURCES[RESOURCES[r].page]] : []));
  const [find] = useState(() => (text: string, signal: AbortSignal) => searchPortal({ sources, limit: 10, noun: sources[0]?.title ?? '', service: '', path: '', own: true, labelFields: ['name'] } as PortalLookup, text, signal)
    .then((all: LookupOption[]) => all.map((o) => ({ id: o.id, name: o.name, detail: o.detail }))));
  return <Picker value={value} onChange={onChange} find={find} invalid={invalid} placeholder={placeholder} none={none} label={label} />;
}
