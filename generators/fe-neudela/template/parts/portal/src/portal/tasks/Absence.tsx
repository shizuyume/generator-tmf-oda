import { useEffect, useRef, useState } from 'react';
import { NeuronButton } from 'neudela';
import Dialog from '../../components/Dialog';
import { LOCALE } from '../../components/list-table/format';
import { ApiError, getErrorMessage } from '../../service/api';
import { PersonPicker } from '../runs/Pick';
import { absences, newKey } from '../runs/service';
import type { Absence, Person } from '../runs/types';
import { W } from '../runs/words';

// Who decides for the user while they are away (flow-api.md, 5): somebody chosen by name, from one day until another,
// at most 60 days. What they decide says that it was for the user.

const T = W.away;
const DAY = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const dayText = (iso: string) => DAY.format(new Date(iso));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export default function AbsenceDialog({ me, onClose, onMessage }: Readonly<{ me?: string; onClose: () => void; onMessage: (text: string) => void }>) {
  const [mine, setMine] = useState<Absence[] | null>(null);
  const [substitute, setSubstitute] = useState<Person | null>(null);
  const [from, setFrom] = useState(today);
  const [until, setUntil] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ field: string; text: string } | null>(null);
  const key = useRef(newKey());
  const load = () => absences.mine().then(setMine, () => setMine([]));
  useEffect(() => { void load(); }, []);

  const save = async () => {
    if (!substitute) { setWrong({ field: 'substitute', text: T.wrong.required }); return; }
    if (!until) { setWrong({ field: 'until', text: T.wrong.required }); return; }
    setBusy(true);
    setWrong(null);
    try {
      await absences.add({ substitute: substitute.id, substituteName: substitute.name ?? undefined, from: new Date(`${from}T00:00`).toISOString(), until: new Date(`${until}T23:59:59`).toISOString(), ...(reason.trim() ? { reason: reason.trim() } : {}) }, key.current);
      key.current = newKey();
      onMessage(T.saved(substitute.name ?? ''));
      onClose();
    } catch (err) {
      const problem = err instanceof ApiError ? err.problems?.[0] : undefined;
      const said = problem?.code && (T.wrong as Record<string, string>)[problem.code];
      setWrong({ field: problem?.path ?? '', text: said || getErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  const drop = async (id: string) => {
    try {
      await absences.drop(id);
      onMessage(T.dropped);
      void load();
    } catch (err) {
      setWrong({ field: '', text: getErrorMessage(err) });
    }
  };
  const at = (field: string) => (wrong?.field === field ? <span className="pr-answer__error" role="alert">{wrong.text}</span> : null);
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} size="md" title={T.title} description={T.body}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton type="button" variant="secondary" disabled={busy} onClick={onClose}>{T.close}</NeuronButton>
          <NeuronButton type="button" variant="primary" loading={busy} onClick={() => void save()}>{T.save}</NeuronButton>
        </div>
      )}
    >
      <div className="pr-away">
        {(mine ?? []).map((a) => (
          <p key={a.id} className="pr-note">
            <span>{a.person.id === me ? T.current(a.substitute.name ?? a.substitute.id, dayText(a.from), dayText(a.until)) : T.forOther(a.person.name ?? a.person.id, dayText(a.until))}</span>
            {a.person.id === me && <button type="button" className="dt-link" onClick={() => void drop(a.id)}>{T.drop}</button>}
          </p>
        ))}
        <div className="pr-answer__field" role="group" aria-label={T.who}>
          <span>{T.who}<i aria-hidden="true"> *</i></span>
          <PersonPicker value={substitute} onChange={setSubstitute} invalid={wrong?.field === 'substitute'} placeholder={T.search} none={T.none} label={T.who} />
          {at('substitute')}
        </div>
        <div className="pr-away__days">
          <label className="pr-answer__field"><span>{T.from}</span><input type="date" value={from} min={today()} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="pr-answer__field"><span>{T.until}<i aria-hidden="true"> *</i></span><input type="date" value={until} min={from} aria-invalid={wrong?.field === 'until' || undefined} onChange={(e) => setUntil(e.target.value)} />{at('until')}</label>
        </div>
        <label className="pr-answer__field"><span>{T.reason}</span><input type="text" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></label>
        {wrong && !['substitute', 'until'].includes(wrong.field) && <p className="pr-answer__error" role="alert">{wrong.text}</p>}
      </div>
    </Dialog>
  );
}
