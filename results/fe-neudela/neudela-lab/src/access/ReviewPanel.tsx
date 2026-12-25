import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Check, Flag, ListFilter, TriangleAlert } from 'lucide-react';
import { NeuronAlert, NeuronBadge, NeuronButton, NeuronProgress, NeuronTextArea } from 'neudela';
import { RecordLink } from '../components/OpenLink';
import type { ToastSeverity } from '../components/Toast';
import { at } from '../resource/expr';
import { valueNames } from '../resource/names';
import { LinksContext } from '../resource/place';
import { refusalOf } from '../resource/refusal';
import { referringTo } from '../resource/related';
import type { ResourceConfig, ReviewConfig } from '../resource/types';
import { useSteps } from '../resource/useSteps';
import { useUnsaved } from '../resource/useUnsaved';
import { useAccess } from '../service/access';
import type { ListParams } from '../service/api';
import { isOneOf } from '../service/jsonpath';
import { TEXT } from '../text';
import { WORDS } from './text';
import './access.css';

type Rec = Record<string, any>;
const T = WORDS.review;
/** So many items are shown at first, and with every "more". */
const PAGE = 20;

/** An access review is worked through here: what everybody may do, one grant after the other, decided where it stands. */
export default function ReviewPanel({ config, by, period, onMessage, onChange }: Readonly<{
  /** The page of the items, and their reference to the review. */
  config: ResourceConfig;
  by: string;
  /** The review itself. */
  period: Rec;
  onMessage: (message: string, severity?: ToastSeverity) => void;
  onChange: () => void;
}>) {
  const review = config.review!;
  const { service } = config;
  const { id } = period;
  const { access, me, may } = useAccess();
  const open = String(at(period, review.open.field)) === review.open.value;
  const [only, setOnly] = useState(open);
  const [items, setItems] = useState<Rec[]>();
  /** `mine` = how many of those that are left wait for whoever looks at it. */
  const [count, setCount] = useState({ all: 0, left: 0, mine: 0 });
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const undecided = isOneOf(review.decision, [review.undecided]);

  const asked = isOneOf(`${review.reviewer}.id`, [me ?? '']);
  const ask = useCallback((params: ListParams, tests: string[], signal?: AbortSignal) => (
    service.list(referringTo(by, id, { ...params, ...(tests.length ? { filter: `$[?(${tests.join(' && ')})]` } : {}) }), signal)
  ), [service, by, id]);
  const recount = useCallback(async (signal?: AbortSignal) => {
    const howMany = (...tests: string[]) => ask({ limit: 1, fields: 'id' }, tests, signal).then((r) => r.total);
    const [all, left, mine] = await Promise.all([howMany(), howMany(undecided), me ? howMany(undecided, asked) : 0]);
    setCount({ all, left, mine });
    return mine;
  }, [ask, asked, me, undecided]);

  const load = useCallback(async (from: Rec[], signal?: AbortSignal) => {
    setProblem('');
    try {
      const mine = await recount(signal);
      // among many, one's own are not looked for: they are what is shown first
      const tests = only ? [undecided, ...(mine > 0 ? [asked] : [])] : [];
      // what has been decided meanwhile is no longer among those that are left
      const offset = only ? from.filter((x) => x[review.decision] === review.undecided).length : from.length;
      const page = await ask({ limit: PAGE, offset }, tests, signal);
      setItems([...from, ...page.data.filter((x) => !from.some((y) => y.id === x.id))]);
    } catch (err) {
      if (!signal?.aborted) setProblem(refusalOf(err).message);
    }
  }, [ask, recount, asked, undecided, only, review]);
  useEffect(() => {
    const request = new AbortController();
    void load([], request.signal);
    return () => request.abort();
  }, [load]);

  const steps = useSteps({ config, onMessage, onChanged: () => load([]), onCopy: () => {} });
  const follow = config.actions?.find((a) => a.name === review.steps.follow);
  // whoever has decided may be gone since: then the service lets others say what became of it
  const [left, setLeft] = useState<string[]>([]);
  const others = follow && service.actions && may(service, follow.name)
    ? (items ?? []).filter((x) => ![review.undecided, review.fine].includes(x[review.decision]) && x[review.reviewer]?.id !== me).map((x) => String(x.id)).join(' ') : '';
  useEffect(() => {
    if (!others) return undefined;
    const request = new AbortController();
    const mayFollow = async (item: string) => ((await service.actions!(item, request.signal)).includes(review.steps.follow!) ? [item] : []);
    Promise.all(others.split(' ').map(mayFollow)).then((found) => setLeft(found.flat()), () => {});
    return () => request.abort();
  }, [others, service, review]);

  const decide = async (item: Rec, decision: string, note: string): Promise<boolean> => {
    setBusy(item.id);
    try {
      const after = await service.act!(item.id, review.steps.decide, { [review.decision]: decision, ...(note ? { [review.note]: note } : {}) }, item);
      setItems((all) => all?.map((x) => (x.id === item.id ? after : x)));
      if (item[review.decision] === review.undecided) setCount((c) => ({ ...c, left: c.left - 1, mine: c.mine - 1 }));
      // the others may be done as well by now
      if (count.mine <= 1) void recount().catch(() => {});
      onChange();
      const at = items!.indexOf(item);
      const next = [...items!.slice(at + 1), ...items!.slice(0, at)].find((x) => x[review.decision] === review.undecided);
      // the next one is in reach of the keyboard, and on screen
      requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`#${idOf(next ?? item)} button`)?.focus());
      return true;
    } catch (err) {
      const { message, stale } = refusalOf(err);
      onMessage(message, 'error');
      if (stale) await load([]);
      return false;
    } finally {
      setBusy('');
    }
  };

  if (problem) return <NeuronAlert variant="danger" title={T.notLoaded} description={problem} actions={[{ label: TEXT.problems.retry, onClick: () => void load([]) }]} />;
  if (!items) return <div className="dt-skel dt-skel--card" aria-busy="true" />;

  const done = count.all - count.left;
  const more = (only ? count.mine || count.left : count.all) - (only ? items.filter((x) => x[review.decision] === review.undecided).length : items.length);
  return (
    <section className="dt-card ac-review" aria-label={T.title}>
      <header className="ac-review__head">
        <div className="ac-review__progress" role="status">
          <strong>{T.progress(done, count.all)}</strong>
          <NeuronProgress value={count.all ? (done / count.all) * 100 : 100} size="sm" variant={count.left ? 'brand' : 'success'} ariaLabel={T.progress(done, count.all)} />
          {open && count.all > 0 && <span className="lab-muted">{count.left === 0 ? T.allDone : count.mine > 0 || done === 0 ? T.closesLater : T.partDone}</span>}
        </div>
        <NeuronButton variant="secondary" size="sm" leadingIcon={<ListFilter size={16} />} aria-pressed={only} onClick={() => setOnly(!only)}>{only ? T.showAll : T.showOpen}</NeuronButton>
      </header>
      {items.length === 0 && <p className="lab-muted">{only && count.all > 0 ? T.nothingLeft : T.nothing}</p>}
      <ul ref={list} className="ac-items">
        {items.map((item) => (
          <Item
            key={item.id}
            item={item}
            review={review}
            followedUp={review.followUp && item[review.followUp] ? valueNames(config, review.followUp, [item[review.followUp]])[0] : undefined}
            mayDecide={open && may(service, review.steps.decide) && item[review.reviewer]?.id === me}
            own={!!review.person && item[review.person] === access?.user?.name}
            busy={busy === item.id}
            onDecide={(decision, note) => decide(item, decision, note)}
            onFollow={follow && (item[review.reviewer]?.id === me || left.includes(String(item.id))) ? () => steps.start(follow, item) : undefined}
          />
        ))}
      </ul>
      {more > 0 && <NeuronButton variant="secondary" onClick={() => void load(items)}>{T.more(Math.min(PAGE, more), more)}</NeuronButton>}
      {steps.dialog}
    </section>
  );
}

/** Where something is done about it, for who may. */
function GrantLink({ to, grant }: Readonly<{ to: string; grant?: { id?: string } }>) {
  const links = useContext(LinksContext);
  return links?.mayOpen(to) && grant?.id ? <p><RecordLink to={{ page: to }} record={grant}>{T.open}</RecordLink></p> : null;
}

const idOf = (item: Rec) => `ac-item-${String(item.id).replace(/[^\w-]/g, '_')}`;

function Item({ item, review, followedUp, mayDecide, own, busy, onDecide, onFollow }: Readonly<{
  item: Rec;
  review: ReviewConfig;
  followedUp?: string;
  mayDecide: boolean;
  /** It is about whoever looks at it: that is why somebody else decides. */
  own: boolean;
  busy: boolean;
  /** true = it is written down. */
  onDecide: (decision: string, note: string) => Promise<boolean>;
  onFollow?: () => void;
}>) {
  const says = (key?: string) => (key ? String(item[key] ?? '') : '');
  const [person, role, rights, place, work] = [review.person, review.role, review.rights, review.place, review.work].map(says);
  const now = says(review.decision);
  const decided = now !== review.undecided;
  const [changing, setChanging] = useState(false);
  /** A decision that needs a reason, while it is written. */
  const [chosen, setChosen] = useState('');
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  useUnsaved(note.trim() !== '', 'tab');

  const choose = (decision: string) => {
    if (decision !== review.fine) {
      setChosen(decision);
      setNote('');
      setMissing(false);
      return;
    }
    void onDecide(decision, '').then((ok) => { if (ok) setChanging(false); });
  };
  const save = async () => {
    if (!note.trim()) {
      setMissing(true);
      return;
    }
    if (await onDecide(chosen, note.trim())) {
      setChosen('');
      setNote('');
      setChanging(false);
    }
  };
  const nameOf = (decision: string) => review.decisions.find((d) => d.value === decision)?.label ?? decision;
  const flags = review.indicators ? (item[review.indicators.list] as Rec[] | undefined) ?? [] : [];

  return (
    <li id={idOf(item)} className="ac-item" aria-labelledby={`${idOf(item)}-who`}>
      <div className="ac-item__what">
        <h3 id={`${idOf(item)}-who`}>{person || role}</h3>
        <p>{[person && role, place].filter(Boolean).join(' · ')}</p>
        {flags.length > 0 && (
          <ul className="ac-flags" aria-label={T.lookTwice}>
            {flags.map((f) => <li key={f[review.indicators!.code]}><TriangleAlert size={14} aria-hidden="true" />{review.indicators!.labels[f[review.indicators!.code]] ?? f[review.indicators!.code]}</li>)}
          </ul>
        )}
        {(rights || work) && (
          <details>
            <summary>{T.details}</summary>
            <dl>
              {rights && <div><dt>{T.rights}</dt><dd>{rights}</dd></div>}
              {work && <div><dt>{T.work}</dt><dd>{work}</dd></div>}
            </dl>
          </details>
        )}
      </div>
      <div className="ac-item__decision">
        {decided && !changing && (
          <>
            <NeuronBadge variant={now === review.fine ? 'success' : 'warning'} pill leadingIcon={now === review.fine ? <Check size={14} /> : <Flag size={14} />}>{nameOf(now)}</NeuronBadge>
            {says(review.note) && <p>{says(review.note)}</p>}
            {followedUp && <p className="lab-muted">{T.followUp(followedUp)}</p>}
            {now !== review.fine && review.grant && <GrantLink to={review.grant.page} grant={item[review.grant.field]} />}
            <div className="ac-item__buttons">
              {onFollow && now !== review.fine && <NeuronButton size="sm" variant="secondary" onClick={onFollow}>{T.follow}</NeuronButton>}
              {mayDecide && <NeuronButton size="sm" variant="text" onClick={() => setChanging(true)}>{T.change}</NeuronButton>}
            </div>
          </>
        )}
        {mayDecide && (!decided || changing) && !chosen && (
          <div className="ac-item__buttons" role="group" aria-label={T.decide(person || role)}>
            {review.decisions.map((d) => (
              <NeuronButton key={d.value} size="sm" variant="secondary" disabled={busy} leadingIcon={d.value === review.fine ? <Check size={16} /> : <Flag size={16} />} onClick={() => choose(d.value)}>{d.label}</NeuronButton>
            ))}
            {changing && <NeuronButton size="sm" variant="text" onClick={() => setChanging(false)}>{T.cancel}</NeuronButton>}
          </div>
        )}
        {chosen && (
          <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <NeuronTextArea
              label={T.reason(nameOf(chosen))}
              aria-label={T.reason(nameOf(chosen))}
              aria-required="true"
              aria-invalid={missing}
              autoFocus
              rows={2}
              value={note}
              onChange={(e: { target: { value: string } }) => setNote(e.target.value)}
              state={missing && !note.trim() ? 'error' : 'default'}
              helperText={missing && !note.trim() ? T.reasonNeeded : undefined}
            />
            <div className="ac-item__buttons">
              <NeuronButton size="sm" type="submit" variant="primary" loading={busy}>{T.save}</NeuronButton>
              <NeuronButton size="sm" variant="text" onClick={() => setChosen('')}>{T.cancel}</NeuronButton>
            </div>
          </form>
        )}
        {!decided && !mayDecide && <p className="lab-muted">{T.decidedBy(String(item[review.reviewer]?.name ?? ''), own)}</p>}
      </div>
    </li>
  );
}
