import { lazy, Suspense, useEffect } from 'react';
import { Stumbled } from './components/Stumbled';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth-context';
import { pageShown } from './lib/page-shown';
import { CortexProvider } from './cortex/stage';
import { AppLayout } from './pages/AppLayout';
import { AuthPage } from './pages/AuthPage';

/** A tab left open across an update asks for files that are gone. Loading the page again brings the new ones. */
function reloadOnce(err: unknown): Promise<never> {
  const last = Number(sessionStorage.getItem('reloaded-at') ?? 0);
  if (!navigator.onLine || Date.now() - last < 60_000) throw err;
  sessionStorage.setItem('reloaded-at', String(Date.now()));
  window.location.reload();
  return new Promise<never>(() => {});
}

/** A page's code is fetched when it is first opened. The rest follow once the first is up, so later taps are instant. */
const waiting: (() => Promise<unknown>)[] = [];
function page<K extends string>(name: K, load: () => Promise<Record<K, React.ComponentType>>, at: RegExp) {
  // The page in the address bar does not wait to hear who is signed in.
  if (at.test(window.location.pathname)) void load().catch(() => undefined);
  waiting.push(load);
  return lazy(() => load().catch(reloadOnce).then((m) => ({ default: m[name] })));
}
const DrillArenaPage = page('DrillArenaPage', () => import('./pages/DrillArenaPage'), /^\/app\/drill/);
const ExplainPage = page('ExplainPage', () => import('./pages/ExplainPage'), /^\/app\/explain/);
const FolderDetailPage = page('FolderDetailPage', () => import('./pages/FolderDetailPage'), /^\/app\/folders\//);
const KnowledgePage = page('KnowledgePage', () => import('./pages/KnowledgePage'), /^\/app\/knowledge/);
const LandingPage = page('LandingPage', () => import('./pages/LandingPage'), /^\/$/);
const LearnPage = page('LearnPage', () => import('./pages/LearnPage'), /^\/app\/learn\/?$/);
const LibraryPage = page('LibraryPage', () => import('./pages/LibraryPage'), /^\/app\/library/);
const LessonPage = page('LessonPage', () => import('./pages/LessonPage'), /^\/app\/learn\/./);
const QuizzesPage = page('QuizzesPage', () => import('./pages/QuizzesPage'), /^\/app\/quizzes/);
const RadarHomePage = page('RadarHomePage', () => import('./pages/RadarHomePage'), /^\/app\/?$/);
const SettingsPage = page('SettingsPage', () => import('./pages/SettingsPage'), /^\/app\/settings/);
const TidyPage = page('TidyPage', () => import('./pages/TidyPage'), /^\/app\/tidy/);
const WeakPage = page('WeakPage', () => import('./pages/WeakPage'), /^\/app\/weak/);
const TodayPage = page('TodayPage', () => import('./pages/TodayPage'), /^\/app\/today/);

/** Fetches every page that has not been opened yet, while nothing else is happening. */
function fetchPagesWhenIdle() {
  const later = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 2000));
  void pageShown().then(() => later(() => waiting.forEach((load) => void load().catch(() => undefined))));
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const inside = user !== null;
  useEffect(() => {
    if (inside) fetchPagesWhenIdle();
  }, [inside]);
  if (loading) {
    return (
      <div className="relative z-[1] min-h-screen flex items-center justify-center text-sm text-[var(--ink-muted)]">
        Checking session…
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <CortexProvider>
        <Stumbled>
        <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/signup" element={<AuthPage mode="signup" />} />
          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<RadarHomePage />} />
            <Route path="knowledge" element={<KnowledgePage />} />
            <Route path="learn" element={<LearnPage />} />
            <Route path="learn/:id" element={<LessonPage />} />
            <Route path="explain" element={<ExplainPage />} />
            <Route path="today" element={<TodayPage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="tidy" element={<TidyPage />} />
            <Route path="weak" element={<WeakPage />} />
            <Route path="drill" element={<DrillArenaPage />} />
            <Route path="folders/:id" element={<FolderDetailPage />} />
            <Route path="quizzes" element={<QuizzesPage />} />
            <Route path="quizzes/:id" element={<QuizzesPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </Stumbled>
        </CortexProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}
