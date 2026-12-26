import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { NavLink, Route, Routes, ScrollRestoration, createBrowserRouter, useHref, useLocation, useNavigate } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Info } from 'lucide-react';
import { NeuronToggle } from 'neudela';
import './App.css';
import './app/theme.css'; // per-app token / layout overrides (generated), after the template styles
import './layout/layout.css';
import '../spec/layout.yaml?theme.css'; // `theme` of the layout, on top of all of them (tools/theme.mjs)
import { SESSION } from './app/env';
import { PAGES } from './app/pages';
import { BRAND, NAV_ITEMS, THEME_STORAGE_KEY } from './app/shell';
import type { NavItem } from './app/shell';
import ErrorBoundary from './components/ErrorBoundary';
import SessionDialog from './components/SessionDialog';
import { createProtectedPage } from './federation/createProtectedPage';
import { loadAgain } from './fresh';
import { useCentered } from './hooks/useCentered';
import { HOME, SHELL } from './layout';
import { ARRANGED_BY_THEME, saveTheme } from './layout/chosen';
import { THEME_NAMES, readInitialTheme, wearTheme } from './layout/themes';
import NotFoundPage from './pages/NotFoundPage';
import ApiOverview from './pages/overview/ApiOverview';
import { toAddress } from './resource/address';
import { LinksContext } from './resource/place';
import type { Links } from './resource/place';
import RoutedPlace from './RoutedPlace';
import { useAccess } from './service/access';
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
function applyTheme(dark: boolean, theme?: string) {
  const root = document.documentElement;
  root.classList.add('theme-switching');
  wearTheme(theme);
  root.classList.toggle('dark-theme', dark);
  document.body.classList.toggle('dark-theme', dark);
  void root.offsetHeight; // force the restyle while transitions are disabled
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
}

/** What only an app has whose service signs people in. Fetched at once: nothing is shown before it. */
const session = SESSION ? import('./session') : null;
type SessionPart = keyof typeof import('./session');
const partOf = <K extends SessionPart>(name: K) => lazy(() => session!.then((m) => ({ default: m[name] })).catch(loadAgain));
const pageOf = (name: SessionPart) => createProtectedPage(() => session!.then((m) => ({ default: m[name] })), { pageName: name });
const Gate = partOf('Gate');
const AccountMenu = partOf('AccountMenu');
const SessionEnd = partOf('SessionEnd');
const ProfilePage = pageOf('ProfilePage');
const SignOutPage = pageOf('SignOutPage');
const NoAccessPage = pageOf('NoAccessPage');
const DeniedPage = pageOf('DeniedPage');

// signing in, too, is shown in the theme that was chosen
wearTheme(readInitialTheme());

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Menu groups of the layout; pages it does not name follow in a last, untitled group. */
function menuOf(items: NavItem[]) {
  const named = SHELL.menu.map((g) => ({ group: g.group, items: g.paths.flatMap((p) => items.filter((n) => n.path === p)) }));
  const rest = items.filter((n) => !SHELL.menu.some((g) => g.paths.includes(n.path)));
  return [...named, { group: undefined, items: rest }].filter((g) => g.items.length > 0);
}
const serviceAt = new Map(Object.values(PAGES).map((p) => [p.path, p.service]));

/** What the API offers, for developers: the Overview itself when the layout has none, else a page of its own. */
const ABOUT_API = HOME && SHELL.aboutApi ? '/about-api' : null;

function Shell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const root = useHref('/');
  const { known, may, name, access } = useAccess();
  const links = useMemo<Links>(() => ({
    recordOf: (page, id, tab) => `${PAGES[page].path}${toAddress({ id, tab, list: {} })}`,
    hrefTo: (address) => `${root.replace(/\/$/, '')}${address}`,
    open: (address) => { void navigate(address); },
    inMenu: (page) => !SHELL.hidden.includes(PAGES[page].path) && may(PAGES[page].service, 'list'),
    mayOpen: (page) => may(PAGES[page].service, 'read'),
    home: { href: root, onClick: () => navigate('/') },
  }), [navigate, root, may]);
  const [darkMode, setDarkMode] = useState(readInitialDarkMode);
  const [theme, setTheme] = useState(readInitialTheme);
  /** Signed in, but nobody has given them anything to do yet. */
  const rights = Object.values(access?.permissions ?? {});
  const without = !!SESSION && rights.length > 0 && rights.every((all) => all.length === 0);
  const closed = (path: string) => !!SESSION && serviceAt.has(path) && !may(serviceAt.get(path)!, 'list') && !may(serviceAt.get(path)!, 'read');
  const menu = menuOf(NAV_ITEMS.filter(({ path }) => !SHELL.hidden.includes(path) && (!serviceAt.has(path) || (known && may(serviceAt.get(path)!, 'list')))));
  const nav = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);

  // before paint, so no frame ever shows the old theme next to the new one
  // (index.html already set it on first load — this keeps it in sync afterwards)
  useLayoutEffect(() => {
    applyTheme(darkMode, theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // not persisted — the toggle still works for this session
    }
  }, [darkMode, theme]);

  // The whole page cross-fades in one go via the View Transitions API when available;
  // flushSync makes React commit (and the layout effect apply the theme) inside the
  // transition callback, so the new snapshot already has the new theme.
  const crossFade = useCallback((change: () => void) => {
    if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
      change();
      return;
    }
    document.startViewTransition(() => {
      flushSync(change);
    });
  }, []);
  const changeDark = useCallback((dark: boolean) => crossFade(() => setDarkMode(dark)), [crossFade]);

  const changeLook = (name: string) => {
    if (!ARRANGED_BY_THEME) {
      crossFade(() => setTheme(name));
      return;
    }
    saveTheme(name);
    window.location.reload(); // chosen.ts
  };

  useCentered(nav, '.is-active', known && pathname); // before that the menu is not complete

  return (
    <div className={`lab-shell lab-shell--nav-${SHELL.navigation} lab-shell--${SHELL.width}`}>
      <a href="#main" className="lab-skip" onClick={(e) => { e.preventDefault(); main.current!.focus(); }}>{TEXT.shell.skip}</a>
      <header className="lab-topbar">
        <div className="lab-topbar__brand">
          <span className="lab-topbar__logo" aria-hidden="true">{BRAND.logoLetter}</span>
          <div>
            <div className="lab-topbar__title">{BRAND.title}</div>
            <div className="lab-topbar__caption">{BRAND.caption}</div>
          </div>
        </div>
        {SHELL.account && (
          <div className="lab-account">
            {name && <span className="lab-account__name" title={name}>{name}</span>}
            <a className="lab-account__out" href={SHELL.account.signOut}>{TEXT.shell.signOut}</a>
          </div>
        )}
        {/* a native list: the arrow keys go from one theme to the next */}
        {THEME_NAMES.length > 0 && (
          <select className="lab-themes" aria-label={TEXT.shell.theme} value={theme} onChange={(e) => changeLook(e.target.value)}>
            {THEME_NAMES.map((name) => <option key={name}>{name}</option>)}
          </select>
        )}
        {SESSION
          ? <Suspense fallback={null}><AccountMenu dark={darkMode} onDark={changeDark} /></Suspense>
          : <NeuronToggle size="sm" checked={darkMode} onChange={changeDark} label={TEXT.shell.darkMode} />}
      </header>

      <div className="lab-body">
        <nav ref={nav} className="lab-sidebar" aria-label={TEXT.shell.menu}>
          {menu.map(({ group, items }, i) => (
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
              {SESSION && <Route path="/profile" element={<ProfilePage />} />}
              {SESSION && <Route path="/sign-out" element={<SignOutPage />} />}
              {without && <Route path="*" element={<NoAccessPage />} />}
              {!without && NAV_ITEMS.map(({ path, label, page: Page }) => (path === '/' || closed(path)
                ? <Route key={path} path={path === '/' ? path : `${path}/*`} element={<Titled title={label}>{closed(path) ? <DeniedPage /> : <Page />}</Titled>} />
                // key: pages are the same kind of element, and nothing of one stays for the next
                : <Route key={path} path={`${path}/*`} element={<RoutedPlace key={path} base={path} title={label}><Page /></RoutedPlace>} />))}
              {ABOUT_API && <Route path={ABOUT_API} element={<Titled title={TEXT.shell.aboutApi}><ApiOverview /></Titled>} />}
              {!without && <Route path="*" element={<Titled title={TEXT.notFound.title}><NotFoundPage /></Titled>} />}
            </Routes>
          </LinksContext.Provider>
        </main>
      </div>
      {SESSION ? <Suspense fallback={null}><SessionEnd /></Suspense> : <SessionDialog />}
      <ScrollRestoration />
    </div>
  );
}

function Titled({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  useEffect(() => { document.title = `${title} · ${BRAND.title}`; }, [title]);
  return children;
}

// BASE_PATH of the build: the app may live at /catalog/
const app = SESSION ? <Suspense fallback={null}><Gate><Shell /></Gate></Suspense> : <Shell />;
const router = createBrowserRouter([{ path: '*', element: <ErrorBoundary onRetry={() => window.location.reload()}>{app}</ErrorBoundary> }], { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' });

export default function App() {
  // no transition: a click on a sort order shows at once
  return <RouterProvider router={router} useTransitions={false} />;
}
