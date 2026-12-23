import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('productCatalog', base);

// TMF620 ProductCatalog: list, create dialog and record page, from config.ts.
export default function ProductCatalogPage() {
  return <ResourcePage config={config} />;
}
