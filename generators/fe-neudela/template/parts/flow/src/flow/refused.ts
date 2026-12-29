import { ApiError, getErrorMessage } from '../service/api';
import { WORDS } from './text';

/** Why the service did not do what it was asked, where the reason alone says enough. */
export function refusalWords(err: unknown): string {
  const problem = err instanceof ApiError ? err.problem : undefined;
  const words = problem && (WORDS.refused as Record<string, unknown>)[problem];
  return typeof words === 'string' ? words : getErrorMessage(err);
}
