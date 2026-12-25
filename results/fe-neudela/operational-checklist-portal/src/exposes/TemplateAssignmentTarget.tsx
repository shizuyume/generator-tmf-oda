import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/template-assignment-target'), {
  pageName: 'TemplateAssignmentTarget',
});
