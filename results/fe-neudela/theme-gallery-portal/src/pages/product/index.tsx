import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('product', base);

// Produk: list, form and record page, from config.ts.
export default function ProductPage() {
  return <ResourcePage config={config} />;
}
