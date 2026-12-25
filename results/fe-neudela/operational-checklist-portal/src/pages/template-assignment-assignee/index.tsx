import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('templateAssignmentAssignee', base);

// Petugas jadwal: list, form and record page, from config.ts.
export default function TemplateAssignmentAssigneePage() {
  return <ResourcePage config={config} />;
}
