import { useEffect } from 'react';
import { usePlace } from './place';

/** Leaving asks first while something is not saved; closing the tab makes the browser ask. `within`: what is typed is on a tab of the record, and opening another one leaves it too. */
export function useUnsaved(dirty: boolean, within: 'record' | 'tab' = 'record') {
  const { unsaved } = usePlace();
  useEffect(() => {
    unsaved.current = dirty && within;
    if (!dirty) return undefined;
    const hold = (e: BeforeUnloadEvent) => { if (unsaved.current) e.preventDefault(); };
    window.addEventListener('beforeunload', hold);
    return () => {
      window.removeEventListener('beforeunload', hold);
      unsaved.current = false;
    };
  }, [dirty, within, unsaved]);
}
