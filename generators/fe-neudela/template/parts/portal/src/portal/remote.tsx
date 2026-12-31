import { lazy, useContext, useMemo } from 'react';
import type { ComponentType } from 'react';
import type { Host } from '../federation/host';
import { loadAgain } from '../fresh';
import { PlaceContext } from '../resource/place';
import { askAccess, useAccess } from '../service/access';
import { COMPONENTS } from './components';

// A page of a component that has an app of its own, released by whoever looks after it (portal.remotes of
// solution.yaml). Only the page comes from there: the menu, the search, the figures and the tabs of other pages are of
// this portal, and so are who is signed in, what they may do, and the address.

export function remotePage(component: string, load: () => Promise<{ default: ComponentType<any> }>): ComponentType {
  const Page = lazy(() => load().catch(loadAgain));
  return function RemotePage() {
    const { access } = useAccess();
    const place = useContext(PlaceContext);
    const host = useMemo<Host>(() => {
      const { permissions, ...who } = access ?? {};
      const base = `${COMPONENTS[component].basePath}/`;
      const own = permissions && Object.fromEntries(Object.entries(permissions).filter(([path]) => path.startsWith(base)).map(([path, actions]) => [path.slice(base.length), actions]));
      const again = () => { void askAccess(); };
      return { access: { ...who, ...(own ? { permissions: own } : {}) }, place: place ?? undefined, ended: again, refused: again };
    }, [access, place]);
    return <Page host={host} />;
  };
}
