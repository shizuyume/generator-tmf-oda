import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('attendance', base);

// Absensi: list, form and record page, from config.ts.
export default function AttendancePage() {
  return <ResourcePage config={config} />;
}
