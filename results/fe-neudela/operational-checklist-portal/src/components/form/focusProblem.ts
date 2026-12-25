/** What the cursor can be in. */
export const CONTROL = 'input:not(:disabled), textarea:not(:disabled), button:not(:disabled), [tabindex="0"]';

/** Puts the cursor in the first field on screen that has a problem. False when there is none. */
export function focusProblem(form: HTMLElement): boolean {
  let box: HTMLElement | null | undefined = [...form.querySelectorAll<HTMLElement>('[aria-invalid="true"], .neuron-helper-text--error, .fm-error')].find((mark) => mark.checkVisibility());
  // a message is next to its field, or over the entries of its list
  while (box && !box.matches(CONTROL) && !box.querySelector(CONTROL)) box = box.parentElement;
  const control = box?.matches(CONTROL) ? box : box?.querySelector<HTMLElement>(CONTROL);
  control?.focus({ preventScroll: true });
  control?.scrollIntoView({ block: 'center' }); // not under the bars at the top and the bottom
  return !!control;
}
