import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { ApiError, apiGetList, apiSend, getErrorMessage } from '../../service/api';
import { FLOW, RESOURCES } from '../components';
import { apiAt } from '../service';
import { splitId } from '../shape';
import { Question } from './Act';
import { RecordPicker, pickable } from './Pick';
import { newKey } from './service';
import type { RunLine } from './types';
import { W, problemText } from './words';

// Starting a process by hand (flow-api.md, 3 and 4): the flows somebody may start, what one asks as a form, and for a
// flow that a record begins, the record whose process did not begin by itself. A process that already runs for the
// same record is said, with the way to it. From the page of a record the record is filled in, and only the flows that
// ask for one of its kind are offered; one that an event begins only while the record has no process at all.

const S = W.start;
const A = W.act;
type Ask = { name: string; type: string; title?: string; required?: boolean; to?: string | string[] | null };
export interface Startable { id: string; title: string; state: string; start?: { kind: string; about?: string | null; ask?: Ask[] | null } | null }

/** The flows somebody may start by hand. */
export const startable = (signal?: AbortSignal): Promise<Startable[]> => apiGetList<Startable>(`${apiAt(FLOW!)}/flow`, { limit: 100 }, signal)
  .then(({ data }) => data.filter((f) => f.state === 'active' && (f.start?.kind === 'manual' || (f.start?.kind === 'event' && !!f.start.about))));
const leadsTo = (a: Ask, resource?: string) => !!resource && a.type === 'reference' && [a.to].flat().includes(resource);
/** Those of them that are about one kind of record; `fresh` = no process was ever about it. */
export const startableFor = (flows: Startable[], resource: string, fresh: boolean) => flows.filter((f) => (f.start?.kind === 'manual' ? (f.start.ask ?? []).some((a) => leadsTo(a, resource)) : fresh && f.start?.about === resource));

export default function Start({ about, offered, onStarted, onOpen }: Readonly<{
  /** Begun from a record: it is filled in. */
  about?: { resource: string; id: string; name: string };
  /** The flows to choose from; absent = all that somebody may start. */
  offered?: Startable[];
  onStarted: (run: RunLine) => void;
  onOpen: (id: string) => void;
}>) {
  const [open, setOpen] = useState(false);
  const [flows, setFlows] = useState<Startable[] | null>(null);
  const [flow, setFlow] = useState<string>('');
  const [values, setValues] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [other, setOther] = useState<{ id: string; number: number } | null>(null);
  const key = useRef(newKey());
  useEffect(() => {
    if (!open) return undefined;
    const request = new AbortController();
    (offered ? Promise.resolve(offered) : startable(request.signal)).then((usable) => {
      setFlows(usable);
      setFlow((was) => (usable.some((f) => f.id === was) ? was : usable[0]?.id ?? ''));
    }, () => setFlows([]));
    return () => request.abort();
  }, [open, offered]);
  const chosen = flows?.find((f) => f.id === flow);
  const asks = chosen?.start?.kind === 'manual' ? chosen.start.ask ?? [] : [];
  const record = chosen?.start?.kind === 'event' ? chosen.start.about ?? null : null;
  /** The question the record is the answer to: the first that asks for one of its kind. */
  const own = asks.find((a) => leadsTo(a, about?.resource))?.name;
  const filled = (name: string) => values[name] !== undefined && values[name] !== '' && values[name] !== null;
  const ready = !!chosen && (record ? !!about || filled('@about') : asks.every((a) => !a.required || filled(a.name) || a.name === own));

  const go = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    setOther(null);
    try {
      const start = Object.fromEntries(asks.flatMap((a) => {
        const given = a.name === own ? { id: about!.id, name: about!.name } : values[a.name];
        if (given === undefined || given === '') return [];
        if (given?.id) return [[a.name, { ...given, id: splitId(String(given.id)).id }]]; // of several kinds it says which one
        return [[a.name, a.type === 'number' || a.type === 'integer' ? Number(given) : given]];
      }));
      const body = record ? { flow: chosen.id, about: about ? `${about.resource}/${about.id}` : `${record}/${splitId(String(values['@about'].id)).id}` } : { flow: chosen.id, start };
      const run = await apiSend<RunLine>('POST', `${apiAt(FLOW!)}/run`, body, { key: key.current });
      key.current = newKey();
      setOpen(false);
      setValues({});
      onStarted(run);
    } catch (err) {
      const params = err instanceof ApiError ? err.problems?.[0]?.params as { run?: string; number?: number } | undefined : undefined;
      if (err instanceof ApiError && err.problem === 'running' && params?.run) setOther({ id: params.run, number: Number(params.number) });
      setError(problemText(err) ?? getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const field = (a: Ask) => {
    const label = `${a.title ?? a.name}${a.required ? ' *' : ''}`;
    if (a.type === 'reference' && pickable(a.to)) return <RecordPicker to={a.to} value={values[a.name] ?? null} onChange={(o) => setValues((v) => ({ ...v, [a.name]: o }))} placeholder={A.search} none={A.none} label={label} />;
    const type = a.type === 'number' || a.type === 'integer' ? 'number' : a.type === 'date' ? 'date' : a.type === 'datetime' ? 'datetime-local' : 'text';
    return <input type={type} aria-label={label} value={values[a.name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [a.name]: e.target.value }))} />;
  };
  return (
    <>
      <NeuronButton type="button" variant="secondary" leadingIcon={<Play size={16} />} onClick={() => { setOpen(true); setError(null); setOther(null); }}>{S.button}</NeuronButton>
      {open && (
        <Question title={S.title} body={flows && !flows.length ? S.none : S.body} act={S.go} busy={busy} error={error} ready={ready} onClose={() => setOpen(false)} onAct={() => void go()}>
          {other && <p><button type="button" className="dt-link" onClick={() => { setOpen(false); onOpen(other.id); }}>{A.open(other.number)}</button></p>}
          {flows && flows.length > 1 && (
            <label className="pr-answer__field">
              <span>{S.flow}</span>
              <select value={flow} onChange={(e) => { setFlow(e.target.value); setValues({}); }}>{flows.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}</select>
            </label>
          )}
          {flows && flows.length === 1 && <p className="pr-start__flow"><strong>{flows[0].title}</strong></p>}
          {record && !about && (
            <div className="pr-answer__field" role="group" aria-label={S.for(RESOURCES[record]?.noun ?? record)}>
              <span>{S.for(RESOURCES[record]?.noun ?? record)}<i aria-hidden="true"> *</i></span>
              <RecordPicker to={record} value={values['@about'] ?? null} onChange={(o) => setValues((v) => ({ ...v, '@about': o }))} placeholder={A.search} none={A.none} label={S.for(RESOURCES[record]?.noun ?? record)} />
              <small className="pr-muted">{S.missed}</small>
            </div>
          )}
          {about && <p className="pr-start__flow">{about.name}</p>}
          {asks.filter((a) => a.name !== own).map((a) => (
            <div key={a.name} className="pr-answer__field">
              <span>{a.title ?? a.name}{a.required && <i aria-hidden="true"> *</i>}</span>
              {field(a)}
            </div>
          ))}
        </Question>
      )}
    </>
  );
}
