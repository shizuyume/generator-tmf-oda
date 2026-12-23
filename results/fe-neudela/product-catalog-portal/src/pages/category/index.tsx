import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('category', base);

// TMF620 Category: list, create dialog and record page, from config.ts.
export default function CategoryPage() {
  return <ResourcePage config={config} />;
}
