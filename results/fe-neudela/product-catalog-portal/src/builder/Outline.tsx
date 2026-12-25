import { useEffect, useRef } from 'react';
import { Eye, Plus, TriangleAlert } from 'lucide-react';
import { Grip } from './controls';
import { rulesAbout, sameSpot } from './definition';
import { keyOf, rowKeys, rowsOf } from './desk';
import type { Desk } from './desk';
import { dragRow } from './dragging';
import { KIND_ICONS } from './kinds';
import { titleOf } from './sentences';
import type { Found } from './sentences';
import { WORDS } from './text';

/** What the form is made of, at a glance: the way to any part of it. `open` = it lies over the form, where there is no room next to it. */
export default function Outline({ desk, faults, open, onAdd, onClose }: Readonly<{ desk: Desk; faults: Found[]; open: boolean; onAdd: () => void; onClose: () => void }>) {
  const { definition: d, picked, fixed } = desk;
  const rows = rowsOf(d);
  const pane = useRef<HTMLElement>(null);
  // as it opens the keyboard goes along, and anything done beside it closes it
  useEffect(() => {
    if (!open) return undefined;
    pane.current!.querySelector<HTMLElement>('.bd-row__main[tabindex="0"], .bd-add')?.focus();
    const beside = (e: MouseEvent) => { if (!(e.target as Element).closest('.bd-outline, .bd-bar__outline, [role="dialog"]')) onClose(); };
    document.addEventListener('mousedown', beside);
    return () => document.removeEventListener('mousedown', beside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return (
    <nav
      ref={pane}
      className={`bd-outline${fixed ? ' bd-outline--fixed' : ''}${open ? ' is-open' : ''}`}
      data-pane="outline"
      aria-label={WORDS.outline}
      onKeyDownCapture={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.preventDefault();
        e.stopPropagation();
        pane.current!.closest('.bd-page')!.querySelector<HTMLElement>('.bd-bar__outline')!.focus();
        onClose();
      }}
    >
      <h2 className="bd-pane__title">{WORDS.outline}</h2>
      <ul>
        {rows.map((spot, i) => {
          const field = spot.kind === 'field' ? d.fields.find((f) => f.code === spot.code)! : null;
          const Icon = field && KIND_ICONS[field.type];
          const here = sameSpot(spot, picked);
          const wrong = faults.some((x) => sameSpot(x.spot, spot));
          const name = titleOf(d, spot);
          return (
            <li key={keyOf(spot)} className={`bd-row bd-row--${spot.kind}${here ? ' is-picked' : ''}`} data-spot={keyOf(spot)} data-drop={spot.kind}>
              {!fixed && <Grip label={WORDS.grip(name)} stop={here} onDrag={(e) => dragRow(desk, spot, e)} onStep={(by) => desk.step(spot, by)} />}
              <button
                type="button"
                className="bd-row__main"
                data-part="main"
                tabIndex={here || (!picked && i === 0) ? 0 : -1}
                aria-current={here || undefined}
                onClick={(e) => {
                  desk.pick(spot, e.detail === 0 ? 'settings' : open ? 'card' : undefined);
                  onClose();
                }}
                onKeyDown={rowKeys(desk, spot, rows)}
              >
                {Icon && <Icon size={16} aria-hidden="true" />}
                <span className="bd-row__name">
                  {name}
                  {field?.required && <span className="fm-required" aria-hidden="true">{'\u00a0*'}</span>}
                  <span className="dt-sr-only">{field && `, ${WORDS.kinds[field.type].name}`}{field?.required && WORDS.mandatoryPart}</span>
                </span>
                {rulesAbout(d, spot).length > 0 && <Eye size={14} className="bd-row__mark" role="img" aria-label={WORDS.rules.title} />}
                {wrong && <TriangleAlert size={14} className="bd-row__mark bd-row__mark--wrong" role="img" aria-label={WORDS.incomplete} />}
              </button>
            </li>
          );
        })}
      </ul>
      {!fixed && (
        <div className="bd-outline__add">
          <button type="button" className="bd-add" onClick={onAdd}><Plus size={16} aria-hidden="true" />{WORDS.addQuestion}</button>
          <button type="button" className="bd-add" onClick={() => { onClose(); desk.addSection(); }}><Plus size={16} aria-hidden="true" />{WORDS.addSection}</button>
        </div>
      )}
    </nav>
  );
}
