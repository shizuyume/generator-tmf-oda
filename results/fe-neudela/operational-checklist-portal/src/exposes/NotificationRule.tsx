import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/notification-rule'), {
  pageName: 'NotificationRule',
});
