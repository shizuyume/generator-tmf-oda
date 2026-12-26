import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('roleMenuPermission', base);

// Hak akses menu: list, form and record page, from config.ts.
export default function RoleMenuPermissionPage() {
  return <ResourcePage config={config} />;
}
