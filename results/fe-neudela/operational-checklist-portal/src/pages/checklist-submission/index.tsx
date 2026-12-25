import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('checklistSubmission', base);

// Pengiriman: list, form and record page, from config.ts.
export default function ChecklistSubmissionPage() {
  return <ResourcePage config={config} />;
}
