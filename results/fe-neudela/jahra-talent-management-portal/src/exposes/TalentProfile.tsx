import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/talent-profile'), {
  pageName: 'TalentProfile',
});
