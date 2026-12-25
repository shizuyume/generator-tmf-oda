import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('permission', base);

// Fitur: list, form and record page, from config.ts.
export default function PermissionPage() {
  return <ResourcePage config={config} />;
}
