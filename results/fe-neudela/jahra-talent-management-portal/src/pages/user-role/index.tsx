import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('userRole', base);

// Role pengguna: list, form and record page, from config.ts.
export default function UserRolePage() {
  return <ResourcePage config={config} />;
}
