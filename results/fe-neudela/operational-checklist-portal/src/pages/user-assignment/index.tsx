import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('userAssignment', base);

// Penempatan kerja: list, form and record page, from config.ts.
export default function UserAssignmentPage() {
  return <ResourcePage config={config} />;
}
