import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('floor', base);

// Lantai: list, form and record page, from config.ts.
export default function FloorPage() {
  return <ResourcePage config={config} />;
}
