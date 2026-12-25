import type { Answer, Answers, Definition, FormProblem } from './engine';
import type { FillFile } from './types';

export interface FormViewProps {
  definition: Definition;
  answers: Answers;
  files: Record<string, FillFile[]>;
  /** The section that is on screen; absent = all of them, one below the other. */
  section?: string;
  /** What is wrong, said at the questions. */
  problems?: FormProblem[];
  readOnly?: boolean;
  onAnswer: (code: string, value: Answer | null) => void;
  /** Rejects with what to tell the user (an ApiError, or any Error) when the file is not taken. */
  onAddFile: (code: string, file: Blob, name: string) => Promise<void>;
  onRemoveFile: (code: string, id: string) => Promise<void>;
}

/** The questions of a form as somebody sees them who answers. It keeps nothing itself: the screen around it saves, or does not. */
export function FormView({ definition }: Readonly<FormViewProps>) {
  return <div className="lab-page">{definition.fields.length}</div>;
}
