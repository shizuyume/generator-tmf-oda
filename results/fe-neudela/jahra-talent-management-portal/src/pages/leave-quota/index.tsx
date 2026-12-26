import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('leaveQuota', base);

// Kuota cuti: list, form and record page, from config.ts.
export default function LeaveQuotaPage() {
  return <ResourcePage config={config} />;
}
