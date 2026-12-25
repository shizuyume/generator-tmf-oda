import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('notificationRule', base);

// Aturan notifikasi: list, form and record page, from config.ts.
export default function NotificationRulePage() {
  return <ResourcePage config={config} />;
}
