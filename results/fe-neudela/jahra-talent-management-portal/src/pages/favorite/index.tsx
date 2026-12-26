import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('favorite', base);

// Talenta favorit: list, form and record page, from config.ts.
export default function FavoritePage() {
  return <ResourcePage config={config} />;
}
