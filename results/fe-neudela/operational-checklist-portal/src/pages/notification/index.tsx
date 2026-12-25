import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('notification', base);

// Notifikasi: list, form and record page, from config.ts.
export default function NotificationPage() {
  return <ResourcePage config={config} />;
}
