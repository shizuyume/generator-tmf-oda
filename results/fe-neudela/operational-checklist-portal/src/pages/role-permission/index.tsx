import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('rolePermission', base);

// Matriks akses: list, form and record page, from config.ts.
export default function RolePermissionPage() {
  return <ResourcePage config={config} />;
}
