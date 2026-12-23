import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('productOffering', base);

// TMF620 ProductOffering: list, create dialog and record page, from config.ts.
export default function ProductOfferingPage() {
  return <ResourcePage config={config} />;
}
