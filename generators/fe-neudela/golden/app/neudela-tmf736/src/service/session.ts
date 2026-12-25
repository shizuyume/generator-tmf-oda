import { SESSION, TMF_BASE } from '../app/env';
import { askAccess, beginAnew, known, nobody, unsure } from './access';
import type { Access } from './access';
import { ApiError, apiSend, contact } from './api';

// Signing in where the service does that itself: a password, and a cookie no script can read. What
// happens in one tab counts in all of them.

/** Raised while somebody leaves, until the service has said that they have. */
const LEAVING = `${TMF_BASE}:leaving`;
const flag = {
  up: () => { try { return localStorage.getItem(LEAVING) !== null; } catch { return false; } },
  raise: () => { try { localStorage.setItem(LEAVING, '1'); } catch { /* no storage: the session ends by itself */ } },
  lower: () => { try { localStorage.removeItem(LEAVING); } catch { /* there was none */ } },
};

const tabs = SESSION && typeof BroadcastChannel === 'function' ? new BroadcastChannel(`${TMF_BASE}:session`) : null;
tabs?.addEventListener('message', ({ data }: MessageEvent<'in' | 'out' | { seen: number }>) => {
  if (data === 'out') hide();
  else if (data === 'in') void askAccess();
  else contact.at = Math.max(contact.at, data.seen);
});
/** Nothing of the user stays on the page. Without a connection it cannot be loaded anew; that happens when somebody else signs in. */
function hide() {
  if (navigator.onLine) beginAnew();
  else nobody();
}
/** Somebody is at work in this tab: the others need not warn that the session ends. */
export const tellSeen = () => tabs?.postMessage({ seen: contact.at });

/** The password somebody was given, so that they need not type it again when they choose their own. In memory only. */
let given = '';
export const givenPassword = () => given;

export async function signIn(login: string, password: string): Promise<void> {
  await leaving; // the answer to that takes the cookie away
  const access = await apiSend<Access>('POST', SESSION!, { login, password });
  flag.lower();
  given = access.mustChangePassword ? password : '';
  known(access);
  tabs?.postMessage('in');
}

export async function changePassword(current: string, password: string): Promise<void> {
  await apiSend('PUT', `${SESSION}/password`, { current, password });
  given = '';
  await askAccess();
}

/** The user has left, but the service does not know it yet. */
export const isLeaving = () => flag.up();

/** Ends the session, here and in the service. Nothing of the user is left in the app. */
export async function signOut(): Promise<void> {
  flag.raise();
  tabs?.postMessage('out');
  await finishLeaving();
  hide();
}

let leaving: Promise<void> | undefined;
const finishLeaving = () => { leaving = tellService(); return leaving; };
/** Tells the service that the user has left; if it cannot be reached, as soon as there is a connection. */
async function tellService(): Promise<void> {
  try {
    await apiSend('DELETE', SESSION!);
  } catch (err) {
    if (!(err instanceof ApiError && err.kind === 'unauthorized')) {
      window.addEventListener('online', () => { if (flag.up()) void finishLeaving(); }, { once: true });
      return;
    }
  }
  flag.lower();
}

/** The first thing the app does: somebody who wanted to leave does not come back in by themselves. */
export async function begin(): Promise<void> {
  if (!flag.up()) return askAccess();
  nobody();
  await finishLeaving();
  return undefined;
}

// The browser may show a page again as it was when it was left, with everything on it.
if (SESSION) {
  window.addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return;
    unsure();
    void begin();
  });
}
