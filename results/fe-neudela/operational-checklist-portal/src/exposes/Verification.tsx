import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/verification'), {
  pageName: 'Verification',
});
