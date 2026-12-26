import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/calendar-event'), {
  pageName: 'CalendarEvent',
});
