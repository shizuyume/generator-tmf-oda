import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('templateAssignmentTarget', base);

// Lokasi jadwal: list, form and record page, from config.ts.
export default function TemplateAssignmentTargetPage() {
  return <ResourcePage config={config} />;
}
