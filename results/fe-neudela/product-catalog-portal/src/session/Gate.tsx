import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { NeuronButton } from 'neudela';
import { BRAND } from '../app/shell';
import { useAccess } from '../service/access';
import { begin, isLeaving, signOut } from '../service/session';
import PasswordForm from './PasswordForm';
import SignInForm from './SignInForm';
import { WORDS } from './text';
import './session.css';

/** A page before the app: the brand, and one thing to do. */
function Threshold({ title, body, children }: Readonly<{ title: string; body?: string; children: ReactNode }>) {
  useEffect(() => { document.title = `${title} · ${BRAND.title}`; }, [title]);
  return (
    <main className="ss-page">
      <section className="ss-card">
        <div className="ss-brand">
          <span className="lab-topbar__logo" aria-hidden="true">{BRAND.logoLetter}</span>
          <div>
            <div className="lab-topbar__title">{BRAND.title}</div>
            <div className="lab-topbar__caption">{BRAND.caption}</div>
          </div>
        </div>
        <h1 className="ss-title">{title}</h1>
        {body && <p className="ss-body">{body}</p>}
        {children}
      </section>
    </main>
  );
}

/**
 * Lets people into the app who have signed in, with a password of their own. The address stays while
 * they do, so the page somebody asked for is the one that opens.
 */
export default function Gate({ children }: Readonly<{ children: ReactNode }>) {
  const { known, signedOut, access } = useAccess();
  useEffect(() => { void begin(); }, []);

  if (signedOut) return <Threshold title={WORDS.signIn.title} body={isLeaving() ? WORDS.signIn.leaving : undefined}><SignInForm /></Threshold>;
  if (!known) return <div className="ss-waiting" role="status" aria-label={BRAND.title}><span className="lab-topbar__logo" aria-hidden="true">{BRAND.logoLetter}</span></div>;
  if (access?.mustChangePassword) {
    return (
      <Threshold title={WORDS.password.title} body={WORDS.password.body}>
        <PasswordForm />
        <NeuronButton variant="text" size="sm" onClick={() => { void signOut(); }}>{WORDS.account.signOut}</NeuronButton>
      </Threshold>
    );
  }
  return children;
}
