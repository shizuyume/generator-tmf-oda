import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('request', base);

// Pengajuan: list, form and record page, from config.ts.
export default function RequestPage() {
  return <ResourcePage config={config} />;
}
