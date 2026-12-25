import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('checklist', base);

// Checklist: list, form and record page, from config.ts.
export default function ChecklistPage() {
  return <ResourcePage config={config} />;
}
