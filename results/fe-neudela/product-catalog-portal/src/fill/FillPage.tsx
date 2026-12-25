import type { ToastSeverity } from '../components/Toast';
import type { ResourceConfig } from '../resource/types';

export interface FillPageProps {
  config: ResourceConfig;
  id: string;
  onClose: () => void;
  onMessage: (message: string, severity?: ToastSeverity) => void;
}

/** Work to do: the form made from the record, filled in section by section. */
export default function FillPage({ id }: Readonly<FillPageProps>) {
  return <div className="lab-page">{id}</div>;
}
