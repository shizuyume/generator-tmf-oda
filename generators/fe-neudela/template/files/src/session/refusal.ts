import { ApiError, getErrorMessage } from '../service/api';
import { WORDS } from './text';

type Known = keyof typeof WORDS.refused;

/** What the service has against it, in words; `wait` until when (a login that is locked). */
export function refusalOf(err: unknown, own: Partial<Record<string, string>> = {}): { message: string; wait?: number } {
  if (!(err instanceof ApiError) || !err.problem) return { message: getErrorMessage(err) };
  if (err.problem === 'locked') return { message: '', wait: Date.now() + (err.retryAfterMs ?? 60_000) };
  const words = own[err.problem] ?? WORDS.refused[err.problem as Known];
  return { message: typeof words === 'string' ? words : err.message };
}

/** 125 → `2:05`. */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;
