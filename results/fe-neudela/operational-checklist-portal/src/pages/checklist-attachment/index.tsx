import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('checklistAttachment', base);

// Foto dan file: list, form and record page, from config.ts.
export default function ChecklistAttachmentPage() {
  return <ResourcePage config={config} />;
}
