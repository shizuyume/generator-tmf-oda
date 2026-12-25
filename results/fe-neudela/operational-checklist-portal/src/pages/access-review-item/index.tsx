import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('accessReviewItem', base);

// Butir tinjauan: list, form and record page, from config.ts.
export default function AccessReviewItemPage() {
  return <ResourcePage config={config} />;
}
