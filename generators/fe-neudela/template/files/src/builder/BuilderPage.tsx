import type { ToastSeverity } from '../components/Toast';
import type { ResourceConfig } from '../resource/types';

export interface BuilderPageProps {
  config: ResourceConfig;
  id: string;
  onClose: () => void;
  onMessage: (message: string, severity?: ToastSeverity) => void;
}

/** A form is put together: its sections, the fields in them, and when each is shown. */
export default function BuilderPage({ id }: Readonly<BuilderPageProps>) {
  return <div className="lab-page">{id}</div>;
}
