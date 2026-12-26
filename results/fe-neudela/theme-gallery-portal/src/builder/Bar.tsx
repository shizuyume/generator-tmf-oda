import { useEffect, useState } from 'react';
import { Check, ListChecks, ListTree, Play, Redo2, Undo2 } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { icon } from '../resource/render';
import type { ActionConfig } from '../resource/types';
import type { Definition } from '../fill/engine';
import type { Keeping } from './keeping';
import type { Found } from './sentences';
import { OpenList, Sign, Unkept } from './signs';
import { WORDS } from './text';

/** Tells the page how high the bar is: what sticks or scrolls below it goes by that. */
function measured(bar: HTMLElement | null) {
  if (!bar) return undefined;
  const watch = new ResizeObserver(([{ borderBoxSize: [{ blockSize }] }]) => bar.parentElement!.style.setProperty('--bd-bar', `${blockSize}px`));
  watch.observe(bar);
  return () => watch.disconnect();
}

/** What is always at hand: a step back, whether the form is kept, what it still needs, trying and publishing it. */
export default function Bar({ d, outline, keeping, faults, told, undo, redo, onFault, onTry, step, onStep }: Readonly<{
  d: Definition;
  /** Opens and closes the outline, where there is no room for it next to the form; absent: there is none. */
  outline?: { open: boolean; toggle: () => void };
  /** Absent: the form can only be looked at. */
  keeping?: Keeping;
  faults: Found[];
  /** The service has just refused the form: what it found is listed at once. */
  told: object | null;
  undo?: () => void;
  redo?: () => void;
  onFault: (found: Found) => void;
  onTry: () => void;
  /** What takes the form further: publishing it, or making a new version of it. */
  step?: ActionConfig;
  onStep: () => void;
}>) {
  const [listed, setListed] = useState(false);
  useEffect(() => { if (told) setListed(true); }, [told]);
  const waits = !!keeping && faults.length > 0;
  return (
    <div ref={measured} className="bd-bar">
      <div className="bd-bar__part">
        {outline && <button type="button" className="bd-tool bd-bar__outline" aria-label={WORDS.outline} title={WORDS.outline} aria-expanded={outline.open} onClick={outline.toggle}><ListTree size={18} aria-hidden="true" /></button>}
        {keeping && (
          <>
            <button type="button" className="bd-tool" aria-label={WORDS.undo} title={`${WORDS.undo} (Ctrl+Z)`} aria-disabled={!undo} onClick={undo}><Undo2 size={18} aria-hidden="true" /></button>
            <button type="button" className="bd-tool" aria-label={WORDS.redo} title={`${WORDS.redo} (Ctrl+Y)`} aria-disabled={!redo} onClick={redo}><Redo2 size={18} aria-hidden="true" /></button>
            <Sign keeping={keeping} />
          </>
        )}
      </div>
      <div className="bd-bar__part bd-bar__part--end">
        {keeping && (
          <div className="bd-open">
            {waits
              ? <button type="button" className="bd-open__button" aria-expanded={listed} onClick={() => setListed(!listed)}><ListChecks size={16} aria-hidden="true" />{WORDS.open(faults.length)}</button>
              : <span className="bd-sign bd-sign--good"><Check size={16} aria-hidden="true" />{WORDS.ready}</span>}
            {listed && waits && <OpenList d={d} faults={faults} onPick={(found) => { setListed(false); onFault(found); }} onClose={() => setListed(false)} />}
          </div>
        )}
        <NeuronButton variant="secondary" leadingIcon={<Play size={16} />} onClick={onTry}>{WORDS.try.title}</NeuronButton>
        {/* what is missing comes first */}
        {step && <NeuronButton variant="primary" leadingIcon={step.icon && icon(step.icon)} onClick={() => (waits ? setListed(true) : onStep())}>{step.label}</NeuronButton>}
      </div>
      {keeping && <Unkept keeping={keeping} />}
    </div>
  );
}
