import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { PAGES } from '../app/pages';
import { NAV_ITEMS } from '../app/shell';
import PageTitle from '../components/PageTitle';
import { SHELL } from '../layout';
import { useAccess } from '../service/access';
import { WORDS } from './text';

/** Everything there is a way to, for a screen that has no room for a menu beside the page. */
export default function MenuPage() {
  const { may } = useAccess();
  const open = NAV_ITEMS.filter(({ path }) => {
    const page = Object.values(PAGES).find((p) => p.path === path);
    return path !== '/menu' && !SHELL.hidden.includes(path) && (!page || may(page.service, 'list'));
  });
  const named = SHELL.menu.map((g) => ({ group: g.group, items: g.paths.flatMap((p) => open.filter((n) => n.path === p)) }));
  const rest = open.filter((n) => !SHELL.menu.some((g) => g.paths.includes(n.path)));
  return (
    <div className="lab-page">
      <header className="lab-page__header"><PageTitle className="lab-page__title">{WORDS.menu.title}</PageTitle></header>
      <div className="po-menu">
        {[...named, { group: undefined, items: rest }].filter((g) => g.items.length > 0).map(({ group, items }, i) => (
          <nav key={group ?? i} className="dt-card po-menu__group" aria-label={group ?? WORDS.menu.title}>
            {group && <h2 className="po-menu__title">{group}</h2>}
            <ul>
              {items.map((item) => (
                <li key={item.path}>
                  <Link className="po-menu__item" to={item.path}>
                    <span className="po-menu__icon" aria-hidden="true">{item.icon}</span>
                    <span>{item.label}</span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </div>
  );
}
