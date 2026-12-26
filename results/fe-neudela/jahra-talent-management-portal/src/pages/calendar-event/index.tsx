import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('calendarEvent', base);

// Event dan hari libur: list, form and record page, from config.ts.
export default function CalendarEventPage() {
  return <ResourcePage config={config} />;
}
