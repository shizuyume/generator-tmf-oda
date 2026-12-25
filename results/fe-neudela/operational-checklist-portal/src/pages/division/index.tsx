import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('division', base);

// Divisi: list, form and record page, from config.ts.
export default function DivisionPage() {
  return <ResourcePage config={config} />;
}
