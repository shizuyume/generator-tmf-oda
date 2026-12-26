import type { Run, RunStep } from './types';

export function RunPicture(_: Readonly<{ run: Run; picked?: string; onPick?: (step: string) => void; say?: (step: RunStep) => string | undefined }>) {
  return <div className="fw-page" />;
}
