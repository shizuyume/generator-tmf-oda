import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('area', base);

// Area: list, form and record page, from config.ts.
export default function AreaPage() {
  return <ResourcePage config={config} />;
}
