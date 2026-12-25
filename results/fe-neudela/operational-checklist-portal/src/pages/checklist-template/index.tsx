import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('checklistTemplate', base);

// Template checklist: list, form and record page, from config.ts.
export default function ChecklistTemplatePage() {
  return <ResourcePage config={config} />;
}
