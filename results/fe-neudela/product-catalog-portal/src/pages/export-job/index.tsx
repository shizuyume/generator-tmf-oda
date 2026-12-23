import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('exportJob', base);

// TMF620 ExportJob: list, create dialog and record page, from config.ts.
export default function ExportJobPage() {
  return <ResourcePage config={config} />;
}
