import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('userAccessMapping', base);

// Akses pengguna: list, form and record page, from config.ts.
export default function UserAccessMappingPage() {
  return <ResourcePage config={config} />;
}
