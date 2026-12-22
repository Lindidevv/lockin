import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth-context';
import { CortexProvider } from './cortex/stage';
import { AppLayout } from './pages/AppLayout';
import { AuthPage } from './pages/AuthPage';
import { DrillArenaPage } from './pages/DrillArenaPage';
import { ExplainPage } from './pages/ExplainPage';
import { FolderDetailPage } from './pages/FolderDetailPage';
import { KnowledgePage } from './pages/KnowledgePage';
import { LandingPage } from './pages/LandingPage';
import { LearnPage } from './pages/LearnPage';
import { LessonPage } from './pages/LessonPage';
import { QuizzesPage } from './pages/QuizzesPage';
import { RadarHomePage } from './pages/RadarHomePage';
import { SettingsPage } from './pages/SettingsPage';
import { TodayPage } from './pages/TodayPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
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
            <Route path="drill" element={<DrillArenaPage />} />
            <Route path="folders/:id" element={<FolderDetailPage />} />
            <Route path="quizzes" element={<QuizzesPage />} />
            <Route path="quizzes/:id" element={<QuizzesPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </CortexProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}
