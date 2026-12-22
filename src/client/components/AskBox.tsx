import { useState, type FormEvent } from 'react';
import { BookOpen, Boxes, Compass, Gamepad2 } from 'lucide-react';
import type { PieceKind } from '../../shared/learn';
import type { Advice } from '../../shared/path';
import { api, ApiError } from '../lib/api';
import { useMake } from '../lib/use-make';
import { WayPicker } from './WayPicker';

/** Name anything to learn. The AI ranks the ways to learn it, or the student goes straight to one of them. */
export function AskBox({ initial = '', noteId, compact = false }: { initial?: string; noteId?: string; compact?: boolean }) {
  const [question, setQuestion] = useState(initial);
  const { make, making, error } = useMake();
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [thinking, setThinking] = useState(false);
  const [unread, setUnread] = useState<string | null>(null);
  const busy = thinking || making !== null;
  const ask = (kind: PieceKind) => void make(kind, { question, noteId });

  async function advise() {
    if (busy) return;
    if (question.trim().length < 3) {
      setUnread('Write what you want to understand first.');
      return;
    }
    setThinking(true);
    setUnread(null);
    try {
      setAdvice((await api.adviseMethods({ question: question.trim(), noteId })).advice);
    } catch (err) {
      setUnread(err instanceof ApiError ? err.message : 'That did not work. Try again.');
    } finally {
      setThinking(false);
    }
  }

  if (advice) return <WayPicker advice={advice} question={question.trim()} noteId={noteId} onBack={() => setAdvice(null)} />;

  return (
    <form
      className="ask"
      data-compact={compact}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void advise();
      }}
    >
      <label htmlFor="ask-question">{compact ? 'Learn something from these notes' : 'What do you want to understand?'}</label>
      <textarea
        id="ask-question"
        rows={compact ? 2 : 3}
        maxLength={500}
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void advise();
          }
        }}
        placeholder="Why do agents need memory? You can paste a YouTube link too."
      />
      <div className="ask-actions">
        <button type="submit" className="btn-lime" disabled={busy}>
          <Compass size={16} /> {thinking ? 'Working out how…' : 'Find the best way to learn it'}
        </button>
      </div>
      {/* A video has to be watched before anything can be made from it, so its link goes through the choice of ways. */}
      <div className="ask-actions ask-direct" hidden={/youtu\.?be/i.test(question)}>
        <span>Or go straight to</span>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => ask('lesson')}>
          <BookOpen size={16} /> {making === 'lesson' ? 'Reading your notes…' : 'a lesson'}
        </button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => ask('anatomy')}>
          <Boxes size={16} /> {making === 'anatomy' ? 'Taking it apart…' : 'the pieces'}
        </button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => ask('game')}>
          <Gamepad2 size={16} /> {making === 'game' ? 'Building the game…' : 'a game'}
        </button>
      </div>
      <p className="ask-note" role="status">
        {making
          ? 'This usually takes about a minute.'
          : 'The passages in your notes that match are sent to Gemini to write this. It is saved to your cortex by itself.'}
      </p>
      {(unread ?? error) && (
        <p role="alert" className="mind-error">
          {unread ?? error}
        </p>
      )}
    </form>
  );
}
