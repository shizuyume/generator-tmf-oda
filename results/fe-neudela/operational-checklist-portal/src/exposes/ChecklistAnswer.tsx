import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/checklist-answer'), {
  pageName: 'ChecklistAnswer',
});
