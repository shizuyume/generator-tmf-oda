import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('clientCompany', base);

// Perusahaan klien: list, form and record page, from config.ts.
export default function ClientCompanyPage() {
  return <ResourcePage config={config} />;
}
