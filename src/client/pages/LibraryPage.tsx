import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Search } from 'lucide-react';
import { inOrder, matches, type Library, type LibraryItem, type LibraryKind, type Sort } from '../../shared/library';
import type { TodayItem } from '../../shared/today';
import { RecallSession, type SessionResult } from '../components/RecallSession';
import { TopicOptions } from '../components/TopicOptions';
import { api, ApiError } from '../lib/api';
import { onDay, plain, whenNext } from '../lib/plain';
import { Finished } from './TodayPage';

const DAY = 86_400_000;
const PAGE = 40;
/** The server takes this many things at once, and asks about the weakest. */
const AT_ONCE = 60;
const KIND: Record<LibraryKind, string> = { path: 'Guided lesson', lesson: 'Lesson', game: 'Game', anatomy: 'Breakdown', note: 'Note', card: 'Question' };
const WHEN: Record<string, string> = { '': 'Any time', today: 'Today', week: 'Last 7 days', month: 'Last 30 days', older: 'More than 30 days ago', dates: 'Choose dates' };

function range(when: string, first: string, last: string): { from?: number; to?: number } {
  const midnight = new Date().setHours(0, 0, 0, 0);
  if (when === 'today') return { from: midnight };
  if (when === 'week') return { from: midnight - 6 * DAY };
  if (when === 'month') return { from: midnight - 29 * DAY };
  if (when === 'older') return { to: midnight - 29 * DAY - 1 };
  // Without a time zone these are read as the student's own day.
  if (when === 'dates') return { from: first ? new Date(`${first}T00:00:00`).getTime() : undefined, to: last ? new Date(`${last}T23:59:59.999`).getTime() : undefined };
  return {};
}
const where = (i: LibraryItem) => (i.lessonId ? `/app/learn/${i.lessonId}` : i.noteId ? `/app/knowledge?note=${encodeURIComponent(i.noteId)}` : `/app/folders/${i.folderId}`);
const waited = ({ week, month }: Library) => {
  const line = ({ of, held }: { of: number; held: number }, long: string) => `${held} of ${of} ${of === 1 ? 'answer' : 'answers'} still right after ${long} or more.`;
  if (week.of === 0) return 'Nothing has waited a week before being asked again yet. Once it has, you will see here how much was still there.';
  return `${line(week, 'a week')}${month.of > 0 ? ` ${line(month, 'a month')}` : ''}`;
};

/** Everything learned, by name, date and category, and a way to revise exactly what was found. */
export function LibraryPage() {
  // Kept in the address, so opening a lesson and coming back finds the same list.
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? '';
  const set = (changes: Record<string, string>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
        return next;
      },
      { replace: true },
    );
  const [text, setText] = useState(get('q'));
  const [library, setLibrary] = useState<Library | null>(null);
  const [searching, setSearching] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [showing, setShowing] = useState(PAGE);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<TodayItem[] | null>(null);
  const [results, setResults] = useState<SessionResult[] | null>(null);

  const all = get('all') === '1';
  const [category, topic, when, first, last] = [get('category'), get('topic'), get('when'), get('from'), get('to')];
  const sort = (['oldest', 'weakest'].includes(get('sort')) ? get('sort') : 'newest') as Sort;

  useEffect(() => {
    let gone = false;
    setSearching(true);
    const timer = window.setTimeout(
      () => {
        if (text.trim() !== get('q')) set({ q: text.trim() });
        api
          .library(text.trim(), all)
          .then((r) => {
            if (gone) return;
            setLibrary(r);
            setFailed(false);
          })
          .catch(() => !gone && setFailed(true))
          .finally(() => !gone && setSearching(false));
      },
      library ? 250 : 0,
    );
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, all, attempt]);

  const found = library?.items ?? [];
  const categories = useMemo(() => {
    const n = new Map<string, number>();
    for (const i of found) n.set(i.category, (n.get(i.category) ?? 0) + 1);
    return [...n].sort(([a], [b]) => a.localeCompare(b));
  }, [found]);
  const topics = useMemo(() => [...new Map(found.map((i) => [i.folderId, { id: i.folderId, name: i.topic, category: i.category, domain: '' }])).values()].sort((a, b) => a.name.localeCompare(b.name)), [found]);
  const list = useMemo(() => inOrder(found.filter((i) => matches(i, { category, topic, ...range(when, first, last) })), sort), [found, category, topic, when, first, last, sort]);
  // Only what is in sight counts, so nothing hidden by a filter is revised by surprise.
  const chosen = list.filter((i) => ticked.has(i.id));
  const toRevise = chosen.length > 0 ? chosen : list;
  const narrowed = Boolean(category || topic || when);

  async function revise() {
    if (asking) return;
    setAsking(true);
    setError(null);
    const some = inOrder(toRevise, 'weakest').slice(0, AT_ONCE);
    try {
      const r = await api.revise({
        noteIds: some.flatMap((i) => (i.cardIds.length === 0 && i.noteId ? [i.noteId] : [])),
        cardIds: some.flatMap((i) => i.cardIds).slice(0, 2000),
      });
      if (r.items.length === 0) setError('There is nothing written down to ask about these yet.');
      else {
        setItems(r.items);
        window.scrollTo(0, 0);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The questions could not be loaded. Try again.');
    } finally {
      setAsking(false);
    }
  }

  if (items) {
    return (
      <div className="lesson today-page">
        <button
          type="button"
          className="know-back"
          onClick={() => {
            setItems(null);
            setResults(null);
            setTicked(new Set());
            setAttempt((n) => n + 1);
          }}
        >
          <ArrowLeft size={16} /> Back to the library
        </button>
        {results ? (
          <Finished results={results} />
        ) : (
          <>
            <h1 className="sr-only">Revising what you chose</h1>
            <RecallSession items={items} better={[]} onDone={setResults} />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="lesson library">
      <h1>Find what you learned</h1>
      {library && <p className="lesson-lede">{waited(library)}</p>}
      <div className="know-search">
        <Search size={18} aria-hidden="true" />
        <input type="search" aria-label="Search everything you learned" placeholder="A word, a topic or a question" value={text} onChange={(e) => setText(e.target.value)} />
      </div>

      {(categories.length > 1 || category) && (
        <div className="mind-regions" role="group" aria-label="Category">
          <button type="button" aria-pressed={!category} onClick={() => set({ category: '', topic: '' })}>
            All {found.length}
          </button>
          {(categories.some(([c]) => c === category) || !category ? categories : [...categories, [category, 0] as const]).map(([c, n]) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => set({ category: c, topic: '' })}>
              {c} {n}
            </button>
          ))}
        </div>
      )}

      <div className="library-pick">
        <label>
          Learned
          <select value={when} onChange={(e) => set({ when: e.target.value, from: '', to: '' })}>
            {Object.entries(WHEN).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {when === 'dates' && (
          <>
            <label>
              From
              <input type="date" value={first} max={last || undefined} onChange={(e) => set({ from: e.target.value })} />
            </label>
            <label>
              To
              <input type="date" value={last} min={first || undefined} onChange={(e) => set({ to: e.target.value })} />
            </label>
          </>
        )}
        <label>
          Topic
          <select value={topics.some((t) => t.id === topic) ? topic : ''} onChange={(e) => set({ topic: e.target.value })}>
            <option value="">Every topic</option>
            <TopicOptions topics={topics.filter((t) => !category || t.category === category)} />
          </select>
        </label>
        <label>
          Order
          <select value={sort} onChange={(e) => set({ sort: e.target.value })}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="weakest">Weakest first</option>
          </select>
        </label>
      </div>

      {failed ? (
        <div role="alert">
          <p className="mind-error">Your library could not be searched.</p>
          <button type="button" className="btn-ghost" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : !library ? (
        <p role="status" className="mind-empty">
          Opening your library…
        </p>
      ) : (
        <>
          <div className="library-bar">
            <p role="status">{searching ? 'Searching…' : list.length === 0 ? 'Nothing here.' : `${list.length} ${list.length === 1 ? 'thing' : 'things'}${chosen.length > 0 ? `, ${chosen.length} ticked` : ''}`}</p>
            {list.length > 0 && (
              <button type="button" className="btn-lime" disabled={asking || searching} onClick={() => void revise()}>
                {asking ? 'Opening…' : chosen.length > 0 ? `Revise ${chosen.length === 1 ? 'this' : `these ${chosen.length}`}` : list.length === 1 ? 'Revise this' : 'Revise the weakest'}
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="mind-error">
              {error}
            </p>
          )}
          {list.length === 0 && !searching && (
            <p className="mind-empty">
              {text.trim() || narrowed ? 'Try another word, or a wider date or category.' : 'Lessons you make and notes you write show up here with the day you learned them.'}
            </p>
          )}
          <ul className="library-list" aria-busy={searching}>
            {list.slice(0, showing).map((i) => (
              <li key={i.id}>
                <input
                  type="checkbox"
                  aria-label={`Revise ${plain(i.title)}`}
                  checked={ticked.has(i.id)}
                  onChange={() =>
                    setTicked((prev) => {
                      const next = new Set(prev);
                      if (!next.delete(i.id)) next.add(i.id);
                      return next;
                    })
                  }
                />
                <Link to={where(i)}>
                  <b>{plain(i.title)}</b>
                  <span>
                    {i.added ? 'Added' : 'Learned'} {onDay(i.learnedAt)}
                  </span>
                  <span>
                    {KIND[i.kind]} in {i.topic}
                    {i.dueAt && `, back ${whenNext(i.dueAt)}`}
                  </span>
                </Link>
                <span className="library-held">{i.held === null ? 'Not tested' : `${i.held}% held`}</span>
              </li>
            ))}
          </ul>
          {list.length > showing && (
            <button type="button" className="btn-ghost" onClick={() => setShowing((n) => n + PAGE)}>
              Show more
            </button>
          )}
          {!text.trim() && (
            <button type="button" className="text-link library-all" aria-pressed={all} onClick={() => set({ all: all ? '' : '1' })}>
              {all ? 'Only what I learned here' : 'Show notes from my vault too'}
            </button>
          )}
        </>
      )}
    </div>
  );
}
