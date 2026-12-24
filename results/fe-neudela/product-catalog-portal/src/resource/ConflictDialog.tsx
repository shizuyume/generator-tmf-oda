import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { TEXT } from '../text';
import { attributeLabel } from './payload';
import { summarize } from './summarize';
import type { FormConfig } from './types';
import type { Conflict } from './useRecordForm';

// Two people edited the same record: both versions of the attributes in question, side by side,
// and who wins. Nothing has been saved yet.
export default function ConflictDialog({
  form,
  conflict,
  onSettle,
}: Readonly<{ form: FormConfig; conflict: Conflict | null; onSettle: (keep: 'mine' | 'theirs' | 'back') => void }>) {
  const text = TEXT.conflict;
  return (
    <Dialog
      open={!!conflict}
      onClose={() => onSettle('back')}
      size="lg"
      className="fm-conflict"
      closeOnBackdrop={false}
      title={text.title}
      description={text.body}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton variant="text" onClick={() => onSettle('back')}>{text.back}</NeuronButton>
          <NeuronButton variant="secondary" onClick={() => onSettle('theirs')}>{text.keepTheirs}</NeuronButton>
          <NeuronButton variant="primary" onClick={() => onSettle('mine')}>{text.keepMine}</NeuronButton>
        </div>
      )}
    >
      {conflict && (
        <div className="fm-conflict__scroll">
          <table className="fm-conflict__table">
            <thead>
              <tr><td /><th scope="col">{text.yours}</th><th scope="col">{text.theirs}</th></tr>
            </thead>
            <tbody>
              {conflict.changed.map((key) => (
                <tr key={key}>
                  <th scope="row">{attributeLabel(form, key)}</th>
                  <td>{summarize(conflict.patch[key]) || <span className="fm-hint">{text.empty}</span>}</td>
                  <td>{summarize(conflict.latest[key]) || <span className="fm-hint">{text.empty}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
