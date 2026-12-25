import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { WORDS } from './text';
import './fill.css';

/** In the body of the page: what is around a question would take over how a dialog looks, and where it is. */
export const onTop = (dialog: ReactNode) => createPortal(dialog, document.body);

interface Props {
  open: boolean;
  title: string;
  body?: ReactNode;
  /** What is done, and how to leave it. */
  go: string;
  stay?: string;
  danger?: boolean;
  busy?: boolean;
  onGo: () => void;
  onClose: () => void;
  children?: ReactNode;
}

/** A question before something is done. On a phone it comes from below, where the thumb is. */
export default function Ask({ open, title, body, go, stay = WORDS.back, danger = false, busy = false, onGo, onClose, children }: Readonly<Props>) {
  return onTop(
    <Dialog
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      size="lg"
      className="fi-ask"
      showCloseButton={false}
      title={title}
      description={body}
      footer={(
        <div className="fi-ask__actions">
          <NeuronButton type="button" variant="secondary" size="xl" disabled={busy} onClick={onClose}>{stay}</NeuronButton>
          <NeuronButton type="button" variant={danger ? 'danger' : 'primary'} size="xl" loading={busy} onClick={onGo}>{go}</NeuronButton>
        </div>
      )}
    >
      {children}
    </Dialog>,
  );
}
