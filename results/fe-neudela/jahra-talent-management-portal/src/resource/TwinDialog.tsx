import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { TEXT } from '../text';
import type { TakenField } from './useRecordForm';

// Another record already has this name: probably the same thing entered twice. The user decides;
// nothing has been saved yet.
export default function TwinDialog({ noun, taken, onSettle }: Readonly<{ noun: string; taken: TakenField[]; onSettle: (save: boolean) => void }>) {
  const text = TEXT.twin;
  return (
    <Dialog
      open={taken.length > 0}
      onClose={() => onSettle(false)}
      size="md"
      closeOnBackdrop={false}
      title={text.title(noun)}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton variant="secondary" onClick={() => onSettle(false)}>{text.back}</NeuronButton>
          <NeuronButton variant="primary" onClick={() => onSettle(true)}>{text.saveAnyway}</NeuronButton>
        </div>
      )}
    >
      {taken.map(({ field, label, twin }) => (
        <div key={field} className="fm-twin">
          <p>{text.body(label)}</p>
          <p className="fm-twin__record"><strong>{twin.value}</strong> <span className="lab-mono">{twin.id}</span></p>
        </div>
      ))}
    </Dialog>
  );
}
