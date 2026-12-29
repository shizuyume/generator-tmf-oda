import { useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { Arrangement } from './arrange';
import { Offers } from './Chooser';
import type { OfferGroup } from './Chooser';
import { reading } from './compare';
import { Tile, Tool } from './parts/bits';
import { subWords, titleOf } from './say';
import type { Ctx } from './say';
import { SCREEN } from './words';

/** Leads to a step by its name: for a flow that does not fit on the screen. */
export default function Find({ ctx, p, onPick }: Readonly<{ ctx: Ctx; p: Arrangement; onPick: (id: string) => void }>) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const close = () => { setOpen(false); box.current?.querySelector('button')?.focus(); };
  const groups = useMemo((): OfferGroup[] => {
    if (!open) return [];
    const steps = ctx.graph.document.steps.filter((s) => s.type !== 'end');
    // as they are read; those behind a way that is not shown come last
    const order = new Map(reading(p).map((id, i) => [id, i]));
    return [{
      title: SCREEN.steps,
      all: [...steps].sort((a, b) => (order.get(a.id) ?? steps.length) - (order.get(b.id) ?? steps.length)).map((s) => ({
        key: s.id, title: titleOf(s), hint: subWords(ctx, s), sign: <Tile ctx={ctx} step={s} size={16} />, words: `${titleOf(s)} ${subWords(ctx, s)}`, act: () => { setOpen(false); onPick(s.id); },
      })),
    }];
  }, [open, ctx, p, onPick]);
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <span ref={box} className="fw-menu fw-seekat" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <Tool icon={Search} label={SCREEN.find} aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && <div className="fw-menu__list fw-seek"><Offers groups={groups} search={SCREEN.find} none={SCREEN.findNone} onLeave={close} /></div>}
    </span>
  );
}
