import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('role', base);

// Role: list, form and record page, from config.ts.
export default function RolePage() {
  return <ResourcePage config={config} />;
}
