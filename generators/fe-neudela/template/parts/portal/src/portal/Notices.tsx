import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { CloudOff, PlugZap } from 'lucide-react';
import { titleOf, useDown } from './availability';
import { WORDS, listed } from './text';
import './portal.css';

/** The browser has no connection at all; then nothing is wrong with any component. */
function useOffline(): boolean {
  const [offline, setOffline] = useState(() => !navigator.onLine);
  useEffect(() => {
    const look = () => setOffline(!navigator.onLine);
    window.addEventListener('online', look);
    window.addEventListener('offline', look);
    return () => {
      window.removeEventListener('online', look);
      window.removeEventListener('offline', look);
    };
  }, []);
  return offline;
}

/** The app, and above it what is out of reach at the moment: said once, not on every page and block. */
export default function Notices({ children }: Readonly<{ children: ReactNode }>) {
  const down = [...useDown().keys()].map(titleOf);
  const offline = useOffline();
  const said = offline ? WORDS.offline : down.length ? `${down.length === 1 ? WORDS.down.one(down[0]) : WORDS.down.several(listed(down))} ${WORDS.down.others}` : '';
  return (
    <>
      <div className="po-notice" role="status" hidden={!said}>
        {said && (offline ? <CloudOff size={16} aria-hidden="true" /> : <PlugZap size={16} aria-hidden="true" />)}
        <span>{said}</span>
      </div>
      {children}
    </>
  );
}
