import { useEffect, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { contains } from '../../service/jsonpath';
import { nameOf } from '../names';
import { recordsOf } from '../service';
import { listOf, resourceOf } from '../sources';
import type { Catalog } from '../types';
import { SCREEN } from '../words';

export interface Picked { id: string; name: string }

/** Records of another part of the app, to pick one: they are read with the rights of whoever picks. */
export function Records({ catalog, to, picked, onPick }: Readonly<{ catalog: Catalog | null; to: string | string[] | null | undefined; picked?: string; onPick: (record: Picked) => void }>) {
  const targets = listOf(to);
  const [target, setTarget] = useState(targets[0]);
  const [words, setWords] = useState('');
  const asked = useDebouncedValue(words.trim());
  const resource = resourceOf(catalog, target);
  const [state, setState] = useState<{ all: Picked[]; loading: boolean; failed: boolean }>({ all: [], loading: true, failed: false });
  useEffect(() => {
    if (!resource || !target) return undefined;
    const request = new AbortController();
    setState((s) => ({ ...s, loading: true, failed: false }));
    const first = [resource.nameField].flat()[0];
    recordsOf(target.split('.')[0], resource, { offset: 0, limit: 8, ...(asked && first ? { filter: `$[?(${contains(resource.fields[first]?.at ?? first, asked)})]` } : {}) }, request.signal)
      .then((all) => setState({ all: all.map((r) => ({ id: String(r.id), name: nameOf(r, resource) })), loading: false, failed: false }))
      .catch(() => { if (!request.signal.aborted) setState({ all: [], loading: false, failed: true }); });
    return () => request.abort();
  }, [target, resource, asked]);
  if (!resource) return null;
  return (
    <div className="fw-pop__own" style={{ gap: 2 }}>
      {targets.length > 1 && <div className="fw-pickone" style={{ marginBottom: 6 }}>{targets.map((t) => <button key={t} type="button" aria-pressed={t === target} onClick={() => setTarget(t)}>{resourceOf(catalog, t)?.title}</button>)}</div>}
      <label className="fw-find"><Search size={16} aria-hidden="true" /><input type="search" placeholder={SCREEN.step.recordSearch(resource.title)} aria-label={SCREEN.step.recordSearch(resource.title)} value={words} onChange={(e) => setWords(e.target.value)} /></label>
      {state.all.map((r) => <button key={r.id} type="button" className={`fw-pop__one${r.id === picked ? ' is-on' : ''}`} onClick={() => onPick(r)}>{r.id === picked ? <Check size={16} aria-hidden="true" /> : <i />}<span>{r.name}</span><small>{r.name === r.id ? '' : r.id}</small></button>)}
      {!state.loading && state.all.length === 0 && <p className="fw-muted" role="status">{state.failed ? SCREEN.step.recordFailed : SCREEN.step.recordNone}</p>}
      {state.loading && state.all.length === 0 && <p className="fw-muted" role="status">{SCREEN.loading}</p>}
    </div>
  );
}
