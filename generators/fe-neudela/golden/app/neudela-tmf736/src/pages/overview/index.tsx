import { HOME } from '../../layout';
import ApiOverview from './ApiOverview';
import HomePage from './HomePage';

// The first page of the app: as spec/layout.yaml arranges it (pages.home), else what the API offers.
export default function OverviewPage() {
  return HOME ? <HomePage home={HOME} /> : <ApiOverview />;
}
