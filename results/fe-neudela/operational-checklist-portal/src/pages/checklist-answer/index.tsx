import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('checklistAnswer', base);

// Jawaban: list, form and record page, from config.ts.
export default function ChecklistAnswerPage() {
  return <ResourcePage config={config} />;
}
