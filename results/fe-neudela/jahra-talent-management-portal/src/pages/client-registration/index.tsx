import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('clientRegistration', base);

// Registrasi klien: list, form and record page, from config.ts.
export default function ClientRegistrationPage() {
  return <ResourcePage config={config} />;
}
