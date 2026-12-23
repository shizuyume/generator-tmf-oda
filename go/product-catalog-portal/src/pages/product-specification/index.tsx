import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('productSpecification', base);

// TMF620 ProductSpecification: list, create dialog and record page, from config.ts.
export default function ProductSpecificationPage() {
  return <ResourcePage config={config} />;
}
