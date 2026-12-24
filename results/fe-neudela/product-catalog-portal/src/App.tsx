import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { NavLink, Route, RouterProvider, Routes, ScrollRestoration, createBrowserRouter, useLocation, useNavigate } from 'react-router-dom';
import { Info } from 'lucide-react';
import { NeuronToggle } from 'neudela';
import './App.css';
import './app/theme.css'; // per-app token / layout overrides (generated), after the template styles
import './layout/layout.css';
import '../spec/layout.yaml?theme.css'; // `theme` of the layout, on top of all of them (tools/theme.mjs)
import { PAGES } from './app/pages';
import { BRAND, NAV_ITEMS, THEME_STORAGE_KEY } from './app/shell';
import { useCentered } from './hooks/useCentered';
import { HOME, SHELL } from './layout';
import NotFoundPage from './pages/NotFoundPage';
import ApiOverview from './pages/overview/ApiOverview';
import { toAddress } from './resource/address';
import { LinksContext } from './resource/place';
import type { Links } from './resource/place';
import RoutedPlace from './RoutedPlace';
import { TEXT } from './text';

// Full-app shell: topbar + sidebar + routes + dark mode, from src/app/shell.tsx. Pages are
// mounted through the same createProtectedPage-wrapped exposes a host would consume, so the
// shell is the only part that would be dropped if this app is federated later.

function readInitialDarkMode(): boolean {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved) return saved === 'dark';
  } catch {
    // storage unavailable (private mode) — fall through to the OS preference
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

/**
 * Applies the theme to <html> and <body> in one style flush with every CSS transition off.
 * neudela components animate background/colour/border (≈150–200ms) while the shell does
 * not, so without this the page switched first and the components faded in after it.
 * `.dark-theme` sits on <html> too: the page scrollbar and color-scheme belong to the root.
 */
function applyTheme(dark: boolean) {
  const root = document.documentElement;
  root.classList.add('theme-switching');
  root.classList.toggle('dark-theme', dark);
  document.body.classList.toggle('dark-theme', dark);
  void root.offsetHeight; // force the restyle while transitions are disabled
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
}

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Menu groups of the layout; pages it does not name follow in a last, untitled group. */
const NAV_GROUPS = (() => {
  const named = SHELL.menu.map((g) => ({ group: g.group, items: g.paths.flatMap((p) => NAV_ITEMS.filter((n) => n.path === p)) }));
  const rest = NAV_ITEMS.filter((n) => !SHELL.menu.some((g) => g.paths.includes(n.path)));
  return rest.length ? [...named, { group: undefined, items: rest }] : named;
})();

/** What the API offers, for developers: the Overview itself when the layout has none, else a page of its own. */
const ABOUT_API = HOME && SHELL.aboutApi ? '/about-api' : null;

function Shell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const links = useMemo<Links>(() => ({
    recordOf: (page, id) => `${PAGES[page].path}${toAddress({ id, list: {} })}`,
    home: { href: '/', onClick: () => navigate('/') },
  }), [navigate]);
  const [darkMode, setDarkMode] = useState(readInitialDarkMode);
  const nav = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);

  // before paint, so no frame ever shows the old theme next to the new one
  // (index.html already set it on first load — this keeps it in sync afterwards)
  useLayoutEffect(() => {
    applyTheme(darkMode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // not persisted — the toggle still works for this session
    }
  }, [darkMode]);

  // The whole page cross-fades in one go via the View Transitions API when available;
  // flushSync makes React commit (and the layout effect apply the theme) inside the
  // transition callback, so the new snapshot already has the new theme.
  const changeTheme = useCallback((dark: boolean) => {
    if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
      setDarkMode(dark);
      return;
    }
    document.startViewTransition(() => {
      flushSync(() => setDarkMode(dark));
    });
  }, []);

  useCentered(nav, '.is-active', pathname);

  return (
    <div className={`lab-shell lab-shell--nav-${SHELL.navigation}`}>
      <a href="#main" className="lab-skip" onClick={(e) => { e.preventDefault(); main.current!.focus(); }}>{TEXT.shell.skip}</a>
      <header className="lab-topbar">
        <div className="lab-topbar__brand">
          <span className="lab-topbar__logo" aria-hidden="true">{BRAND.logoLetter}</span>
          <div>
            <div className="lab-topbar__title">{BRAND.title}</div>
            <div className="lab-topbar__caption">{BRAND.caption}</div>
          </div>
        </div>
        <NeuronToggle size="sm" checked={darkMode} onChange={changeTheme} label={TEXT.shell.darkMode} />
      </header>

      <div className="lab-body">
        <nav ref={nav} className="lab-sidebar" aria-label={TEXT.shell.menu}>
          {NAV_GROUPS.map(({ group, items }, i) => (
            <div key={group ?? `group-${i}`} className="fl-nav-group" role="group" aria-label={group}>
              {group && <div className="fl-nav-group__label" aria-hidden="true">{group}</div>}
              {items.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) => `lab-nav-item${isActive ? ' is-active' : ''}`}
                >
                  <span className="lab-nav-item__icon" aria-hidden="true">{item.icon}</span>
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
          {ABOUT_API && (
            <NavLink to={ABOUT_API} className={({ isActive }) => `lab-nav-item lab-nav-item--about${isActive ? ' is-active' : ''}`}>
              <span className="lab-nav-item__icon" aria-hidden="true"><Info size={18} /></span>
              <span>{TEXT.shell.aboutApi}</span>
            </NavLink>
          )}
        </nav>

        <main ref={main} id="main" tabIndex={-1} className="lab-content">
          <LinksContext.Provider value={links}>
            <Routes>
              {NAV_ITEMS.map(({ path, label, page: Page }) => (path === '/'
                ? <Route key={path} path={path} element={<Titled title={label}><Page /></Titled>} />
                // key: pages are the same kind of element, and nothing of one stays for the next
                : <Route key={path} path={`${path}/*`} element={<RoutedPlace key={path} base={path} title={label}><Page /></RoutedPlace>} />))}
              {ABOUT_API && <Route path={ABOUT_API} element={<Titled title={TEXT.shell.aboutApi}><ApiOverview /></Titled>} />}
              <Route path="*" element={<Titled title={TEXT.notFound.title}><NotFoundPage /></Titled>} />
            </Routes>
          </LinksContext.Provider>
        </main>
      </div>
      <ScrollRestoration />
    </div>
  );
}

function Titled({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  useEffect(() => { document.title = `${title} · ${BRAND.title}`; }, [title]);
  return children;
}

/** What the next version of react-router does anyway; without them it warns in the console. */
const router = createBrowserRouter([{ path: '*', element: <Shell /> }], {
  future: { v7_relativeSplatPath: true, v7_fetcherPersist: true, v7_normalizeFormMethod: true, v7_partialHydration: true, v7_skipActionErrorRevalidation: true },
});

export default function App() {
  // no transition: a click on a sort order shows at once
  return <RouterProvider router={router} future={{ v7_startTransition: false }} />;
}
