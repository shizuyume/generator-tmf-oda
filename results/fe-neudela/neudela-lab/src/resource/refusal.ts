import { ApiError, getErrorMessage } from '../service';
import { REFUSED } from '../service/text';
import { WORDS } from './text';

/** Why the service did not do something with a record, in the user's words; `stale` = the record is no longer as it is on screen, and has to be read again. */
export interface Refusal {
  message: string;
  stale: boolean;
}

export function refusalOf(error: unknown): Refusal {
  if (!(error instanceof ApiError)) return { message: getErrorMessage(error), stale: false };
  const { kind, problem } = error;
  const reason = problem === undefined ? undefined : REFUSED[problem];
  if (reason) return problem === 'status' ? { message: `${reason} ${WORDS.fresh}`, stale: true } : { message: reason, stale: false };
  if (kind === 'modified') return { message: WORDS.changedMeanwhile, stale: true };
  // a 409 that does not say why: the texts of a form speak of a record that is there already
  if (kind === 'exists') return { message: `${WORDS.notNow} ${WORDS.fresh}`, stale: true };
  return { message: getErrorMessage(error), stale: kind === 'not-found' };
}
