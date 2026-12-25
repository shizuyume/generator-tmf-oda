import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('accessReview', base);

// Tinjauan akses: list, form and record page, from config.ts.
export default function AccessReviewPage() {
  return <ResourcePage config={config} />;
}
