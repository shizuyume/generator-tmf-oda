import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { NeuronAlert, NeuronButton } from 'neudela';
import { signIn } from '../service/session';
import PasswordField from './PasswordField';
import TextField from './TextField';
import { clock, refusalOf } from './refusal';
import { WORDS } from './text';
import { useSecondsTo } from './useSecondsTo';

/** Login and password. `who`: somebody who was signed in and only has to give the password again. */
export default function SignInForm({ who, submitLabel = WORDS.signIn.submit, children }: Readonly<{ who?: string; submitLabel?: string; children?: ReactNode }>) {
  const [login, setLogin] = useState(who ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [until, setUntil] = useState<number>();
  const wait = useSecondsTo(until);
  const form = useRef<HTMLFormElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || wait > 0) return;
    if (!login.trim() || !password) {
      setProblem(WORDS.signIn.fillIn);
      form.current!.querySelector<HTMLInputElement>(login.trim() ? '[name="password"]' : '[name="login"]')?.focus();
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      await signIn(login.trim(), password); // what is shown next is up to Gate
    } catch (err) {
      const refused = refusalOf(err);
      setProblem(refused.message);
      setUntil(refused.wait);
      setPassword('');
      form.current!.querySelector<HTMLInputElement>('[name="password"]')?.focus();
    } finally {
      setBusy(false);
    }
  };

  const said = wait > 0 ? WORDS.refused.locked(clock(wait)) : problem;
  return (
    <form ref={form} className="ss-form" onSubmit={(e) => { void submit(e); }} noValidate>
      {/* read out once, not at every second of the countdown */}
      <div role="alert">{said && <NeuronAlert variant="danger" size="sm" description={<span aria-live="off">{said}</span>} />}</div>
      {who
        ? <input type="text" name="login" autoComplete="username" value={who} readOnly hidden />
        : <TextField label={WORDS.signIn.login} name="login" value={login} onChange={setLogin} autoComplete="username" />}
      <PasswordField label={WORDS.signIn.password} name="password" value={password} onChange={setPassword} autoComplete="current-password" autoFocus={!!who} />
      <div className="ss-form__actions">
        <NeuronButton type="submit" variant="primary" size="lg" loading={busy} disabled={busy || wait > 0}>{submitLabel}</NeuronButton>
        {children}
      </div>
      {!who && <p className="lab-muted">{WORDS.signIn.forgotten}</p>}
    </form>
  );
}
