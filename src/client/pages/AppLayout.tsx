import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  ClipboardCheck,
  Flame,
  LogOut,
  Moon,
  Radar,
  Settings,
  Sun,
} from 'lucide-react';
import { LockinWordmark } from '../components/LockinMascot';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth-context';

export function AppLayout() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const reduce = useReducedMotion();

  async function toggleTheme() {
    if (!user) return;
    const nextTheme = user.theme === 'studio' ? 'paper' : 'studio';
    setUser({ ...user, theme: nextTheme });
    await api.updateSettings({ theme: nextTheme }).catch(() => {});
  }

  async function handleLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  const navItems = [
    { to: '/app', label: 'Radar', icon: Radar, end: true },
    { to: '/app/drill', label: 'Drill', icon: Flame, end: false },
    { to: '/app/quizzes', label: 'Quizzes', icon: ClipboardCheck, end: false },
    { to: '/app/settings', label: 'Settings', icon: Settings, end: false },
  ];

  return (
    <div className="min-h-screen bg-dot-paper text-[var(--ink)] flex flex-col">
      <header className="sticky top-0 z-30 border-b-2 border-[var(--border-ink)] bg-[var(--paper-pure)]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-4 min-w-0">
            <Link to="/app" className="inline-flex items-center shrink-0">
              <LockinWordmark size="sm" />
            </Link>

            <nav className="flex items-center gap-1 p-1 rounded-2xl border border-[var(--border-soft)] bg-[var(--paper)] overflow-x-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = item.end
                  ? location.pathname === item.to || location.pathname.startsWith('/app/folders')
                  : location.pathname.startsWith(item.to);
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors duration-150"
                    style={{
                      color: active ? 'var(--lime)' : 'var(--ink-muted)',
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="app-nav-active-pill"
                        className="absolute inset-0 rounded-xl bg-[var(--ink)]"
                        transition={
                          reduce
                            ? { duration: 0.01 }
                            : { type: 'spring', stiffness: 420, damping: 30 }
                        }
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Icon size={15} />
                      <span>{item.label}</span>
                    </span>
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user?.plan === 'admin' && (
              <span className="hidden sm:inline-block text-xs font-bold px-2.5 py-0.5 rounded-lg bg-[var(--lime)] text-[var(--lime-ink)] border border-[var(--border-ink)]">
                Admin
              </span>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle Paper or Studio Dark theme"
              className="p-2 rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] hover:border-[var(--border-ink)] cursor-pointer text-[var(--ink)] transition-colors"
              title={user?.theme === 'studio' ? 'Switch to Paper Light' : 'Switch to Studio Dark'}
            >
              {user?.theme === 'studio' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Log out"
              className="p-2 rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] hover:border-[var(--vermilion)] hover:text-[var(--vermilion)] cursor-pointer text-[var(--ink-muted)] transition-colors"
              title="Log out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
