import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FolderWithHealth } from '../../shared/types';
import { api, ApiError } from '../lib/api';

interface Card {
  frontMd: string;
  backMd: string;
}

/** Saves a lesson or game into a topic as a note, along with the cards you tick. */
export function KeepBox({ lessonId, cards, suggested }: { lessonId: string; cards: Card[]; suggested?: string }) {
  const [topics, setTopics] = useState<FolderWithHealth[]>([]);
  const [topic, setTopic] = useState(suggested ?? '');
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(cards.map((_, i) => i)));
  const [saving, setSaving] = useState(false);
  const [kept, setKept] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    api
      .listFolders()
      .then((r) => {
        if (gone) return;
        setTopics(r.folders);
        setTopic((t) => (r.folders.some((f) => f.id === t) ? t : (r.folders[0]?.id ?? '')));
      })
      .catch(() => !gone && setError('Your topics could not be loaded.'));
    return () => {
      gone = true;
    };
  }, []);

  async function keep() {
    if (!topic || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.keepLesson(lessonId, { folderId: topic, cards: cards.filter((_, i) => chosen.has(i)) });
      setKept(topic);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'It was not saved. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (kept) {
    return (
      <div className="keep" role="status">
        <h2>Planted in {topics.find((t) => t.id === kept)?.name}.</h2>
        <p>
          {chosen.size > 0
            ? `${chosen.size} ${chosen.size === 1 ? 'card is' : 'cards are'} ready to recall now. The next review is set by how well you remember.`
            : 'It is saved as a note, joined to the notes it came from.'}
        </p>
        <div className="ask-actions">
          {chosen.size > 0 && (
            <Link to={`/app/drill?folderId=${kept}`} className="btn-lime">
              Recall now
            </Link>
          )}
          <Link to={`/app/folders/${kept}`} className="btn-ghost">
            Open the topic
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="keep">
      <h2>Keep it</h2>
      <p>Tick the cards worth remembering. They join your recall schedule straight away.</p>
      <ul className="keep-cards">
        {cards.map((c, i) => (
          <li key={i}>
            <label>
              <input
                type="checkbox"
                checked={chosen.has(i)}
                onChange={() =>
                  setChosen((prev) => {
                    const next = new Set(prev);
                    if (!next.delete(i)) next.add(i);
                    return next;
                  })
                }
              />
              <span>
                <b>{c.frontMd}</b>
                {c.backMd}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {topics.length === 0 ? (
        <p>
          <Link to="/app" className="text-link">
            Add a topic
          </Link>{' '}
          first, so there is somewhere to keep it.
        </p>
      ) : (
        <div className="keep-row">
          <label>
            Topic
            <select value={topic} onChange={(e) => setTopic(e.target.value)}>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn-lime" disabled={saving} onClick={() => void keep()}>
            {saving ? 'Saving…' : 'Keep it'}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
    </div>
  );
}
