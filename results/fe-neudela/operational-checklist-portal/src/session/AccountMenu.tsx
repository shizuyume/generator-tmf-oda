import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { LogOut, Moon, UserRound } from 'lucide-react';
import { NeuronAvatar } from 'neudela';
import { useNavigate } from 'react-router';
import { useAccess } from '../service/access';
import { WORDS } from './text';

/** Who is signed in, at the top right: their profile, the look of the app, and the way out. */
export default function AccountMenu({ dark, onDark }: Readonly<{ dark: boolean; onDark: (dark: boolean) => void }>) {
  const { access, name = '' } = useAccess();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = () => [...box.current!.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')];

  useEffect(() => {
    if (!open) return undefined;
    items()[0]?.focus();
    const outside = (e: PointerEvent) => { if (!box.current!.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const close = () => { setOpen(false); button.current?.focus(); };
  const onKey = (e: KeyboardEvent) => {
    if (!open) return;
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
    if (e.key === 'Escape') close();
    else if (e.key === 'Tab') setOpen(false);
    else if (to !== undefined) all.at(to % all.length)?.focus();
    else return;
    if (e.key !== 'Tab') e.preventDefault();
  };
  const go = (path: string) => { setOpen(false); navigate(path); };

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- keys of the menu inside
    <div ref={box} className="ss-account" onKeyDown={onKey}>
      <button ref={button} type="button" className="ss-account__button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={WORDS.account.menu(name)} onClick={() => setOpen(!open)}>
        <NeuronAvatar size="sm" src={access?.user?.photo} name={name} alt="" />
        <span className="ss-account__name">{name}</span>
      </button>
      {open && (
        <div id={id} role="menu" aria-label={WORDS.account.menu(name)} className="ss-menu">
          <div className="ss-menu__who" role="presentation">
            <strong>{name}</strong>
            <span>{access?.user?.login}</span>
            {!!access?.roles?.length && <span>{access.roles.join(', ')}</span>}
          </div>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => go('/profile')}><UserRound size={16} aria-hidden="true" />{WORDS.account.profile}</button>
          <button type="button" role="menuitemcheckbox" aria-checked={dark} tabIndex={-1} onClick={() => onDark(!dark)}>
            <Moon size={16} aria-hidden="true" />{WORDS.account.dark}<span className="ss-menu__state" aria-hidden="true">{dark ? '✓' : ''}</span>
          </button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => go('/sign-out')}><LogOut size={16} aria-hidden="true" />{WORDS.account.signOut}</button>
        </div>
      )}
    </div>
  );
}
