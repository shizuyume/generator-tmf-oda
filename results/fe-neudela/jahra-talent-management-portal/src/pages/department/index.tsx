import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('department', base);

// Departemen: list, form and record page, from config.ts.
export default function DepartmentPage() {
  return <ResourcePage config={config} />;
}
