import type { ReactNode } from 'react';
import { ArrowLeft, Ban, CircleCheck, CircleDashed, Hourglass, PenLine, ThumbsUp, Undo2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NeuronBadge } from 'neudela';
import type { NeuronBadgeVariant } from 'neudela';
import PageTitle from '../components/PageTitle';
import { valueNames } from '../resource/names';
import type { FillConfig, ResourceConfig } from '../resource/types';
import type { Definition } from './engine';
import Moment from './Moment';
import type { FillDocument } from './types';
import { WORDS } from './text';
import './fill.css';

// What every screen about a piece of work begins with: what it is, how far it is, and what was said about it.

type Phase = keyof typeof WORDS.state;
const LOOK: Record<Phase, [LucideIcon, NeuronBadgeVariant]> = {
  open: [CircleDashed, 'gray'],
  filling: [PenLine, 'info'],
  review: [Hourglass, 'warning'],
  revise: [Undo2, 'error'],
  done: [CircleCheck, 'success'],
};

/** The part a status plays in the work; undefined for one that is outside of it, such as "cancelled". */
export const phaseOf = ({ status }: FillConfig, value: string) => (Object.keys(LOOK) as Phase[]).find((p) => status[p] === value);

/** What a status is called: by the service, or here where the service has no words for it. */
export function statusName(config: ResourceConfig, value: string): string {
  const [name] = valueNames(config, config.fill!.status.field, [value]);
  const phase = phaseOf(config.fill!, value);
  return name === value && phase ? WORDS.state[phase] : name;
}

/** How far the work is: told by a sign and a word, the colour only helps. */
export function State({ config, status }: Readonly<{ config: ResourceConfig; status: string }>) {
  const phase = phaseOf(config.fill!, status);
  const [Icon, variant] = phase ? LOOK[phase] : [Ban, 'gray' as const];
  return <NeuronBadge variant={variant} size="lg" pill leadingIcon={<Icon size={15} aria-hidden="true" />}>{statusName(config, status)}</NeuronBadge>;
}

export function Head({ config, record, onBack, children }: Readonly<{ config: ResourceConfig; record: FillDocument['record']; onBack: () => void; children?: ReactNode }>) {
  return (
    <header className="fi-head">
      <div className="fi-head__bar">
        <button type="button" className="fi-back" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" />{WORDS.back}</button>
        {children}
      </div>
      <State config={config} status={record.status} />
      <PageTitle className="fi-head__title">{record.title || record.name}</PageTitle>
      {record.title && <p className="fi-head__code">{record.name}</p>}
    </header>
  );
}

/** One thing to know, with a sign that is found faster than its words. */
export function Fact({ icon: Icon, tone, children }: Readonly<{ icon: LucideIcon; tone?: 'danger' | 'success'; children: ReactNode }>) {
  return <li className={tone && `is-${tone}`}><Icon size={20} aria-hidden="true" /><span>{children}</span></li>;
}

/** What somebody who checked the work said: about the whole, and about single questions. `before` = about the round before the one on screen. */
export function Decision({ decision: { what, note, fields, by, at, round }, definition, before = false }: Readonly<{ decision: NonNullable<FillDocument['decision']>; definition: Definition; before?: boolean }>) {
  const Icon = what === 'approve' ? ThumbsUp : Undo2;
  return (
    <section className={`fi-decision is-${what}`}>
      <h2><Icon size={18} aria-hidden="true" />{before ? WORDS.decision.asked(round, by) : WORDS.decision[what](by)}</h2>
      <p className="fi-decision__at"><Moment at={at} /></p>
      {note && <p className="fi-decision__note">{note}</p>}
      {fields.length > 0 && (
        <>
          <h3>{WORDS.decision.marked}</h3>
          <ul>
            {fields.map((f) => <li key={f.code}><strong>{definition.fields.find((x) => x.code === f.code)?.label ?? f.code}</strong>{f.note && <span>{f.note}</span>}</li>)}
          </ul>
        </>
      )}
    </section>
  );
}
