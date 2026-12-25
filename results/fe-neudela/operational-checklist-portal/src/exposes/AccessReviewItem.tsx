import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/access-review-item'), {
  pageName: 'AccessReviewItem',
});
