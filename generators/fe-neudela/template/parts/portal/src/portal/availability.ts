import { useSyncExternalStore } from 'react';
import { ApiError, apiGetList } from '../service/api';
import { COMPONENTS } from './components';
import { WORDS } from './text';

// Which components do not answer. One that is out of reach takes only its own pages with it: they say so, and look
// again by themselves until it is back. Whatever was on the screen stays there.

/** How long until it is asked again. */
const AGAIN_MS = 15_000;

interface State {
  /** component → since when. */
  down: ReadonlyMap<string, number>;
  /** component → how often it came back: what a page has on it is read again then. */
  back: ReadonlyMap<string, number>;
}
let state: State = { down: new Map(), back: new Map() };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((tell) => tell());
}

/** There was no answer, or one that says there is none. A service that is only busy does answer. */
export const isSilent = (err: unknown) => err instanceof ApiError && ['unavailable', 'timeout', 'network'].includes(err.kind) && navigator.onLine;

export const titleOf = (component: string) => COMPONENTS[component]?.title ?? component;
export const downMessage = (component: string) => WORDS.down.one(titleOf(component));

export function notHeardFrom(component: string): void {
  if (state.down.has(component)) return;
  set({ down: new Map([...state.down, [component, Date.now()]]) });
  look(component);
}

export function heardFrom(component: string): void {
  if (!state.down.has(component)) return;
  const down = new Map(state.down);
  down.delete(component);
  set({ down, back: new Map([...state.back, [component, (state.back.get(component) ?? 0) + 1]]) });
}

/** Any answer will do, a refusal as well. */
function look(component: string): void {
  setTimeout(() => {
    if (!state.down.has(component)) return;
    const { basePath, probe } = COMPONENTS[component];
    apiGetList(`${basePath}${probe}`, { limit: 1 }).then(() => heardFrom(component), (err: unknown) => (isSilent(err) || !navigator.onLine ? look(component) : heardFrom(component)));
  }, document.hidden ? AGAIN_MS * 4 : AGAIN_MS);
}

export const useDown = () => useSyncExternalStore(subscribe, () => state.down);
/** Goes up each time the component behind this path is back. */
export function useBack(path?: string): number {
  const component = path === undefined ? undefined : Object.keys(COMPONENTS).find((id) => path.startsWith(`${COMPONENTS[id].basePath}/`));
  return useSyncExternalStore(subscribe, () => (component ? state.back.get(component) ?? 0 : 0));
}
