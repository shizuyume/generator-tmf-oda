import { useEffect, useState } from 'react';
import { Clock, LogIn } from 'lucide-react';
import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { askAccess, beginAnew, useAccess } from '../service/access';
import { contact } from '../service/api';
import { tellSeen } from '../service/session';
import SignInForm from './SignInForm';
import { clock } from './refusal';
import { WORDS } from './text';
import { useSecondsTo } from './useSecondsTo';

/** So long before the end the user is asked. */
const WARN_MS = 120_000;
/** Somebody who is at work is not signed out: the service hears of them this often. */
const TELL_MS = 60_000;

/**
 * The end of a session. Whoever does something in the app keeps it; whoever does not is asked in time.
 * Once it is over, the same person can go on where they were: nothing on the page is lost.
 */
export default function SessionEnd() {
  const { access, ended } = useAccess();
  const [over, setOver] = useState<number>();
  const left = useSecondsTo(over);
  const lasts = (access?.expiresIn ?? 0) * 1000;
  const running = !!lasts && !ended;

  useEffect(() => {
    if (!running) {
      setOver(undefined);
      return undefined;
    }
    let told = 0;
    const active = () => {
      if (Date.now() - contact.at < TELL_MS || over) return;
      if (Date.now() - told < TELL_MS) return;
      told = Date.now();
      void askAccess().then(tellSeen);
    };
    const look = () => {
      const end = contact.at + lasts;
      setOver(end - Date.now() <= WARN_MS ? end : undefined);
    };
    const timer = setInterval(look, 5_000);
    for (const what of ['pointerdown', 'keydown'] as const) window.addEventListener(what, active, { passive: true });
    return () => {
      clearInterval(timer);
      for (const what of ['pointerdown', 'keydown'] as const) window.removeEventListener(what, active);
    };
  }, [running, lasts, over]);

  // the service says itself that it is over: the user may have been at work in another tab
  const done = over !== undefined && left === 0;
  useEffect(() => { if (done) void askAccess().then(() => setOver(undefined)); }, [done]);

  const quiet = { onClose: () => {}, closeOnEscape: false, closeOnBackdrop: false, showCloseButton: false, size: 'md' as const };
  if (ended) {
    return (
      <Dialog {...quiet} open icon={<LogIn size={20} />} title={WORDS.ended.title} description={WORDS.ended.body(access?.name ?? '')}>
        <SignInForm who={access?.user?.login} submitLabel={WORDS.ended.goOn}>
          <NeuronButton variant="text" onClick={beginAnew}>{WORDS.ended.other}</NeuronButton>
        </SignInForm>
      </Dialog>
    );
  }
  return (
    <Dialog
      {...quiet}
      open={over !== undefined && left > 0}
      icon={<Clock size={20} />}
      title={WORDS.ending.title}
      description={WORDS.ending.body(clock(left))}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton variant="primary" onClick={() => { void askAccess().then(() => { setOver(undefined); tellSeen(); }); }}>{WORDS.ending.stay}</NeuronButton>
        </div>
      )}
    />
  );
}
