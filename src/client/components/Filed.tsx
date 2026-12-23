import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Saved } from '../../shared/learn';
import { categoryOf, distinctNames } from '../../shared/naming';
import type { FolderWithHealth } from '../../shared/types';
import { api, ApiError } from '../lib/api';
import { onDay } from '../lib/plain';
import { TopicOptions } from './TopicOptions';

const NEW = 'new';

/** Where a lesson was filed by itself and when it was learned, with a way to put it somewhere better. */
export function Filed({ saved, learnedAt, onMoved }: { saved: Saved; learnedAt: number; onMoved: (saved: Saved) => void }) {
  const [topics, setTopics] = useState<FolderWithHealth[] | null>(null);
  const [to, setTo] = useState(saved.folderId);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose() {
    setError(null);
    try {
      setTopics((await api.listFolders()).folders);
      setTo(saved.folderId);
    } catch {
      setError('Your topics could not be loaded. Try again.');
    }
  }
  async function move(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const moved = (await api.moveNote(saved.noteId, to === NEW ? { topic: name.trim(), category: category.trim() } : { folderId: to })).saved;
      onMoved({ ...saved, ...moved });
      setTopics(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'It was not moved. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lesson-from">
      <p role="status">
        Learned {onDay(learnedAt)}. Filed in{' '}
        <Link className="text-link" to={`/app/folders/${saved.folderId}`}>
          {saved.folderName}
        </Link>
        {saved.related.length > 0 && `, joined to ${saved.related.slice(0, 3).join(', ')}`}.
      </p>
      {!topics ? (
        <button type="button" className="text-link filed-change" onClick={() => void choose()}>
          File it somewhere else
        </button>
      ) : (
        <form className="mind-form filed" onSubmit={move}>
          <label>
            Topic
            <select autoFocus value={to} onChange={(e) => setTo(e.target.value)}>
              <TopicOptions topics={topics} />
              <option value={NEW}>A new topic</option>
            </select>
          </label>
          {to === NEW && (
            <>
              <label>
                Name of the topic
                <input type="text" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                Category
                <input type="text" required maxLength={40} list="filed-categories" value={category} onChange={(e) => setCategory(e.target.value)} />
              </label>
              <datalist id="filed-categories">
                {distinctNames(topics.map(categoryOf)).map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </>
          )}
          <div className="ask-actions">
            <button type="submit" className="btn-lime" disabled={busy || to === saved.folderId}>
              {busy ? 'Moving…' : 'Move it'}
            </button>
            <button type="button" className="btn-ghost" onClick={() => setTopics(null)}>
              Leave it
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
    </div>
  );
}
