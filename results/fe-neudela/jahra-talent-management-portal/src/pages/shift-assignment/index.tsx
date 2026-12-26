import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('shiftAssignment', base);

// Jadwal karyawan: list, form and record page, from config.ts.
export default function ShiftAssignmentPage() {
  return <ResourcePage config={config} />;
}
