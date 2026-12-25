import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('operationalDomain', base);

// Bidang operasional: list, form and record page, from config.ts.
export default function OperationalDomainPage() {
  return <ResourcePage config={config} />;
}
