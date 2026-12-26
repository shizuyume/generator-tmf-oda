import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/client-talent-assignment'), {
  pageName: 'ClientTalentAssignment',
});
