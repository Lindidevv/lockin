import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { BRAND } from '../../shared/brand';
import { KineticButton } from '../components/KineticButton';
import { LockinMascot, LockinWordmark } from '../components/LockinMascot';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth-context';

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: { sitekey: string; callback: (token: string) => void },
      ) => string;
      remove?: (id: string) => void;
    };
  }
}

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const reduce = useReducedMotion();
  const { setUser } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [googleOAuthEnabled, setGoogleOAuthEnabled] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | undefined>(undefined);
  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const oauthErrParam = searchParams.get('oauth_error');
  const [error, setError] = useState<string | null>(
    oauthErrParam ? 'Google sign-in could not be completed. Please try again or use email.' : null,
  );
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void api.authConfig().then((cfg) => {
      setGoogleOAuthEnabled(cfg.googleOAuthEnabled);
      if (mode === 'signup') setTurnstileSiteKey(cfg.turnstileSiteKey);
    });
  }, [mode]);

  useEffect(() => {
    if (mode !== 'signup' || !turnstileSiteKey || !turnstileRef.current) return;
    let widgetId: string | null = null;
    const mount = () => {
      if (window.turnstile && turnstileRef.current) {
        widgetId = window.turnstile.render(turnstileRef.current, {
          sitekey: turnstileSiteKey,
          callback: (tok) => setTurnstileToken(tok),
        });
      }
    };
    if (window.turnstile) {
      mount();
    } else {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.onload = mount;
      document.head.appendChild(script);
    }
    return () => {
      if (widgetId && window.turnstile?.remove) window.turnstile.remove(widgetId);
    };
  }, [mode, turnstileSiteKey]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'signup'
          ? await api.register({
              name: name.trim(),
              email: email.trim(),
              password,
              turnstileToken,
            })
          : await api.login({ email: email.trim(), password });
      setUser(res.user);
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-dot-paper flex flex-col justify-center px-4 py-12">
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.23, 1, 0.32, 1] }}
        className="max-w-md w-full mx-auto"
      >
        <div className="flex items-center justify-between mb-6">
          <Link to="/" className="inline-flex items-center gap-2">
            <LockinWordmark size="md" />
          </Link>
          <LockinMascot size={52} />
        </div>

        <div className="folder-tab-shell">
          <div className="folder-tab-ear bg-[var(--lime)] text-[var(--lime-ink)]">
            {mode === 'signup' ? 'New Workspace' : 'Welcome Back'}
          </div>
          <div className="folder-tab-body p-6 sm:p-8">
            <h1 className="font-display text-2xl sm:text-3xl text-[var(--ink)] mb-1.5">
              {mode === 'signup' ? 'Create your memory vault' : 'Log in to your radar'}
            </h1>
            <p className="text-sm text-[var(--ink-muted)] mb-6">
              {mode === 'signup'
                ? 'Your folders, notes, videos, and FSRS schedule stay completely private to your account.'
                : 'Pick up right where your forgetting curve left off.'}
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-sm font-medium mb-1">
                    Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Lind"
                    className="w-full rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-sm font-medium mb-1">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-sm font-medium mb-1">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                  className="w-full rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
                />
              </div>

              {mode === 'signup' && turnstileSiteKey && (
                <div ref={turnstileRef} className="pt-1" />
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-[var(--vermilion)] bg-[var(--vermilion-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--vermilion)]"
                >
                  {error}
                </div>
              )}

              <KineticButton type="submit" disabled={submitting} size="md" className="w-full">
                {submitting
                  ? 'Working…'
                  : mode === 'signup'
                    ? 'Create account & launch'
                    : 'Sign in'}
              </KineticButton>
            </form>

            {googleOAuthEnabled && (
              <div className="mt-4">
                <a
                  href="/api/auth/google"
                  className="btn-ghost w-full py-2.5 text-sm font-semibold border-[var(--border-ink)]"
                >
                  Continue with Google
                </a>
              </div>
            )}

            <div className="mt-5 pt-5 border-t border-[var(--border-soft)] text-center text-sm text-[var(--ink-muted)]">
              {mode === 'signup' ? (
                <>
                  Already have an account?{' '}
                  <Link to="/login" className="font-semibold text-[var(--ink)] underline">
                    Log in
                  </Link>
                </>
              ) : (
                <>
                  New to {BRAND.name}?{' '}
                  <Link to="/signup" className="font-semibold text-[var(--ink)] underline">
                    Create a free workspace
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
