import { useEffect, useState } from 'react';
import { LogIn } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { askAccess, useAccess } from '../service/access';
import { TEXT } from '../text';
import Dialog from './Dialog';

/**
 * The user has been signed out while the app was open. Signing in happens in another tab, so what is
 * typed into a form here is still there afterwards; coming back to this tab is enough to go on.
 */
export default function SessionDialog() {
  const { ended } = useAccess();
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    setChecked(false);
    if (!ended) return undefined;
    const back = () => { void askAccess(); };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [ended]);

  return (
    <Dialog
      open={ended}
      onClose={() => {}}
      closeOnEscape={false}
      closeOnBackdrop={false}
      showCloseButton={false}
      size="md"
      icon={<LogIn size={20} />}
      title={TEXT.session.title}
      description={checked ? TEXT.session.still : TEXT.session.body}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton variant="secondary" onClick={() => { void askAccess().then(() => setChecked(true)); }}>{TEXT.session.goOn}</NeuronButton>
          <NeuronButton variant="primary" onClick={() => window.open(import.meta.env.BASE_URL, '_blank')}>{TEXT.session.signIn}</NeuronButton>
        </div>
      )}
    />
  );
}
