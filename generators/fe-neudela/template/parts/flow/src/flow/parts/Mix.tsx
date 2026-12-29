import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { calledAt, sourcesFor } from '../sources';
import type { Here } from '../sources';
import { textWords } from '../say';
import { resolve } from '../rules.mjs';
import { shown } from '../say';
import { SCREEN } from '../words';
import { Pop, useFilling } from './filling';
import { SourceList } from './SourceList';

// Words with data between them: `Pesanan [Pelanggan]`, kept as `Pesanan {start.customer}`. The data is a little plate
// one can only put in or take out as a whole; nobody sees the way to it.

const PLATE = /\{([^{}]+)\}/g;

/** What is written in the field, as it is kept. */
function readFrom(box: HTMLElement): string {
  let out = '';
  for (const node of box.childNodes) {
    if (node instanceof HTMLElement && node.dataset.path) out += `{${node.dataset.path}}`;
    else if (node instanceof HTMLElement && node.tagName === 'BR') out += '\n';
    else out += node instanceof HTMLElement ? readFrom(node) : (node.textContent ?? '').replace(/[{}\u200b]/g, '');
  }
  return out;
}

export default function Mix({ label, labelledBy, value, here, disabled, empty, onChange }: Readonly<{ label: string; labelledBy?: string; value: string; here: Here; disabled?: boolean; empty?: boolean; onChange: (text: string) => void }>) {
  const { sample } = useFilling();
  const box = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  /** Where the cursor was, for what is put in from elsewhere. */
  const at = useRef<Range | null>(null);

  const plate = (path: string) => Object.assign(document.createElement('span'), { contentEditable: 'false', textContent: calledAt(here, path)?.name ?? '…', className: 'fw-mix__data' });
  const fill = (el: HTMLElement, text: string) => {
    el.replaceChildren();
    let last = 0;
    for (const m of text.matchAll(PLATE)) {
      if (m.index > last) el.append(text.slice(last, m.index));
      const p = plate(m[1]);
      p.dataset.path = m[1];
      el.append(p);
      last = m.index + m[0].length;
    }
    if (last < text.length) el.append(text.slice(last));
    // a cursor cannot stand after a plate that is the last thing there is
    if (el.lastChild instanceof HTMLElement) el.append('\u200b');
  };
  // from outside: another step, or one step back
  useEffect(() => {
    if (box.current && readFrom(box.current) !== value) fill(box.current, value);
    // the plates only change with the text
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const remember = () => {
    const s = window.getSelection();
    if (s?.rangeCount && box.current?.contains(s.anchorNode)) at.current = s.getRangeAt(0).cloneRange();
  };
  const tell = () => { if (box.current) onChange(readFrom(box.current).replace(/\n+$/, '')); };
  const put = (path: string) => {
    const el = box.current!;
    const p = plate(path);
    p.dataset.path = path;
    const range = at.current && el.contains(at.current.commonAncestorContainer) ? at.current : null;
    if (range) { range.deleteContents(); range.insertNode(p); } else el.append(p);
    const after = document.createTextNode('\u200b');
    p.after(after);
    el.focus();
    const s = window.getSelection();
    s?.collapse(after, 1);
    tell();
    setAdding(false);
  };
  const words = value && sample ? textWords(here, value, (path, name) => shown(resolve(sample.data, path)[0]) || name) : '';

  return (
    <>
      <div
        ref={box}
        className={`fw-mix${empty && !value.trim() ? ' is-empty' : ''}`}
        role="textbox"
        tabIndex={0}
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        aria-multiline="false"
        contentEditable={!disabled}
        suppressContentEditableWarning
        spellCheck={false}
        onInput={tell}
        onBlur={remember}
        onKeyUp={remember}
        onMouseUp={remember}
        onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault(); else if (e.key === '{' && !disabled) { e.preventDefault(); remember(); setAdding(true); } }}
        onPaste={(e: ClipboardEvent) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' ')); }}
      />
      {!disabled && <button ref={add} type="button" className="fw-add" aria-expanded={adding} onMouseDown={(e) => e.preventDefault()} onClick={() => { remember(); setAdding(!adding); }}><Plus size={16} aria-hidden="true" />{SCREEN.step.insert}</button>}
      {words && value.includes('{') && <small className="fw-eg">{SCREEN.step.becomes(words)}</small>}
      {adding && (
        <Pop title={SCREEN.step.insert} opener={add} onClose={() => setAdding(false)}>
          <SourceList groups={sourcesFor(here, 'words')} onPick={(s) => put(s.path)} />
        </Pop>
      )}
    </>
  );
}
