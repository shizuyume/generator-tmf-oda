import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('menu', base);

// Menu: list, form and record page, from config.ts.
export default function MenuPage() {
  return <ResourcePage config={config} />;
}
