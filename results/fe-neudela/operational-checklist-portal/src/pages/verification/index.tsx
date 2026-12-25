import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('verification', base);

// Hasil pemeriksaan: list, form and record page, from config.ts.
export default function VerificationPage() {
  return <ResourcePage config={config} />;
}
