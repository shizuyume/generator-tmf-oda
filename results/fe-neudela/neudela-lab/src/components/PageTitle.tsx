import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

/** The heading the app started with: on that page the browser begins at the top by itself. */
let first: HTMLElement | null = null;

/**
 * The heading of a page. It takes the focus when the page opens, so that a screen reader says where
 * one is now and the keyboard goes on from there.
 */
export default function PageTitle({ className, children }: Readonly<{ className: string; children: ReactNode }>) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    first ??= ref.current;
    if (ref.current !== first) ref.current!.focus({ preventScroll: true });
  }, []);
  return <h1 ref={ref} tabIndex={-1} className={`lab-title ${className}`}>{children}</h1>;
}
