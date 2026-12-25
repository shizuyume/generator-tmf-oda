import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/audit-log'), {
  pageName: 'AuditLog',
});
