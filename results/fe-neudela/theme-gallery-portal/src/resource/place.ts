import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { FilterCondition, SortModel } from '../components/list-table/types';

// Where one is on a resource page: in its list, at a record, or in a form. In the app itself that is
// the address (src/RoutedPlace.tsx), so a refresh, Back and a link all lead there. A page inside
// another app leaves the address to that app and keeps its place in memory (MemoryPlace.tsx).

/** How a list is narrowed and ordered; what is absent is as the list starts. */
export interface ListQuery {
  /** From 0. */
  page?: number;
  pageSize?: number;
  search?: string;
  filters?: FilterCondition[];
  /** null = in no order. */
  sort?: SortModel | null;
}

export interface Place {
  /** The open record; without one, the list. */
  id?: string;
  /** `fill` = the form made from the record is filled in; `build` = the record is such a form, and put together. */
  form?: 'new' | 'edit' | 'fill' | 'build';
  /** The record is edited from the list, which it goes back to. */
  fromList?: boolean;
  /** The open tab of the record, and the record of a nested resource that is open in it. */
  tab?: string;
  item?: string;
  /** The list itself, or the one behind the record or form. */
  list: ListQuery;
}

/** What leaving a form with unsaved changes asks. */
export interface Question {
  stay: () => void;
  leave: () => void;
}

export interface Keeper {
  place: Place;
  /**
   * Opens a place; the list behind it stays unless another is given. `replace`: Back does not return to
   * the place left. `still`: the page is not scrolled (a tab, a dialog over the list).
   */
  go: (to: Partial<Place>, how?: { replace?: boolean; still?: boolean }) => void;
  /** One up: from a form to what it was opened from, from a record to its list. */
  up: () => void;
  /** Something typed into a form has not been saved: leaving asks first. `tab` = it is on a tab of the record, and opening another one leaves it. */
  unsaved: MutableRefObject<false | 'record' | 'tab'>;
  /** The question, while it is asked. */
  question: Question | null;
  /** The addresses of a record of this page, and of the list as it is; a page inside another app has none. */
  hrefOf?: (id: string) => string;
  listHref?: string;
  /** Tells what is open, for the title of the browser tab. */
  name?: (name: string | undefined) => void;
}

export const PlaceContext = createContext<Keeper | null>(null);

export const usePlace = (): Keeper => useContext(PlaceContext)!; // ResourcePage provides one if nobody did

/**
 * Tells whether one is still where one was when it was handed out: an answer that took a while must
 * not move somebody who has gone on.
 */
export function useStillHere(): () => boolean {
  const { place } = usePlace();
  const now = useRef<Place | null>(null);
  useEffect(() => {
    now.current = place;
    return () => { now.current = null; };
  }, [place]);
  return useCallback(() => now.current === place, [place]);
}

/** The place a form or record belongs to. */
export function above({ id, form, fromList, tab, item, list }: Place): Place {
  if (form === 'build' && tab) return { id, form, list }; // a form is tried from where it is put together
  if (id && form && !fromList) return { id, tab, list };
  return item ? { id, tab, list } : { list };
}

export const isList = (p: Place) => !p.id && !p.form;

/** The rest of this app; null inside another app, which has pages of its own. */
export interface Links {
  /** The address of a record of another page, open at one of its tabs. */
  recordOf: (page: string, id: string, tab?: string) => string;
  /** The same address with the path the app lives at, for a link the browser follows itself. */
  hrefTo: (address: string) => string;
  open: (address: string) => void;
  /** Is there a way to its list in the menu? */
  inMenu: (page: string) => boolean;
  /** May the user look at the records of that page? */
  mayOpen: (page: string) => boolean;
  /** The Overview. */
  home: { href: string; onClick: () => void };
}
export const LinksContext = createContext<Links | null>(null);
