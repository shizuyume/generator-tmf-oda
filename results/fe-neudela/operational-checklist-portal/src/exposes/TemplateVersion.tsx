import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/template-version'), {
  pageName: 'TemplateVersion',
});
