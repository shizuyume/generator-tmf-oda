import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('templateAssignment', base);

// Jadwal template: list, form and record page, from config.ts.
export default function TemplateAssignmentPage() {
  return <ResourcePage config={config} />;
}
