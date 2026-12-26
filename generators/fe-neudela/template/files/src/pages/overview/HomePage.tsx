import { Suspense, lazy } from 'react';
import type { ReactNode } from 'react';
import { itemsPage } from '../../access/waiting';
import { PAGES } from '../../app/pages';
import { BRAND } from '../../app/shell';
import PageTitle from '../../components/PageTitle';
import { loadAgain } from '../../fresh';
import { arrangedRows, only } from '../../layout/arrange';
import { Rows } from '../../layout/Rows';
import { CustomCard, TextCard } from '../../layout/SharedBlocks';
import type { HomeBlock, HomeLayout } from '../../layout/types';
import { useAccess } from '../../service/access';
import { Breakdown, Links, Metric, Recent, mayFollow } from './HomeBlocks';
import { Ranking, Trend } from './TrendBlocks';

/** Only some apps have work that is filled in. */
const WorkBlock = lazy(() => import('../../fill/WorkBlock').catch(loadAgain));

function renderBlock(block: HomeBlock, i: number): ReactNode {
  switch (block.block) {
    case 'metric': return <Metric key={i} block={block} />;
    case 'trend': return <Trend key={i} block={block} />;
    case 'ranking': return <Ranking key={i} block={block} />;
    case 'breakdown': return <Breakdown key={i} block={block} />;
    case 'recent': return <Recent key={i} block={block} />;
    case 'links': return <Links key={i} block={block} />;
    case 'work': return <Suspense key={i} fallback={<div className="dt-skel dt-skel--card" aria-busy="true" />}><WorkBlock page={block.page} /></Suspense>;
    case 'text': return <TextCard key={i} block={block} />;
    case 'custom': return <CustomCard key={i} block={block} />;
  }
}

/** The Overview of `pages.home` in spec/layout.yaml. */
export default function HomePage({ home: { look = 'plain', title, description, rows } }: Readonly<{ home: HomeLayout }>) {
  const { known, may } = useAccess();
  // nothing is asked or offered that the user has no right to
  const shown = (b: HomeBlock) => {
    if (b.block === 'links') return b.items.some((link) => mayFollow(link, may));
    if (b.block === 'work' && itemsPage(may)) return true; // a review of access is work too
    return !('page' in b) || !b.page || may(PAGES[b.page].service, 'list');
  };
  return (
    <div className="lab-page">
      <header className={`hm-head hm-head--${look}`}>
        <PageTitle className="lab-page__title">{title ?? BRAND.title}</PageTitle>
        {description && <p className="lab-page__subtitle">{description}</p>}
      </header>
      <Rows rows={known ? only(arrangedRows(rows, (column) => column.blocks), shown) : []} render={renderBlock} />
    </div>
  );
}
