import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { Tool } from './parts/bits';
import { SCREEN } from './words';

/**
 * What is beside the picture. On a wide page it has a place of its own; on a narrower one it lies over a part of the
 * picture, and on a phone over all of it (`half`: over the lower half, so both can be seen).
 */
export default function Panel({ title, sub, sign, rest, sheet, half, onClose, foot, focusKey, className = '', children }: Readonly<{
  title: string;
  sub?: string;
  sign?: ReactNode;
  /** There is nothing picked: on a narrow page it is out of the way. */
  rest?: boolean;
  sheet?: boolean;
  half?: boolean;
  onClose?: () => void;
  foot?: ReactNode;
  /** The heading takes the focus when this changes: something else was opened. */
  focusKey?: string;
  className?: string;
  children: ReactNode;
}>) {
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const before = useRef(focusKey);
  useEffect(() => {
    body.current?.scrollTo(0, 0);
    if (focusKey !== undefined && focusKey !== before.current) heading.current?.focus({ preventScroll: true });
    before.current = focusKey;
  }, [focusKey]);
  return (
    <aside className={`fw-panel${rest ? ' is-rest' : ''}${sheet ? ' is-sheet' : ''}${half ? ' is-half' : ''} ${className}`} aria-label={title}>
      <header className="fw-panel__head">
        {sign}
        <div><h2 ref={heading} tabIndex={-1}>{title}</h2>{sub && <p>{sub}</p>}</div>
        {onClose && <Tool icon={X} label={SCREEN.close} keys="Esc" onClick={onClose} />}
      </header>
      <div ref={body} className="fw-panel__body">{children}</div>
      {foot && <footer className="fw-panel__foot">{foot}</footer>}
    </aside>
  );
}
