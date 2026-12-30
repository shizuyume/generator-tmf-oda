import { Suspense, lazy } from 'react';
import type { ComponentProps, ComponentType, ReactNode } from 'react';
import { PAGES } from '../app/pages';
import PageTitle from '../components/PageTitle';
import { LOCALE } from '../components/list-table/format';
import { loadAgain } from '../fresh';
import { arrangedRows, itemsOf, only } from '../layout/arrange';
import { Rows } from '../layout/Rows';
import { CustomCard, TextCard } from '../layout/SharedBlocks';
import type { HomeLayout } from '../layout/types';
import { Links, mayFollow } from '../pages/overview/HomeBlocks';
import { useAccess } from '../service/access';
import { Breakdown, Low, Metric, Ranking, Recent, Todo, Trend } from './figures/blocks';
import { RangePicker, RangeProvider } from './figures/range';
import { NothingWaits, WorkProvider } from './figures/work';
import { WORDS } from './text';

// The Overview of a portal, as `pages.home` of the layout arranges it. What somebody has to do comes first and is
// decided by their rights, not by the name of a role: a role made tomorrow has the right first page as well.

const WorkBlock = lazy(() => import('../fill/WorkBlock').catch(loadAgain));

/** What waits for a decision, and what waits to be handled: only in an application with processes (runs/RunBlocks.tsx). */
type RunBlock = ComponentType<{ title?: string; limit?: number }>;
const RUN_BLOCKS = Object.values(import.meta.glob<{ TasksBlock: RunBlock; AttentionBlock: RunBlock }>('./runs/RunBlocks.tsx', { eager: true }))[0];

/** A block of the layout: its kind, and what that kind needs (tools/layoutRegistry.mjs has checked it). */
type Block = { block: string; page?: string } & Record<string, unknown>;
const as = <P,>(block: Block) => block as unknown as P;

function render(block: Block, i: number): ReactNode {
  switch (block.block) {
    case 'tasks': return RUN_BLOCKS ? <RUN_BLOCKS.TasksBlock key={i} {...as<{ title?: string; limit?: number }>(block)} /> : null;
    case 'attention': return RUN_BLOCKS ? <RUN_BLOCKS.AttentionBlock key={i} {...as<{ title?: string; limit?: number }>(block)} /> : null;
    case 'todo': return <Todo key={i} {...as<ComponentProps<typeof Todo>>(block)} />;
    case 'low': return <Low key={i} {...as<ComponentProps<typeof Low>>(block)} />;
    case 'metric': return <Metric key={i} {...as<ComponentProps<typeof Metric>>(block)} />;
    case 'trend': return <Trend key={i} {...as<ComponentProps<typeof Trend>>(block)} />;
    case 'breakdown': return <Breakdown key={i} {...as<ComponentProps<typeof Breakdown>>(block)} />;
    case 'ranking': return <Ranking key={i} {...as<ComponentProps<typeof Ranking>>(block)} />;
    case 'recent': return <Recent key={i} {...as<ComponentProps<typeof Recent>>(block)} />;
    case 'links': return <Links key={i} block={as<ComponentProps<typeof Links>['block']>(block)} />;
    case 'work': return <Suspense key={i} fallback={<div className="dt-skel dt-skel--card" aria-busy="true" />}><WorkBlock page={block.page!} /></Suspense>;
    case 'text': return <TextCard key={i} block={as<ComponentProps<typeof TextCard>['block']>(block)} />;
    case 'custom': return <CustomCard key={i} block={as<ComponentProps<typeof CustomCard>['block']>(block)} />;
    default: return null;
  }
}

/** The figures of these follow the range somebody chooses. */
const inRange = (b: Block) => (b.block === 'trend' && !b.last && !b.per) || (['metric', 'ranking'].includes(b.block) && !!b.date && !b.days);

const TODAY = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export default function HomePage({ home: { look = 'plain', title, description, rows } }: Readonly<{ home: HomeLayout }>) {
  const { known, may, name } = useAccess();
  // nothing is asked or offered that the user has no right to
  const shown = (b: Block) => {
    if (b.block === 'links') return (b as unknown as ComponentProps<typeof Links>['block']).items.some((link) => mayFollow(link, may));
    return !b.page || may(PAGES[b.page].service, 'list');
  };
  const arranged = known ? only(arrangedRows(rows, (column) => column.blocks as unknown as Block[]), shown) : [];
  const first = name?.split(' ')[0];
  return (
    <RangeProvider>
      <WorkProvider>
        <div className="lab-page po-home">
          <header className={`po-home__head hm-head hm-head--${look}`}>
            <div>
              <PageTitle className="lab-page__title">{title ?? WORDS.greeting(new Date().getHours(), first)}</PageTitle>
              <p className="lab-page__subtitle">{description ?? TODAY.format(new Date())}</p>
            </div>
            {itemsOf(arranged).some(inRange) && <RangePicker />}
          </header>
          <NothingWaits />
          <Rows rows={arranged} render={render} />
        </div>
      </WorkProvider>
    </RangeProvider>
  );
}
