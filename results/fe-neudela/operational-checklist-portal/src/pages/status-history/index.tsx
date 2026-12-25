import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('statusHistory', base);

// Riwayat status: list, form and record page, from config.ts.
export default function StatusHistoryPage() {
  return <ResourcePage config={config} />;
}
