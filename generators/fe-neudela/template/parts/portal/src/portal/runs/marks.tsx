import { Ban, Check, CircleCheck, CirclePause, CircleSlash, CircleX, Hourglass, LoaderCircle, Minus, SkipForward, TriangleAlert, Undo2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { RunLine, StepState } from './types';
import { stateWord, statusWord } from './words';

// A status is an icon and a word, never a colour alone.

type Tone = 'ok' | 'busy' | 'wait' | 'bad' | 'off';
const STATUS: Record<string, [LucideIcon, Tone]> = {
  held: [CirclePause, 'off'], running: [LoaderCircle, 'busy'], waiting: [Hourglass, 'wait'], attention: [TriangleAlert, 'bad'], undoing: [Undo2, 'busy'],
  completed: [CircleCheck, 'ok'], stopped: [CircleSlash, 'off'], undone: [Undo2, 'off'], cancelled: [Ban, 'off'],
};
const STATE: Record<string, [LucideIcon, Tone]> = {
  ready: [LoaderCircle, 'busy'], working: [LoaderCircle, 'busy'], waiting: [Hourglass, 'wait'], done: [Check, 'ok'], refused: [CircleX, 'bad'], stuck: [TriangleAlert, 'bad'],
  skipped: [SkipForward, 'off'], stopped: [Minus, 'off'], undone: [Undo2, 'off'],
};

export function RunStatus({ run }: Readonly<{ run: Pick<RunLine, 'status' | 'ended'> }>) {
  const key = run.status === 'completed' && run.ended?.as === 'stopped' ? 'stopped' : run.status;
  const [Icon, tone] = STATUS[key] ?? [Minus, 'off'];
  return <span className={`pr-mark pr-mark--${tone}`} data-status={key}><Icon size={14} aria-hidden="true" />{statusWord(run)}</span>;
}

export function StepMark({ state, undo }: Readonly<{ state: StepState; undo?: string }>) {
  const [Icon, tone] = undo === 'failed' ? STATE.stuck : undo === 'working' ? [Undo2, 'busy' as Tone] : STATE[state] ?? [Minus, 'off'];
  return <span className={`pr-step__mark pr-mark--${tone}`} title={stateWord(state)}><Icon size={16} aria-hidden="true" /><span className="dt-sr-only">{stateWord(state)}</span></span>;
}
