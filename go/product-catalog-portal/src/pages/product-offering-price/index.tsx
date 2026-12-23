import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('productOfferingPrice', base);

// TMF620 ProductOfferingPrice: list, create dialog and record page, from config.ts.
export default function ProductOfferingPricePage() {
  return <ResourcePage config={config} />;
}
