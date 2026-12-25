import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Dialog from '../components/Dialog';
import { isWebAddress } from '../resource/address';
import { onTop } from './Ask';
import type { FillFile } from './types';
import { WORDS } from './text';
import { momentSaid } from './when';
import './fill.css';

/** Where a file is read from: the browser made it itself, or the service gives its address. */
export function sourceOf(url: string): string | undefined {
  if (url.startsWith('blob:')) return url;
  if (!isWebAddress(url)) return undefined;
  return /^https?:/i.test(url) ? url : `${import.meta.env.VITE_API_BASE_URL ?? ''}${url}`;
}

/** A picture that says so when it cannot be shown. */
export function Picture({ url, alt, className }: Readonly<{ url: string; alt: string; className?: string }>) {
  const [broken, setBroken] = useState<string>();
  if (broken === url) return <span className={`fi-broken ${className ?? ''}`.trim()}>{WORDS.files.broken}</span>;
  return <img className={className} src={sourceOf(url)} alt={alt} onError={() => setBroken(url)} />;
}

export interface Shot extends Pick<FillFile, 'id' | 'name' | 'url' | 'at' | 'by'> {
  /** The question it belongs to. */
  label: string;
}

/** Photos as large as the screen, one after the other: by swiping, with the buttons, or the arrow keys. */
export default function Viewer({ shots, open, onClose }: Readonly<{ shots: Shot[]; /** The id of the one to begin with; null = closed. */ open: string | null; onClose: () => void }>) {
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const first = shots.findIndex((x) => x.id === open);

  useEffect(() => {
    if (first < 0) return;
    setAt(first);
    strip.current!.scrollLeft = first * strip.current!.clientWidth;
  }, [first]);

  const go = (to: number) => strip.current!.scrollTo({ left: to * strip.current!.clientWidth, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  useEffect(() => {
    if (first < 0) return undefined;
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (step === undefined) return;
      e.preventDefault(); // the strip would scroll a little
      const { scrollLeft, clientWidth } = strip.current!;
      go(Math.min(Math.max(Math.round(scrollLeft / clientWidth) + step, 0), shots.length - 1));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [first, shots.length]);

  const shown = shots[at] ?? shots[0];
  if (!shown) return null;

  return onTop(
    <Dialog open={first >= 0} onClose={onClose} size="lg" className="fi-viewer" title={shown.label}>
      <div
        ref={strip}
        className="fi-viewer__strip"
        role="group"
        aria-label={WORDS.form.of(String(at + 1), String(shots.length))}
        onScroll={({ currentTarget: x }) => setAt(Math.min(Math.round(x.scrollLeft / x.clientWidth), shots.length - 1))}
      >
        {shots.map((x) => <div key={x.id} className="fi-viewer__shot"><Picture url={x.url} alt={`${x.label}: ${x.name}`} /></div>)}
      </div>
      <div className="fi-viewer__foot">
        {shots.length > 1 && <button type="button" className="fi-round" aria-label={WORDS.files.previous} disabled={at === 0} onClick={() => go(at - 1)}><ChevronLeft size={22} aria-hidden="true" /></button>}
        <p className="fi-viewer__about" role="status">
          {shots.length > 1 && <strong>{WORDS.form.of(String(at + 1), String(shots.length))}</strong>}
          {[shown.by, shown.at && momentSaid(shown.at)].filter(Boolean).join(' · ')}
        </p>
        {shots.length > 1 && <button type="button" className="fi-round" aria-label={WORDS.files.next} disabled={at === shots.length - 1} onClick={() => go(at + 1)}><ChevronRight size={22} aria-hidden="true" /></button>}
      </div>
    </Dialog>,
  );
}
