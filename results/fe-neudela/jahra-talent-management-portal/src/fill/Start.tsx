import type { ReactNode } from 'react';
import { CalendarClock, Camera, ClipboardList, Info, Lock, MapPin, PenLine, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NeuronButton } from 'neudela';
import type { ResourceConfig } from '../resource/types';
import { useAccess } from '../service/access';
import { TEXT, capital } from '../text';
import { evaluate } from './engine';
import { Decision, Fact, Head, statusName } from './Head';
import type { FillDocument } from './types';
import { WORDS } from './text';
import { dueSaid, isPast, momentSaid } from './when';
import './fill.css';

const T = WORDS.start;

/** Why nobody, or not this user, can go on with it; null when they can. */
function useReason({ record: { who, opensAt, closesAt, status }, may, why, round, progress }: FillDocument, config: ResourceConfig): string | null {
  const { me } = useAccess();
  if (may.includes('start') || may.includes('fill')) return null;
  if (why === 'not-yet') return T.notYet(momentSaid(opensAt!));
  if (why === 'closed') return T.closed(momentSaid(closesAt!));
  if (why === 'status') return T.ended(statusName(config, status));
  if (!who) return T.nobody;
  if (who.id === me) return TEXT.errors.forbidden;
  // how far it is may be known, the answers not yet
  return round ? `${T.theirs(who.name)} ${WORDS.work.count(progress.done, progress.total)}.` : T.theirs(who.name);
}

/** What has to be at hand: something to take photos with, and whoever signs. */
function needsOf({ form, answers }: FillDocument): { icon: LucideIcon; text: string } | null {
  const { shown } = evaluate(form, answers);
  const has = (type: string) => form.fields.some((f) => f.type === type && shown.has(f.code));
  const [photo, sign] = [has('photo_upload'), has('digital_signature')];
  if (photo) return { icon: Camera, text: sign ? T.photoAndSign : T.photo };
  return sign ? { icon: PenLine, text: T.sign } : null;
}

interface Props {
  doc: FillDocument;
  config: ResourceConfig;
  /** What the button does; absent = there is nothing to do here, for the reason that is told. */
  action?: { label: string; busy?: boolean; onClick: () => void };
  /** How far it is, once it has been started. */
  progress?: ReactNode;
  /** Something that went wrong just now. */
  problem?: string | null;
  onBack: () => void;
  children?: ReactNode;
}

/** Before one starts: what it is, where, until when, and what to bring along. */
export default function Start({ doc, config, action, progress, problem, onBack, children }: Readonly<Props>) {
  const { record, form, decision, round } = doc;
  const reason = useReason(doc, config);
  const { shown, sections } = evaluate(form, doc.answers);
  const needs = needsOf(doc);
  const count = form.sections.filter((x) => sections.has(x.code) && form.fields.some((f) => f.sectionCode === x.code && shown.has(f.code))).length;
  const late = isPast(record.dueAt);
  // it has been sent back, or is being corrected now
  const sentBack = decision?.what === 'revise' && round && round.number - decision.round <= 1;
  return (
    <div className="lab-page fl-page fi-page">
      <Head config={config} record={record} onBack={onBack} />
      {problem && <p className="fi-alert" role="alert"><TriangleAlert size={20} aria-hidden="true" />{problem}</p>}
      {reason && <p className="fi-reason"><Info size={20} aria-hidden="true" />{reason}</p>}
      {sentBack && <Decision decision={decision} definition={form} />}
      <ul className="fi-facts">
        {record.place.length > 0 && <Fact icon={MapPin}>{record.place.join(' · ')}</Fact>}
        {record.dueAt && (
          <Fact icon={CalendarClock} tone={late ? 'danger' : undefined}>
            {late ? <><strong>{capital(dueSaid(record.dueAt))}</strong><small>{T.was(momentSaid(record.dueAt))}</small></> : T.due(momentSaid(record.dueAt))}
          </Fact>
        )}
        {record.closesAt && !isPast(record.closesAt) && <Fact icon={Lock}>{T.closes(momentSaid(record.closesAt))}</Fact>}
        <Fact icon={ClipboardList}>{T.questions(doc.progress.total, count)}{action && <small>{WORDS.form.mandatory}</small>}</Fact>
        {needs && <Fact icon={needs.icon}>{needs.text}</Fact>}
      </ul>
      {form.instruction && (
        <section className="fi-prepare">
          <h2>{T.prepare}</h2>
          <p>{form.instruction}</p>
        </section>
      )}
      {action && !form.drafts && <p className="fi-reason"><Info size={20} aria-hidden="true" />{T.inOneGo}</p>}
      {progress}
      {children}
      {action && (
        <div className="fl-bar fi-bar">
          <NeuronButton type="button" variant="primary" size="xl" loading={action.busy} onClick={action.onClick}>{action.label}</NeuronButton>
        </div>
      )}
    </div>
  );
}
