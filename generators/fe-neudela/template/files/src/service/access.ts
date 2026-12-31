import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { ACCESS, SESSION } from '../app/env';
import { ApiError, apiGet, contact, forbidden, unauthorized } from './api';

// Who the service takes the user for and what they may do there. The app asks the service (GET /access)
// and leaves out what would be refused; the service decides all the same, on every request. Most
// services stand behind a gateway where people sign in; one with SESSION signs them in itself
// (service/session.ts, src/session).

/** What can be done with a collection; besides these, the steps of its records (`cancel`). */
export type Action = 'list' | 'read' | 'create' | 'update' | 'delete' | (string & {});

export interface Access {
  subject?: string;
  name?: string;
  /** Their own record, where people sign in to the service itself. */
  user?: { id: string; name: string; login: string; photo?: string };
  roles?: string[];
  /** The password was given to them by somebody else. */
  mustChangePassword?: boolean;
  /** The fewest characters a password has. */
  passwordLength?: number;
  /** How many seconds the session goes on if nothing more is asked. */
  expiresIn?: number;
  /** Per collection (`category`); absent = the service does not say, so everything is offered. */
  permissions?: Record<string, Action[]>;
}

interface State {
  /** undefined = not known yet. */
  access?: Access;
  /** The service no longer knows the user. */
  ended: boolean;
  /** Nobody has signed in yet (SESSION). */
  signedOut: boolean;
}

/** Somebody who comes back to the app after this long sees what they may do by now. */
const LOOK_AGAIN_MS = 60_000;

let state: State = { access: ACCESS ? undefined : {}, ended: false, signedOut: false };
const listeners = new Set<() => void>();
function set(next: State) {
  state = next;
  listeners.forEach((tell) => tell());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** The app that shows a page of this one (federation/host.ts), if there is one: it knows who the user is. */
let host: { ended?: () => void; refused?: () => void } | undefined;
export function lend(access: Access, to: { ended?: () => void; refused?: () => void }) {
  if (!host) {
    unauthorized.add(() => host?.ended?.());
    forbidden.add(() => host?.refused?.());
  }
  host = to;
  if (JSON.stringify(access) !== JSON.stringify(state.access)) set({ access, ended: false, signedOut: false });
}

if (ACCESS) {
  unauthorized.add(() => {
    if (host || state.ended || state.signedOut) return;
    set(SESSION && !state.access ? { ...state, signedOut: true } : { ...state, ended: true });
  });
  // what somebody may no longer do is not offered any more, without signing in again
  forbidden.add(() => { if (!host) void askAccess(); });
  document.addEventListener('visibilitychange', () => {
    if (!host && !document.hidden && state.access && !state.ended && Date.now() - contact.at > LOOK_AGAIN_MS) void askAccess();
  });
}

/** Everything the app has in memory belongs to the user before: it begins anew, at its first page. */
export const beginAnew = () => window.location.replace(import.meta.env.BASE_URL);

/** Whose data the app may have in memory. */
let owner: string | undefined;
/** The service says who somebody is. */
export function known(access: Access) {
  const who = access.user?.id;
  if (owner && who && owner !== who) {
    beginAnew();
    return;
  }
  owner = who;
  if (state.ended || JSON.stringify(access) !== JSON.stringify(state.access)) set({ access, ended: false, signedOut: false });
}

/** Nobody is signed in, as far as anybody can tell from here. */
export const nobody = () => set({ access: undefined, ended: false, signedOut: true });
/** Until the service has said so again, nothing of anybody is shown. */
export const unsure = () => set({ access: undefined, ended: false, signedOut: false });

let asking: Promise<void> | undefined;
/** Asks (again): at the start, and when the user may have signed in once more. */
export function askAccess(): Promise<void> {
  asking ??= apiGet<Access>(ACCESS!)
    .then(known)
    .catch((err: unknown) => {
      // an older service, or one that is down: the pages say what is wrong themselves
      if (!(err instanceof ApiError && err.kind === 'unauthorized')) set({ ...state, access: state.access ?? {}, ended: false });
    })
    .finally(() => { asking = undefined; });
  return asking;
}

/** The collection a service is about: the end of its path. */
const nameOf = (path: string) => path.split('/').pop()!;

export function useAccess() {
  const { access, ended, signedOut } = useSyncExternalStore(subscribe, () => state);
  useEffect(() => { if (!state.access && !state.ended && !state.signedOut) void askAccess(); }, []);
  const may = useCallback((service: { path?: string }, action: Action) => {
    const allowed = service.path && access?.permissions?.[nameOf(service.path)];
    return !allowed || allowed.includes(action);
  }, [access]);
  return {
    known: !!access || ended,
    ended,
    signedOut,
    access,
    /** What to call the user. */
    name: access?.name ?? access?.subject,
    /** The id of their own record; undefined when the service does not say. */
    me: access?.user?.id,
    may,
  };
}
