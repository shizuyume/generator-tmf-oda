import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('templateVersion', base);

// Versi template: list, form and record page, from config.ts.
export default function TemplateVersionPage() {
  return <ResourcePage config={config} />;
}
