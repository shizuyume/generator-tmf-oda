import type { ReactNode } from 'react';
import { BRAND } from '../../app/shell';
import PageTitle from '../../components/PageTitle';
import { arrangedRows } from '../../layout/arrange';
import { Rows } from '../../layout/Rows';
import { CustomCard, TextCard } from '../../layout/SharedBlocks';
import type { HomeBlock, HomeLayout } from '../../layout/types';
import { Breakdown, Links, Metric, Recent } from './HomeBlocks';

function renderBlock(block: HomeBlock, i: number): ReactNode {
  switch (block.block) {
    case 'metric': return <Metric key={i} block={block} />;
    case 'breakdown': return <Breakdown key={i} block={block} />;
    case 'recent': return <Recent key={i} block={block} />;
    case 'links': return <Links key={i} block={block} />;
    case 'text': return <TextCard key={i} block={block} />;
    case 'custom': return <CustomCard key={i} block={block} />;
  }
}

/** The Overview of `pages.home` in spec/layout.yaml. */
export default function HomePage({ home: { title, description, rows } }: Readonly<{ home: HomeLayout }>) {
  return (
    <div className="lab-page">
      <header>
        <PageTitle className="lab-page__title">{title ?? BRAND.title}</PageTitle>
        {description && <p className="lab-page__subtitle">{description}</p>}
      </header>
      <Rows rows={arrangedRows(rows, (column) => column.blocks)} render={renderBlock} />
    </div>
  );
}
