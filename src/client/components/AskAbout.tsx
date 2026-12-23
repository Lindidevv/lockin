import { useEffect, useId, useState, type FormEvent } from 'react';
import type { AskDTO } from '../../shared/learn';
import { api, ApiError } from '../lib/api';
import { Making } from './Making';
import { MarkdownView } from './MarkdownView';
import { SpeakButton } from './SpeakButton';

const LONGEST = 1000;
const said = (err: unknown) => (err instanceof ApiError ? err.message : 'That did not work. Try again.');

/** Anything still unclear, asked right where it came up. An answer worth remembering becomes a card. */
export function AskAbout({ lessonId }: { lessonId: string }) {
  const id = useId();
  const [asks, setAsks] = useState<AskDTO[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    api
      .asks(lessonId)
      .then((r) => !gone && setAsks((now) => [...r.asks.filter((a) => !now.some((n) => n.id === a.id)), ...now]))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [lessonId]);

  async function ask(e: FormEvent) {
    e.preventDefault();
    const question = text.trim();
    if (busy || speaking || question.length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const { ask: answered } = await api.ask(lessonId, question);
      setAsks((now) => [...now, answered]);
      setText('');
    } catch (err) {
      setError(said(err));
    } finally {
      setBusy(false);
    }
  }
  async function keep(askId: string) {
    setError(null);
    try {
      await api.keepAsk(askId);
      setAsks((now) => now.map((a) => (a.id === askId ? { ...a, kept: true } : a)));
    } catch (err) {
      setError(said(err));
    }
  }

  return (
    <section className="ask-about" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Something unclear?</h2>
      {asks.length > 0 && (
        <ol aria-live="polite">
          {asks.map((a) => (
            <li key={a.id}>
              <h3>{a.question}</h3>
              <MarkdownView content={a.answer} />
              {a.kept ? (
                <p>It is a card now, and comes back in your revision.</p>
              ) : (
                a.card && (
                  <button type="button" className="btn-ghost" onClick={() => void keep(a.id)}>
                    Remember this<span className="sr-only">: {a.card.front}</span>
                  </button>
                )
              )}
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={ask}>
        <label htmlFor={`${id}-box`}>{asks.length > 0 ? 'Ask the next thing' : 'Ask about this lesson'}</label>
        <textarea
          id={`${id}-box`}
          rows={2}
          maxLength={LONGEST}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Why does it work that way? Can you show me another example?"
        />
        {busy && <Making work="ask" label="Working out an answer." />}
        {error && (
          <p role="alert" className="mind-error">
            {error}
          </p>
        )}
        <div className="ask-actions">
          <button type="submit" className="btn-ghost" disabled={busy || speaking || text.trim().length < 2}>
            Ask
          </button>
          <SpeakButton onText={setText} onBusy={setSpeaking} max={LONGEST} disabled={busy} />
        </div>
      </form>
    </section>
  );
}
