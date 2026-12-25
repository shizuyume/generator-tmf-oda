import { useEffect } from 'react';
import { Link } from 'react-router';
import PageTitle from '../components/PageTitle';
import { signOut } from '../service/session';
import { WORDS } from './text';

/** Leads out of the app. A page of its own, so that a form with unsaved changes is asked about first. */
export function SignOutPage() {
  useEffect(() => { void signOut(); }, []);
  return <p className="lab-muted" role="status">{WORDS.account.signingOut}</p>;
}

/** Somebody without a role: there is nothing here for them yet. */
export function NoAccessPage() {
  return (
    <div className="lab-page">
      <header>
        <PageTitle className="lab-page__title">{WORDS.noAccess.title}</PageTitle>
        <p className="lab-page__subtitle">{WORDS.noAccess.body}</p>
      </header>
    </div>
  );
}

/** A page opened by its address, without the right to it. */
export function DeniedPage() {
  return (
    <div className="lab-page">
      <header>
        <PageTitle className="lab-page__title">{WORDS.denied.title}</PageTitle>
        <p className="lab-page__subtitle">{WORDS.denied.body}</p>
      </header>
      <p><Link className="dt-link lab-back-home" to="/">{WORDS.denied.home}</Link></p>
    </div>
  );
}
