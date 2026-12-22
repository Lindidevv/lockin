import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { KineticButton } from '../components/KineticButton';
import { LockinWordmark } from '../components/LockinMascot';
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

  const signup = mode === 'signup';

  return (
    <div className="gate">
      <header className="gate-bar">
        <Link to="/">
          <LockinWordmark size="md" />
        </Link>
        <div>
          <Link to={signup ? '/login' : '/signup'} className="text-link">
            {signup ? 'Log in instead' : 'Create an account'}
          </Link>
        </div>
      </header>
      <main className="gate-auth">
        <div>
          <h1>{signup ? 'Make room to remember.' : 'Step back in.'}</h1>
          <p className="lede">
            {signup
              ? 'Your topics, notes, videos and review schedule stay private to your account.'
              : 'Your topics are where you left them.'}
          </p>

          <form onSubmit={handleSubmit}>
            {signup && (
              <label className="field">
                Name
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <label className="field">
              Email
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="field">
              Password
              <input
                type="password"
                required
                minLength={8}
                autoComplete={signup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={signup ? 'At least 8 characters' : undefined}
              />
            </label>

            {signup && turnstileSiteKey && <div ref={turnstileRef} />}

            {error && (
              <p role="alert" className="mind-error" style={{ margin: 0 }}>
                {error}
              </p>
            )}

            <KineticButton type="submit" disabled={submitting} size="lg" className="w-full">
              {submitting ? 'Opening…' : signup ? 'Create account' : 'Log in'}
            </KineticButton>
            {googleOAuthEnabled && (
              <a href="/api/auth/google" className="btn-ghost">
                Continue with Google
              </a>
            )}
          </form>
        </div>
      </main>
    </div>
  );
}
