import { ACCESS } from '../app/env';
import { TEXT } from '../text';
import { ApiError, getErrorMessage } from './api';
import type { ApiErrorKind } from './api';

// Something could not be read: what to say, and whether trying again makes sense.

export interface Problem {
  message: string;
  canRetry: boolean;
  /** It is not there, or no longer. */
  gone: boolean;
}

/** Asking again gives the same answer. */
const FINAL: ApiErrorKind[] = [...(ACCESS ? [] : ['unauthorized' as const]), 'forbidden', 'not-found', 'validation'];

/** `what` = the records that were to be read, for a list ("product offerings"). */
export function problemOf(error: unknown, what?: string): Problem {
  const kind = error instanceof ApiError ? error.kind : undefined;
  const gone = kind === 'not-found';
  let message = getErrorMessage(error);
  if (what && gone) message = TEXT.problems.noSuchList(what);
  else if (what && kind === 'forbidden') message = TEXT.problems.notAllowed(what);
  return { message, canRetry: !kind || !FINAL.includes(kind), gone };
}
