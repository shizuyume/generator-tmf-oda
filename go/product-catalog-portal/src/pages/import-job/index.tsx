import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('importJob', base);

// TMF620 ImportJob: list, create dialog and record page, from config.ts.
export default function ImportJobPage() {
  return <ResourcePage config={config} />;
}
