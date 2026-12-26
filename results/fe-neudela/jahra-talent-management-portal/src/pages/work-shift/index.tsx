import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('workShift', base);

// Shift kerja: list, form and record page, from config.ts.
export default function WorkShiftPage() {
  return <ResourcePage config={config} />;
}
