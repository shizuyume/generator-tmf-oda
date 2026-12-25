import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('appConfiguration', base);

// Konfigurasi aplikasi: list, form and record page, from config.ts.
export default function AppConfigurationPage() {
  return <ResourcePage config={config} />;
}
