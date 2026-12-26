import { useEffect, useId, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { NeuronInput } from 'neudela';
import type { FormField, FormOption } from '../fill/engine';
import { Grip } from './controls';
import { newOption, optionsOf, putIn, withOptions } from './definition';
import type { Desk } from './desk';
import { startDrag } from './dragging';
import { WORDS } from './text';

const T = WORDS.settings;
/** Characters the service keeps of an option. */
const LONGEST = 255;

/** The options of a question, one per line. */
export default function Options({ desk, field, error }: Readonly<{ desk: Desk; field: FormField; error?: string }>) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  /** The line the cursor goes to once it is there; `grip` = its grip, which was used to move it. */
  const [wanted, setWanted] = useState<{ value: string; grip?: boolean }>();
  const { definition: d, change, settle } = desk;
  const options = optionsOf(d, field.code);
  const nameOf = (o: FormOption, i: number) => o.label.trim() || T.option(i + 1);

  useEffect(() => {
    if (wanted) list.current!.querySelector<HTMLElement>(`[data-option="${CSS.escape(wanted.value)}"] ${wanted.grip ? 'button' : 'input'}`)?.focus();
  }, [wanted]);

  const set = (next: FormOption[], as?: string) => change(withOptions(d, field.code, next), { as });
  const add = (at: number) => {
    const added = newOption(field.code);
    setWanted({ value: added.value });
    set(putIn(options, at, added));
  };
  const remove = (at: number) => {
    const beside = options[at - 1] ?? options[at + 1];
    desk.lose(withOptions(d, field.code, options.filter((_, i) => i !== at)), nameOf(options[at], at), () => { if (beside) setWanted({ value: beside.value }); });
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= options.length) return;
    setWanted({ value: options[from].value, grip: true });
    change(withOptions(d, field.code, putIn(options.filter((_, i) => i !== from), to, options[from])), { said: WORDS.moved(to + 1, options.length) });
  };

  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const goTo = (at: number) => list.current!.querySelectorAll('input')[at]?.focus();
    if (e.key === 'Enter') {
      // the next one may be there already, and empty
      if (options[i + 1] && !options[i + 1].label.trim()) goTo(i + 1);
      else if (options[i].label.trim()) add(i + 1);
    } else if (e.key === 'Backspace' && !options[i].label && options.length > 1) remove(i);
    else if (e.key === 'ArrowDown') goTo(i + 1);
    else if (e.key === 'ArrowUp') goTo(i - 1);
    else return;
    e.preventDefault();
  };
  /** A list from somewhere else: every line is an option. */
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, i: number) => {
    const lines = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
    if (lines.length < 2) return;
    e.preventDefault();
    const { value, selectionStart, selectionEnd } = e.currentTarget;
    const first = `${value.slice(0, selectionStart!)}${lines[0]}${value.slice(selectionEnd!)}`;
    const added = lines.slice(1).map((label) => newOption(field.code, label.slice(0, LONGEST)));
    setWanted({ value: added.at(-1)!.value });
    // the empty ones after it were waiting for this
    const after = options.slice(i + 1).filter((o) => o.label.trim());
    set([...options.slice(0, i), { ...options[i], label: first.slice(0, LONGEST) }, ...added, ...after]);
  };

  return (
    <fieldset className="bd-options" aria-describedby={`${id}-help`}>
      <legend className="neuron-label">{T.options}</legend>
      <ul ref={list}>
        {options.map((o, i) => (
          <li key={o.value} className="bd-option" data-option={o.value}>
            <Grip
              label={T.moveOption(nameOf(o, i))}
              stop
              onDrag={(e) => startDrag(e, { pane: list.current!, row: e.currentTarget.closest('li')!, rows: [...list.current!.children] as HTMLElement[], drop: (above) => move(i, above) })}
              onStep={(by) => move(i, i + by)}
            />
            <NeuronInput
              aria-label={T.option(i + 1)}
              data-setting={i === 0 ? 'options' : undefined}
              placeholder={T.option(i + 1)}
              maxLength={LONGEST}
              autoComplete="off"
              value={o.label}
              onChange={(e) => set(options.map((x) => (x === o ? { ...o, label: e.target.value } : x)), `option ${o.value}`)}
              onBlur={() => settle(o.value)}
              onKeyDown={(e) => onKeyDown(e, i)}
              onPaste={(e) => onPaste(e, i)}
            />
            <button type="button" className="bd-tool" aria-label={T.removeOption(nameOf(o, i))} title={T.removeOption(nameOf(o, i))} onClick={() => remove(i)}><X size={16} aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
      <button type="button" className="bd-add" onClick={() => add(options.length)}><Plus size={16} aria-hidden="true" />{T.addOption}</button>
      <p id={`${id}-help`} className={`neuron-helper-text${error ? ' neuron-helper-text--error' : ''}`}>{error ?? T.optionsHelp}</p>
    </fieldset>
  );
}
