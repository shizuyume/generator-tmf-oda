import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('requestHistory', base);

// Riwayat status pengajuan: list, form and record page, from config.ts.
export default function RequestHistoryPage() {
  return <ResourcePage config={config} />;
}
