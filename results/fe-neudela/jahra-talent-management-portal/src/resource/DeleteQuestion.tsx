import { Trash2 } from 'lucide-react';
import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { TEXT } from '../text';
import type { ListConfig } from './types';

/** Asked before a record is deleted. Custom footer: NeuronModal's default footer always renders a primary confirm. */
export default function DeleteQuestion({ config, name, open, busy, onClose, onConfirm }: Readonly<{
  config: NonNullable<ListConfig['delete']>;
  /** What the record is called. */
  name?: string;
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}>) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      variant="danger"
      size="md"
      icon={<Trash2 size={20} />}
      title={config.title}
      description={<><strong className={config.strongClassName}>{name}</strong> {config.text}</>}
      footer={
        <div className="lab-modal-actions">
          <NeuronButton variant="secondary" onClick={onClose} disabled={busy}>{TEXT.form.cancel}</NeuronButton>
          <NeuronButton variant="danger" onClick={onConfirm} loading={busy}>{config.confirmLabel}</NeuronButton>
        </div>
      }
    />
  );
}
