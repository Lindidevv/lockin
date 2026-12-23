import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Pause, Play, Settings } from 'lucide-react';
import { LockinWordmark } from '../components/LockinMascot';
import { useCortex } from '../cortex/stage';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth-context';

const NAV = [
  { to: '/app', label: 'Cortex' },
  { to: '/app/knowledge', label: 'Knowledge' },
  { to: '/app/learn', label: 'Learn' },
  { to: '/app/library', label: 'Library' },
  { to: '/app/drill', label: 'Recall' },
  { to: '/app/quizzes', label: 'Quizzes' },
];

const CROSSED = 'lockin_crossed';

/** Browsers that block storage throw on access. Those visitors skip the entry moment. */
function hasCrossed() {
  try {
    return Boolean(sessionStorage.getItem(CROSSED));
  } catch {
    return true;
  }
}

export function AppLayout() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const cortex = useCortex();
  const isHome = /^\/app\/?$/.test(pathname);
  const isWide = isHome || pathname.startsWith('/app/knowledge');
  const isDrill = pathname.startsWith('/app/drill') || pathname.startsWith('/app/today') || pathname.startsWith('/app/weak');
  const calm = user?.theme === 'studio';
  const [crossing, setCrossing] = useState(() => isHome && !calm && !hasCrossed());

  useEffect(() => {
    if (!crossing) return;
    sessionStorage.setItem(CROSSED, '1');
    const timer = window.setTimeout(() => setCrossing(false), 2100);
    return () => window.clearTimeout(timer);
  }, [crossing]);

  // Home loads its own copy. This covers deep links, and topics created since home last loaded.
  useEffect(() => {
    if (isHome) return;
    let cancelled = false;
    api
      .listFolders()
      .then((res) => {
        if (!cancelled) cortex.setTopics(res.folders);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isHome, cortex]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  async function toggleCalm() {
    if (!user) return;
    const nextTheme = calm ? 'paper' : 'studio';
    setUser({ ...user, theme: nextTheme });
    await api.updateSettings({ theme: nextTheme }).catch(() => {});
  }

  async function handleLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  return (
    <div className="realm" data-crossing={crossing && isHome}>
      <a href="#content" className="skip-link">
        Skip to content
      </a>
      {crossing && isHome && (
        <p className="crossing" aria-hidden="true">
          You are here to learn.
        </p>
      )}
      {!isDrill && (
        <header className="realm-bar">
          <Link to="/app">
            <LockinWordmark size="sm" />
          </Link>
          <nav aria-label="Main">
            {NAV.map((item) => {
              const active = item.to === '/app' ? isHome || pathname.startsWith('/app/folders') : pathname.startsWith(item.to) || (item.label === 'Learn' && pathname.startsWith('/app/explain'));
              return (
                <NavLink key={item.to} to={item.to} end className="realm-link" data-active={active}>
                  {item.label}
                </NavLink>
              );
            })}
          </nav>
          <div className="realm-tools">
            {user?.plan === 'admin' && <span className="realm-badge">Admin</span>}
            <button
              type="button"
              onClick={toggleCalm}
              aria-pressed={calm}
              aria-label="Calm mode: hold the cortex still"
              title={calm ? 'Let the cortex move' : 'Hold the cortex still'}
            >
              {calm ? <Play size={17} /> : <Pause size={17} />}
            </button>
            <Link to="/app/settings" aria-label="Settings" title="Settings" data-active={pathname.startsWith('/app/settings')}>
              <Settings size={17} />
            </Link>
            <button type="button" onClick={handleLogout} aria-label="Log out" title="Log out">
              <LogOut size={17} />
            </button>
          </div>
        </header>
      )}
      <main id="content" className={isWide ? 'realm-home' : 'realm-page'}>
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
