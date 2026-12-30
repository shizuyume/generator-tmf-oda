import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useAccess } from '../../service/access';
import { TASKS_CHANGED, tasks } from '../runs/service';

// How many tasks wait for the user: on the icon of the menu, and in front of the title of the browser tab. Asked again
// every 30 seconds while the page is seen, when somebody comes back to it, and when a task was answered here. The menu
// keeps its icons from screen readers; they hear the count in the title.

const AGAIN_MS = 30_000;
const COUNTED = /^\(\d+\+?\) /;

function useCount(): number {
  const { known, access } = useAccess();
  const [count, setCount] = useState(0);
  const signedIn = known && !!(access?.user ?? access?.subject);
  useEffect(() => {
    if (!signedIn) return undefined;
    let request = new AbortController();
    const ask = () => {
      if (document.hidden) return;
      request.abort();
      request = new AbortController();
      // the count of a component that does not answer stays as it was
      tasks.mine('open', { limit: 1 }, request.signal).then(({ total }) => setCount(total), () => {});
    };
    ask();
    const timer = setInterval(ask, AGAIN_MS);
    document.addEventListener('visibilitychange', ask);
    window.addEventListener(TASKS_CHANGED, ask);
    return () => {
      request.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
      window.removeEventListener(TASKS_CHANGED, ask);
    };
  }, [signedIn]);
  return count;
}

export default function TaskCount({ children }: Readonly<{ children: ReactNode }>) {
  const count = useCount();
  useEffect(() => {
    const title = document.querySelector('title');
    const put = () => {
      const plain = document.title.replace(COUNTED, '');
      const wanted = count ? `(${count > 99 ? '99+' : count}) ${plain}` : plain;
      if (document.title !== wanted) document.title = wanted;
    };
    put();
    // every page names itself in the title: the count stays in front of it
    const watch = title && new MutationObserver(put);
    if (title) watch!.observe(title, { childList: true, characterData: true, subtree: true });
    return () => { watch?.disconnect(); document.title = document.title.replace(COUNTED, ''); };
  }, [count]);
  return (
    <span className="po-count">
      {children}
      {count > 0 && <span className="po-count__number" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </span>
  );
}
