import { useState } from 'react';
import type { FormEvent } from 'react';
import { NeuronAlert, NeuronButton } from 'neudela';
import { useAccess } from '../service/access';
import { changePassword, givenPassword } from '../service/session';
import PasswordField from './PasswordField';
import { clock, refusalOf } from './refusal';
import { WORDS } from './text';
import { useSecondsTo } from './useSecondsTo';

const T = WORDS.password;

/** Chooses a new password. The one somebody was given need not be typed again right after signing in with it. */
export default function PasswordForm({ onSaved }: Readonly<{ onSaved?: () => void }>) {
  const { access } = useAccess();
  const shortest = access?.passwordLength ?? 10;
  const [remembered] = useState(givenPassword);
  const [current, setCurrent] = useState(remembered);
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [until, setUntil] = useState<number>();
  const wait = useSecondsTo(until);

  const wrong = {
    current: current ? undefined : T.missing,
    next: !next ? T.missing : [...next].length < shortest ? T.tooShort(shortest) : next === current ? T.same : undefined,
    again: again === next ? undefined : again ? T.differs : T.missing,
  };
  // while it is typed: too short is what everything is at first
  const shown = (key: keyof typeof wrong, touched: boolean) => (tried || touched ? wrong[key] : undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const form = e.currentTarget;
    setTried(true);
    setProblem('');
    const first = (Object.keys(wrong) as (keyof typeof wrong)[]).find((k) => wrong[k]);
    if (first) {
      form.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }
    if (busy || wait > 0) return;
    setBusy(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setAgain('');
      setTried(false);
      onSaved?.();
    } catch (err) {
      const refused = refusalOf(err, { credentials: WORDS.refused.current });
      setProblem(refused.message);
      setUntil(refused.wait);
    } finally {
      setBusy(false);
    }
  };

  const said = wait > 0 ? WORDS.refused.locked(clock(wait)) : problem;
  return (
    <form className="ss-form" onSubmit={(e) => { void submit(e); }} noValidate>
      <div role="alert">{said && <NeuronAlert variant="danger" size="sm" description={<span aria-live="off">{said}</span>} />}</div>
      <input type="text" name="login" autoComplete="username" value={access?.user?.login ?? ''} readOnly hidden />
      {!remembered && (
        <PasswordField label={access?.mustChangePassword ? T.given : T.current} name="current" value={current} onChange={setCurrent} autoComplete="current-password" error={shown('current', false)} />
      )}
      <PasswordField label={T.next} name="next" value={next} onChange={setNext} autoComplete="new-password" error={shown('next', false)} hint={T.rules(shortest)} />
      <PasswordField label={T.again} name="again" value={again} onChange={setAgain} autoComplete="new-password" error={shown('again', again.length >= next.length && again !== '')} />
      <div className="ss-form__actions">
        <NeuronButton type="submit" variant="primary" size="lg" loading={busy} disabled={busy || wait > 0}>{T.save}</NeuronButton>
      </div>
    </form>
  );
}
