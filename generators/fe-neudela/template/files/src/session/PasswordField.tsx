import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import TextField from './TextField';
import { WORDS } from './text';

/** A password that can be looked at, and says when the letters are not what one thinks. */
export default function PasswordField({ hint, ...field }: Readonly<{
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  error?: string;
  hint?: string;
  autoFocus?: boolean;
}>) {
  const [open, setOpen] = useState(false);
  const [capital, setCapital] = useState(false);
  const watch = (e: KeyboardEvent<HTMLInputElement>) => setCapital(e.getModifierState('CapsLock'));
  return (
    <TextField {...field} type={open ? 'text' : 'password'} hint={capital ? WORDS.signIn.capsLock : hint} onKeyDown={watch} onKeyUp={watch} onBlur={() => setCapital(false)}>
      <button type="button" className="ss-eye" aria-pressed={open} aria-label={WORDS.signIn.show} title={open ? WORDS.signIn.hide : WORDS.signIn.show} onClick={() => setOpen(!open)}>
        {open ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </TextField>
  );
}
