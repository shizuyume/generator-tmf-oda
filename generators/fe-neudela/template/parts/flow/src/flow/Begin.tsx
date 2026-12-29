import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Zap } from 'lucide-react';
import type { Offer, OfferGroup } from './Chooser';
import { Offers } from './Chooser';
import Panel from './Panel';
import { TileOf } from './parts/bits';
import { flows } from './service';
import type { Catalog, FlowInfo, Start } from './types';
import { SCREEN } from './words';

const T = SCREEN.begin;

/** Flows one can begin with instead of nothing: those the app came with. */
export function useExamples(): FlowInfo[] {
  const [all, setAll] = useState<FlowInfo[]>([]);
  useEffect(() => {
    const request = new AbortController();
    flows.list({ origin: 'yaml', limit: 20 }, request.signal).then(({ data }) => setAll(data.filter((f) => f.version)), () => {});
    return () => request.abort();
  }, []);
  return all;
}

/** The first thing about a flow: what starts it. Or an example, or an outline of one. */
export default function Begin({ catalog, own, sheet, onStart, onOutline, onExample, onClose }: Readonly<{ catalog: Catalog | null; /** This flow is no example for itself. */ own: string; sheet: boolean; onStart: (start: Pick<Start, 'event' | 'manual' | 'schedule'>) => void; onOutline: (kind: 'approval' | 'choice' | 'wait') => void; onExample: (flow: FlowInfo) => void; onClose?: () => void }>) {
  const examples = useExamples();
  const [all, setAll] = useState(false);
  const groups = useMemo((): OfferGroup[] => {
    const event = ([name, e]: [string, { title: string }]): Offer => ({ key: name, title: e.title, hint: T.every, sign: <TileOf type="start" icon="Zap" size={16} />, words: `${e.title} ${name}`, act: () => onStart({ event: name }) });
    // something new, or another status, is what most flows begin with
    const usual = (catalog?.components ?? []).flatMap((c) => Object.entries(c.events).filter(([name]) => /\.(created|stateChanged)$/.test(name) && Object.values(c.actions).some((a) => !a.hidden && a.resource === c.events[name].resource)));
    const starts: Offer[] = [
      ...(usual.length ? usual : (catalog?.components ?? []).flatMap((c) => Object.entries(c.events).slice(0, 2))).slice(0, 6).map(event),
      { key: 'manual', title: T.manual, hint: T.manualHint, sign: <TileOf type="approval" icon="UserCheck" size={16} />, words: `${T.manual} ${T.manualHint}`, act: () => onStart({ manual: { ask: [] } }) },
      { key: 'schedule', title: T.schedule, hint: T.scheduleHint, sign: <TileOf type="wait" icon="CalendarClock" size={16} />, words: `${T.schedule} ${T.scheduleHint}`, act: () => onStart({ schedule: { every: 'day', at: '07:00' } }) },
    ];
    const outlines = (['approval', 'choice', 'wait'] as const).map((kind): Offer => ({ key: kind, title: T.outlines[kind][0], hint: T.outlines[kind][1], sign: <TileOf type={kind === 'approval' ? 'approval' : kind === 'choice' ? 'decision' : 'wait'} icon={kind === 'approval' ? 'UserCheck' : kind === 'choice' ? 'Split' : 'Hourglass'} size={16} />, words: T.outlines[kind].join(' '), act: () => onOutline(kind) }));
    return [
      { title: T.starts, all: starts },
      ...(all ? (catalog?.components ?? []).map((c) => ({ title: c.title, all: Object.entries(c.events).map(event) })).filter((g) => g.all.length) : []),
      { title: T.examples, all: [...examples.filter((f) => f.id !== own).map((f): Offer => ({ key: f.id, title: f.title, hint: f.description ?? undefined, sign: <TileOf type="flow" icon="Workflow" size={16} />, words: `${f.title} ${f.description ?? ''}`, act: () => onExample(f) })), ...outlines] },
    ];
  }, [catalog, examples, all, own, onStart, onOutline, onExample]);
  return (
    <Panel title={T.title} sub={T.sub} sheet={sheet} sign={<span className="fw-tile" data-kind="start"><Zap size={18} aria-hidden="true" /></span>} onClose={onClose}>
      <Offers key={String(all)} groups={groups} search={SCREEN.choose.search} none={SCREEN.choose.none} autoFocus={false} />
      <button type="button" className="fw-add" style={{ marginTop: 12 }} onClick={() => setAll(!all)}><ChevronDown size={16} aria-hidden="true" />{all ? T.fewer : T.all}</button>
    </Panel>
  );
}
