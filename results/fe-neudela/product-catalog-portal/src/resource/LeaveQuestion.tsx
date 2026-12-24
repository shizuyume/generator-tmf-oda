import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { TEXT } from '../text';
import type { Question } from './place';

/** Asked before a form with unsaved changes is left, whichever way it is left. */
export default function LeaveQuestion({ question }: Readonly<{ question: Question | null }>) {
  return (
    <Dialog
      open={!!question}
      onClose={() => question?.stay()}
      size="md"
      showCloseButton={false}
      title={TEXT.leave.title}
      description={TEXT.leave.body}
      footer={
        <div className="lab-modal-actions">
          <NeuronButton variant="secondary" onClick={() => question?.stay()}>{TEXT.leave.stay}</NeuronButton>
          <NeuronButton variant="danger" onClick={() => question?.leave()}>{TEXT.leave.leave}</NeuronButton>
        </div>
      }
    />
  );
}
