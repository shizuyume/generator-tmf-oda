import { useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import LeaveQuestion from './LeaveQuestion';
import { PlaceContext, above } from './place';
import type { Keeper, Place } from './place';

/** Keeps the place of a page inside another one: another app, or the record a list belongs to. `hrefOf` = where its records have a page of their own; `form` = what is open at first. */
export default function MemoryPlace({ hrefOf, form, children }: Readonly<{ hrefOf?: (id: string) => string; form?: Place['form']; children: ReactNode }>) {
  const around = useContext(PlaceContext);
  const [place, setPlace] = useState<Place>({ form, list: {} });
  const [wanted, setWanted] = useState<Place | null>(null);
  // the page around has to know too: its menu leads away from here as well
  const own = useRef<false | 'record' | 'tab'>(false);
  const unsaved = around?.unsaved ?? own;

  const keeper = useMemo<Keeper>(() => {
    const open = (next: Place) => (unsaved.current ? setWanted(next) : setPlace(next));
    return {
      place,
      go: (to, how) => {
        open({ list: place.list, ...to });
        if (!how?.still && !unsaved.current) window.scrollTo(0, 0);
      },
      up: () => open(above(place)),
      unsaved,
      question: wanted && {
        stay: () => setWanted(null),
        leave: () => { unsaved.current = false; setWanted(null); setPlace(wanted); },
      },
      hrefOf,
    };
  }, [place, wanted, unsaved, hrefOf]);

  return (
    <PlaceContext.Provider value={keeper}>
      {children}
      <LeaveQuestion question={keeper.question} />
    </PlaceContext.Provider>
  );
}
