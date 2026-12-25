import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import type { ComponentProps } from 'react';
import { NeuronModal } from 'neudela';
import { TEXT } from '../text';

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/** Dialogs that are open, the one on top last. */
const stack: HTMLElement[] = [];

/** Tab goes round inside the dialog on top. */
function keepInside(e: KeyboardEvent) {
  const panel = stack.at(-1);
  if (e.key !== 'Tab' || !panel) return;
  const stops = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((s) => s.checkVisibility());
  const [first, last] = [stops[0] ?? panel, stops.at(-1) ?? panel];
  const at = document.activeElement;
  const outside = !panel.contains(at);
  if (e.shiftKey ? at === first || at === panel || outside : at === last || outside) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

// NEUDELA GAPS: NeuronModal lets the keyboard walk out into the page behind it, forgets where the focus
// came from, closes every open dialog on one Escape, and gives every title the same id, so that a
// second dialog is read out by the name of the first. Here the keyboard stays inside, the focus goes
// back, only the dialog on top hears Escape, each has its own title, and the ✕ speaks the language of
// the app.
export default function Dialog({ closeOnEscape = true, onClose, ...modal }: ComponentProps<typeof NeuronModal>) {
  const { open } = modal;
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  const opener = useRef<HTMLElement | null>(null);

  // before the dialog takes the focus
  useLayoutEffect(() => { if (open) opener.current = document.activeElement as HTMLElement | null; }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const own = [...document.querySelectorAll<HTMLElement>('.neuron-modal')].at(-1)!;
    const title = own.querySelector('.neuron-modal__title');
    if (title) {
      title.id = titleId;
      own.setAttribute('aria-labelledby', titleId);
    }
    own.querySelector('.neuron-modal__close')?.setAttribute('aria-label', TEXT.dialog.close);
    if (stack.length === 0) document.addEventListener('keydown', keepInside);
    stack.push(own);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && closeOnEscape && stack.at(-1) === own) {
        e.preventDefault(); // the ones below do not hear it once this one is gone
        close.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(own), 1);
      if (stack.length === 0) document.removeEventListener('keydown', keepInside);
      else document.body.style.overflow = 'hidden'; // neudela lets the page scroll again too early
      // opened by an address, or by something that is gone: on from the top of the page
      const from = opener.current?.isConnected && opener.current !== document.body ? opener.current : document.querySelector<HTMLElement>('.lab-title');
      from?.focus({ preventScroll: true });
    };
  }, [open, closeOnEscape, titleId]);

  return <NeuronModal {...modal} onClose={onClose} closeOnEscape={false} />;
}
