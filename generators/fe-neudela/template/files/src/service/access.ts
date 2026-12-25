import { useEffect, useSyncExternalStore } from 'react';
import { ACCESS } from '../app/env';
import { ApiError, apiGet, unauthorized } from './api';

// Who the service takes the user for and what they may do there. People sign in at the gateway in front
// of the app, so there is nothing secret here: the app asks the service (GET /access) and leaves out
// what would be refused. The service decides all the same, on every request.

/** What can be done with a collection; besides these, the steps of its records (`cancel`). */
export type Action = 'list' | 'read' | 'create' | 'update' | 'delete' | (string & {});

interface Access {
  subject?: string;
  name?: string;
  /** Per collection (`category`); absent = the service does not say, so everything is offered. */
  permissions?: Record<string, Action[]>;
}

interface State {
  /** undefined = not known yet. */
  access?: Access;
  /** The service no longer knows the user. */
  ended: boolean;
}

let state: State = { access: ACCESS ? undefined : {}, ended: false };
const listeners = new Set<() => void>();
function set(next: State) {
  state = next;
  listeners.forEach((tell) => tell());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

if (ACCESS) unauthorized.add(() => { if (!state.ended) set({ ...state, ended: true }); });

let asking: Promise<void> | undefined;
/** Asks (again): at the start, and when the user may have signed in once more. */
export function askAccess(): Promise<void> {
  asking ??= apiGet<Access>(ACCESS!)
    .then((access) => set({ access, ended: false }))
    .catch((err: unknown) => {
      // an older service, or one that is down: the pages say what is wrong themselves
      if (!(err instanceof ApiError && err.kind === 'unauthorized')) set({ access: state.access ?? {}, ended: false });
    })
    .finally(() => { asking = undefined; });
  return asking;
}

/** The collection a service is about: the end of its path. */
const nameOf = (path: string) => path.split('/').pop()!;

export function useAccess() {
  const { access, ended } = useSyncExternalStore(subscribe, () => state);
  useEffect(() => { if (!state.access && !state.ended) void askAccess(); }, []);
  return {
    known: !!access || ended,
    ended,
    /** What to call the user. */
    name: access?.name ?? access?.subject,
    may: (service: { path?: string }, action: Action) => {
      const allowed = service.path && access?.permissions?.[nameOf(service.path)];
      return !allowed || allowed.includes(action);
    },
  };
}
