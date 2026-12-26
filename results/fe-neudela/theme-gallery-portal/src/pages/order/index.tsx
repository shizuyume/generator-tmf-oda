import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('order', base);

// Pesanan: list, form and record page, from config.ts.
export default function OrderPage() {
  return <ResourcePage config={config} />;
}
