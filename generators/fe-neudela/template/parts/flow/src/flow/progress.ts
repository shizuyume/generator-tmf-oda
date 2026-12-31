import { LOCALE, formatTime } from '../components/list-table/format';
import { WORDS } from './text';
import { START } from './types';
import type { Run, RunStep } from './types';

// How far a process is, step by step, from what GET /run/{id} says. No React here: the checks read the same.

/** How a step looks: one of the marks of the picture. */
export type Is = 'done' | 'here' | 'waiting' | 'stuck' | 'refused' | 'undone' | 'undoing' | 'skipped' | 'ahead' | 'off' | 'stop';

/** `13.05` today, `26 Des 13.05` on another day. */
export function momentWords(iso: string, now = new Date()): string {
  const day = new Date(iso);
  if (Number.isNaN(day.getTime())) return '';
  return day.toDateString() === now.toDateString() ? formatTime(day) : `${new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' }).format(day)} ${formatTime(day)}`;
}

/** What happened at each step, one after the other: a process can come by more than once, and once for every line. */
export function visitsOf(run: Run): Map<string, RunStep[]> {
  const all = new Map<string, RunStep[]>();
  for (const s of run.steps) all.set(s.step, [...(all.get(s.step) ?? []), s]);
  for (const own of all.values()) own.sort((a, b) => (a.visit ?? 1) - (b.visit ?? 1) || (a.row ?? 0) - (b.row ?? 0));
  return all;
}

const personWords = ({ waits }: RunStep) => {
  const who = (waits?.who ?? []).map((w) => ('role' in w ? w.role.title : w.person.name));
  return who.length ? WORDS.either(who) : WORDS.run.somebody;
};

function wordsOf(s: RunStep): { is: Is; words: string } {
  const T = WORDS.run;
  const at = (iso?: string | null) => (iso ? momentWords(iso) : undefined);
  if (s.undo?.state === 'working') return { is: 'undoing', words: T.undoing };
  if (s.undo?.state === 'failed') return { is: 'stuck', words: T.undoFailed };
  if (s.state === 'undone' || s.undo?.state === 'done') return { is: 'undone', words: T.undone(at(s.undo?.at)) };
  switch (s.state) {
    case 'done': {
      if (s.decided) return { is: 'done', words: T.decided(s.decided.title, s.decided.by?.name) };
      if (s.chose) return { is: 'done', words: s.chose.title ?? WORDS.out.otherwise };
      return { is: 'done', words: s.endedAt ? T.done(at(s.endedAt)!) : T.doneOnly };
    }
    case 'ready': case 'working': return { is: 'here', words: (s.attempts ?? 1) > 1 ? T.trying(s.attempts!) : T.working };
    case 'waiting': {
      if (s.type === 'undo') return { is: 'undoing', words: T.undoing };
      const until = at(s.waits?.due);
      switch (s.waits?.kind) {
        case 'person': return { is: 'waiting', words: T.waiting(personWords(s), until) };
        case 'time': return { is: 'waiting', words: until ? T.waitingTime(until) : T.waitingOnly };
        case 'flow': return { is: 'waiting', words: T.waiting(s.waits.title ?? T.otherFlow, until) };
        case 'event': return { is: 'waiting', words: T.waiting((s.waits.title ?? '').toLowerCase() || T.somebody, until) };
        default: return { is: 'waiting', words: T.waitingOnly };
      }
    }
    case 'stuck': return { is: 'stuck', words: s.attempts ? T.stuck(s.attempts, at(s.lastAt)) : T.stuckOnly };
    case 'refused': return { is: 'refused', words: s.refused ? T.refused(s.refused.title) : T.refusedOnly };
    case 'skipped': return { is: 'skipped', words: T.skipped(s.skipped?.by?.name) };
    default: return { is: 'off', words: T.off };
  }
}

/** How things are with a step now, in a few words: the last time it was at it, and what is wrong with any line. */
export function stateOf(all: RunStep[]): { is: Is; words: string } {
  const last = all.at(-1)!;
  if (last.rows) {
    const { total, done, stuck } = last.rows;
    const base = wordsOf(last);
    return { is: stuck ? 'stuck' : base.is, words: WORDS.run.rows(done, total, stuck) };
  }
  // the same step for several lines: one that needs somebody is what matters
  const lines = all.filter((s) => s.row != null && (s.visit ?? 1) === (last.visit ?? 1));
  if (lines.length > 1) {
    const worst = lines.find((s) => s.state === 'stuck') ?? lines.find((s) => ['waiting', 'working', 'ready'].includes(s.state)) ?? last;
    const done = lines.filter((s) => s.state === 'done').length;
    return { is: wordsOf(worst).is, words: WORDS.run.rows(done, lines.length, lines.filter((s) => s.state === 'stuck').length) };
  }
  const { is, words } = wordsOf(last);
  const times = last.visit ?? 1;
  return { is, words: times > 1 ? `${words} (${WORDS.run.visits(times)})` : words };
}

/** The ways out that were taken from a step, by their names in the flow. */
export function exitsTaken(run: Run, id: string, all: RunStep[] | undefined): Set<string> {
  if (id === START) return new Set(['next']);
  const step = run.document.steps.find((s) => s.id === id);
  const taken = new Set<string>();
  for (const s of all ?? []) {
    if (['ready', 'working', 'waiting', 'stuck', 'stopped'].includes(s.state) && !(step?.type === 'parallel' || step?.type === 'each')) continue;
    if (s.chose) taken.add(s.chose.branch === null ? 'otherwise' : `branches.${s.chose.branch}`);
    else if (s.decided) taken.add(`outcomes.${step?.outcomes?.findIndex((o) => o.id === s.decided!.outcome) ?? 0}`);
    else if (s.refused) taken.add(step?.refused?.[s.refused.code] ? `refused.${s.refused.code}` : 'refused.other');
    else if (step?.type === 'approval') taken.add('overdue');
    else if (step?.type === 'parallel') (step.branches ?? []).forEach((_, i) => taken.add(`branches.${i}`));
    else if (step?.type === 'each') taken.add('do');
    else if (step?.type === 'waitEvent' && s.waits?.due && s.endedAt && s.endedAt >= s.waits.due) taken.add('overdue');
    else taken.add('next');
  }
  return taken;
}
