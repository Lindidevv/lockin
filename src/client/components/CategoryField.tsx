import { useState, type FormEvent } from 'react';
import { categoryOf, distinctNames } from '../../shared/naming';
import type { FolderWithHealth } from '../../shared/types';
import { api, ApiError } from '../lib/api';

/** The category a topic is shown under. It is chosen when the topic is made, and can be changed here. */
export function CategoryField({ topic, onChange }: { topic: FolderWithHealth; onChange: (category: string) => void }) {
  const [names, setNames] = useState<string[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function edit() {
    setText(categoryOf(topic));
    setNames([]);
    // Only suggestions, so typing does not wait for them.
    api
      .listFolders()
      .then((r) => setNames((open) => open && distinctNames(r.folders.map(categoryOf))))
      .catch(() => {});
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onChange((await api.setCategory(topic.id, text.trim())).category);
      setNames(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The category was not saved. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return names ? (
    <form className="exam" onSubmit={save}>
      <label htmlFor="category">Category</label>
      <input id="category" type="text" required autoFocus maxLength={40} list="categories" value={text} onChange={(e) => setText(e.target.value)} />
      <datalist id="categories">
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <button type="submit" className="btn-ghost" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
      <button type="button" className="btn-ghost" onClick={() => setNames(null)}>
        Cancel
      </button>
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
    </form>
  ) : (
    <p className="exam">
      <b>Category</b> <span>{categoryOf(topic)}</span>
      <button type="button" className="btn-ghost" onClick={edit}>
        Change<span className="sr-only"> the category</span>
      </button>
    </p>
  );
}
