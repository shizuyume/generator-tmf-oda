import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useBlocker, useHref, useLocation, useNavigate } from 'react-router';
import type { BlockerFunction, Location } from 'react-router';
import { BRAND } from './app/shell';
import LeaveQuestion from './resource/LeaveQuestion';
import { fromAddress, isUnder, toAddress, toQuery } from './resource/address';
import { PlaceContext, above, isList } from './resource/place';
import type { Keeper, Place } from './resource/place';

/** What the browser keeps with an entry of its history, over a refresh too. */
interface Trail {
  /** The query of the list behind a record or form. */
  behind?: string;
  fromList?: boolean;
  /** The entry before this one is the place above it. */
  back?: boolean;
}

/** What a form belongs to: a page, a record, or a nested one. Another filter does not leave it, and another tab only if it is on one. */
const spotOf = ({ pathname, search }: Location, within: 'record' | 'tab') => {
  const query = new URLSearchParams(search);
  return `${pathname}?${query.get('item') ?? ''}&${(within === 'tab' && query.get('tab')) || ''}`;
};

/**
 * The place of a page is its address: `/product-offering?page=2`, `/product-offering/offer-001/edit`.
 * A refresh, Back, a bookmark and a link from a colleague all lead to the same thing.
 */
export default function RoutedPlace({ base, title, children }: Readonly<{ base: string; title: string; children: ReactNode }>) {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const address = useHref(base); // with the path the app lives at; navigate() adds that itself
  const trail = (state ?? {}) as Trail;
  const { behind, fromList, back } = trail;
  const place = useMemo(() => fromAddress(pathname.slice(base.length), search, { behind, fromList }), [base, pathname, search, behind, fromList]);

  const unsaved: Keeper['unsaved'] = useRef<false | 'record' | 'tab'>(false);
  const blocker = useBlocker(useCallback<BlockerFunction>(({ currentLocation, nextLocation }) => {
    const within = unsaved.current;
    return within !== false && spotOf(currentLocation, within) !== spotOf(nextLocation, within);
  }, []));

  const [open, setOpen] = useState<string>();
  useEffect(() => { document.title = [open, title, BRAND.title].filter(Boolean).join(' · '); }, [open, title]);

  const keeper = useMemo<Keeper>(() => {
    const go = (next: Place, { replace = false, still = false }, cameFrom: boolean) => {
      const kept: Trail = { behind: toQuery(next.list), ...(next.fromList ? { fromList: true } : {}), ...(cameFrom ? { back: true } : {}) };
      navigate(`${base}${toAddress(next)}`, { replace, state: isList(next) ? null : kept, preventScrollReset: still });
    };
    return {
      place,
      go: (to, { replace, still } = {}) => {
        const next = { list: place.list, ...to };
        go(next, { replace, still }, replace ? !!back : isUnder(next, place));
      },
      up: () => {
        if (back) navigate(-1);
        // from a form Back must not lead into it again
        else go(above(place), { replace: !!place.form }, false);
      },
      unsaved,
      question: blocker.state === 'blocked' ? { stay: () => blocker.reset(), leave: () => { unsaved.current = false; blocker.proceed(); } } : null,
      hrefOf: (id) => `${address}${toAddress({ id, list: {} })}`,
      listHref: `${address}${toQuery(place.list)}`,
      name: setOpen,
    };
  }, [base, address, place, back, navigate, blocker]);

  return (
    <PlaceContext.Provider value={keeper}>
      {children}
      <LeaveQuestion question={keeper.question} />
    </PlaceContext.Provider>
  );
}
