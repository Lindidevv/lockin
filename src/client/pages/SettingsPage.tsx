import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, Shield, Terminal, Trash2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { HomeScreenHint } from '../components/HomeScreenHint';
import { useAuth } from '../lib/auth-context';

export function SettingsPage() {
  const { user, setUser } = useAuth();
  const [dailyCap, setDailyCap] = useState(user?.dailyNewCardCap ?? 20);
  const [decayPct, setDecayPct] = useState(Math.round((user?.decayThreshold ?? 0.75) * 100));
  const [byokInput, setByokInput] = useState('');
  const [tokenLabel, setTokenLabel] = useState('Obsidian Vault Sync');
  const [tokens, setTokens] = useState<
    Array<{ id: string; label: string; prefix: string; lastUsedAt: number | null; createdAt: number }>
  >([]);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    void api.listImportTokens().then((r) => setTokens(r.tokens));
  }, []);

  async function savePrefs(e: FormEvent) {
    e.preventDefault();
    const res = await api.updateSettings({
      dailyNewCardCap: dailyCap,
      decayThreshold: decayPct / 100,
    });
    setUser(res.user);
    setStatus('Study & forgetting-curve preferences updated.');
  }

  async function saveByok(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await api.saveByokKey(byokInput.trim());
      setUser(res.user);
      setByokInput('');
      setStatus('Gemini BYOK key encrypted with AES-256-GCM and stored safely.');
    } catch (err) {
      setStatus(err instanceof ApiError ? err.message : 'Failed to save key');
    }
  }

  async function generateToken(e: FormEvent) {
    e.preventDefault();
    const res = await api.createImportToken(tokenLabel.trim() || 'Obsidian CLI');
    setFreshToken(res.token);
    const list = await api.listImportTokens();
    setTokens(list.tokens);
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.com';

  return (
    <div className="max-w-3xl mx-auto space-y-7">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl text-[var(--ink)]">Settings</h1>
        <p className="text-sm text-[var(--ink-muted)]">
          Control your FSRS workload, bring your own Gemini key, and connect your local Obsidian
          vault privately.
        </p>
      </div>

      {status && (
        <div className="rounded-xl border border-[var(--border-ink)] bg-[var(--lime)] px-4 py-2.5 text-sm font-semibold text-[var(--lime-ink)]">
          {status}
        </div>
      )}

      <HomeScreenHint />

      {/* FSRS Preferences */}
      <form
        onSubmit={savePrefs}
        className="rounded-2xl border border-[var(--border-ink)] bg-[var(--paper-elevated)] p-6 space-y-4"
      >
        <h2 className="font-display text-lg">Recall schedule</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="daily-cap" className="block text-xs font-semibold mb-1">
              Daily new-card cap (prevents backlog burnout)
            </label>
            <input
              type="number"
              id="daily-cap"
              min={5}
              max={100}
              value={dailyCap}
              onChange={(e) => setDailyCap(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="decay-pct" className="block text-xs font-semibold mb-1">
              Warn me when a topic drops below {decayPct}%
            </label>
            <input
              type="range"
              id="decay-pct"
              min={50}
              max={90}
              value={decayPct}
              onChange={(e) => setDecayPct(Number(e.target.value))}
              className="w-full accent-[var(--vermilion)] mt-2"
            />
          </div>
        </div>
        <button type="submit" className="btn-lime text-xs py-2.5 px-4">
          Save study settings
        </button>
      </form>

      {/* AES-GCM BYOK Gemini Key */}
      <section className="rounded-2xl border border-[var(--border-ink)] bg-[var(--paper-elevated)] p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound size={18} />
            <h2 className="font-display text-lg">Bring Your Own Gemini API Key (Optional)</h2>
          </div>
          {user?.hasByokKey && (
            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold px-2.5 py-1 rounded bg-[var(--lime)] text-[var(--lime-ink)]">
              <Shield size={12} />
              Active (••••{user.geminiKeyLast4})
            </span>
          )}
        </div>
        <p className="text-xs text-[var(--ink-muted)]">
          Unlock unlimited video watching and quiz synthesis using your own Google AI Studio key.
          Encrypted at rest with AES-256-GCM; never logged or returned to the browser.
        </p>

        <form onSubmit={saveByok} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="password"
            aria-label="Gemini API key"
            required
            value={byokInput}
            onChange={(e) => setByokInput(e.target.value)}
            placeholder="AIza..."
            className="flex-1 rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3.5 py-2 text-sm font-mono"
          />
          <button type="submit" className="btn-ink text-xs py-2.5 px-4">
            Encrypt &amp; Save
          </button>
          {user?.hasByokKey && (
            <button
              type="button"
              onClick={async () => {
                const res = await api.deleteByokKey();
                setUser(res.user);
                setStatus('Removed BYOK key.');
              }}
              className="btn-ghost text-xs py-2.5 px-3"
            >
              Remove
            </button>
          )}
        </form>
      </section>

      {/* Private Obsidian Cortex Importer Tokens */}
      <section className="rounded-2xl border border-[var(--border-ink)] bg-[var(--paper-elevated)] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal size={18} />
          <h2 className="font-display text-lg">Private Obsidian Cortex Sync</h2>
        </div>
        <p className="text-xs text-[var(--ink-muted)]">
          Generate a hashed, user-scoped import token to sync your local Markdown or Obsidian vault
          privately into <strong>your account only</strong>.
        </p>

        <form onSubmit={generateToken} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            aria-label="Import token name"
            value={tokenLabel}
            onChange={(e) => setTokenLabel(e.target.value)}
            className="flex-1 rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3.5 py-2 text-sm"
          />
          <button type="submit" className="btn-lime text-xs py-2.5 px-4">
            Generate Import Token
          </button>
        </form>

        {freshToken && (
          <div className="rounded-2xl bg-[var(--code-bg)] text-[var(--code-fg)] p-4 space-y-2 text-xs">
            <div className="text-[var(--lime)] font-bold">
              Copy now: this token will never be shown again.
            </div>
            <div className="break-all select-all">{freshToken}</div>
            <div className="pt-2 border-t border-white/15 text-white/80">
              Run on your PC:
              <pre className="mt-1 whitespace-pre-wrap text-xs text-[var(--lime)]">
                {`node tools/import-obsidian.mjs --url "${origin}" --token "${freshToken}" --vault "/path/to/your-vault"`}
              </pre>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(freshToken);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/15 hover:bg-white/25 cursor-pointer"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied token' : 'Copy token'}
            </button>
          </div>
        )}

        {tokens.length > 0 && (
          <div className="space-y-2 pt-2">
            {tokens.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold">{t.label}</span>{' '}
                  <span className="font-mono text-[var(--ink-subtle)]">({t.prefix}…)</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await api.deleteImportToken(t.id);
                    setTokens((prev) => prev.filter((x) => x.id !== t.id));
                  }}
                  aria-label="Revoke import token"
                  className="p-1 text-[var(--ink-subtle)] hover:text-[var(--vermilion)] cursor-pointer"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
