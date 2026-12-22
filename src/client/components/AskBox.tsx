import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Gamepad2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';

/** Ask for a lesson or a game about anything. Both read the matching notes first. */
export function AskBox({ initial = '', noteId, compact = false }: { initial?: string; noteId?: string; compact?: boolean }) {
  const navigate = useNavigate();
  const [question, setQuestion] = useState(initial);
  const [making, setMaking] = useState<'lesson' | 'game' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function make(kind: 'lesson' | 'game') {
    if (making) return;
    if (question.trim().length < 3) {
      setError('Write what you want to understand first.');
      return;
    }
    setMaking(kind);
    setError(null);
    try {
      const payload = { question: question.trim(), noteId };
      const id = kind === 'lesson' ? (await api.createLesson(payload)).lesson.id : (await api.createGame(payload)).game.id;
      navigate(`/app/learn/${id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That did not work. Try again.');
      setMaking(null);
    }
  }

  return (
    <form
      className="ask"
      data-compact={compact}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void make('lesson');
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
            void make('lesson');
          }
        }}
        placeholder="Why do agents need memory?"
      />
      <div className="ask-actions">
        <button type="submit" className="btn-lime" disabled={making !== null}>
          <BookOpen size={16} /> {making === 'lesson' ? 'Reading your notes…' : 'Teach me'}
        </button>
        <button type="button" className="btn-ghost" disabled={making !== null} onClick={() => void make('game')}>
          <Gamepad2 size={16} /> {making === 'game' ? 'Building the game…' : 'Make it a game'}
        </button>
      </div>
      <p className="ask-note" role="status">
        {making
          ? 'This usually takes under a minute.'
          : 'The passages in your notes that match are sent to Gemini to write this.'}
      </p>
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
    </form>
  );
}
