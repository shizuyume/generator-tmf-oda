import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/notification'), {
  pageName: 'Notification',
});
