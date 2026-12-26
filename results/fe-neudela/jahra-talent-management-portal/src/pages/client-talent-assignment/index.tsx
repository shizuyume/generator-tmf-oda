import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('clientTalentAssignment', base);

// Penugasan talenta: list, form and record page, from config.ts.
export default function ClientTalentAssignmentPage() {
  return <ResourcePage config={config} />;
}
