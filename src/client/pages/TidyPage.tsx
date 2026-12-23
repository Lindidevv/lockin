import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { inGroups, type TidyPlan } from '../../shared/library';
import { Making } from '../components/Making';
import { api, ApiError } from '../lib/api';

const said = (err: unknown) => (err instanceof ApiError ? err.message : 'That did not work. Try again.');

/** Suggests categories and better places for what is already there. Nothing moves until the student says so. */
export function TidyPage() {
  const [plan, setPlan] = useState<TidyPlan | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<'looking' | 'moving' | null>(null);
  const [done, setDone] = useState<{ topics: number; notes: number } | null>(null);
  /** What earlier groups already changed, so a retry after a failure adds to it. */
  const [sofar, setSofar] = useState({ topics: 0, notes: 0 });
  const [error, setError] = useState<string | null>(null);

  async function look() {
    setBusy('looking');
    setError(null);
    try {
      setPlan(await api.tidy());
      setSkipped(new Set());
    } catch (err) {
      setError(said(err));
    } finally {
      setBusy(null);
    }
  }
  const topics = plan?.topics.filter((t) => !skipped.has(t.folderId)) ?? [];
  const notes = plan?.notes.filter((n) => !skipped.has(n.noteId)) ?? [];
  const chosen = topics.length + notes.length;
  async function apply() {
    setBusy('moving');
    setError(null);
    try {
      const total = { ...sofar };
      for (const group of inGroups({ topics: topics.map(({ folderId, category }) => ({ folderId, category })), notes: notes.map(({ noteId, topic, category }) => ({ noteId, topic, category })) })) {
        const made = await api.applyTidy(group);
        total.topics += made.topics;
        total.notes += made.notes;
        setSofar({ ...total });
        // What is done leaves the list, so only the rest is left if a later group fails.
        const gone = new Set([...group.topics.map((t) => t.folderId), ...group.notes.map((n) => n.noteId)]);
        setPlan((prev) => prev && { topics: prev.topics.filter((t) => !gone.has(t.folderId)), notes: prev.notes.filter((n) => !gone.has(n.noteId)) });
      }
      setDone(total);
    } catch (err) {
      setError(said(err));
    } finally {
      setBusy(null);
    }
  }
  const row = (id: string, name: string, change: string) => (
    <li key={id}>
      <label>
        <input
          type="checkbox"
          className="tidy-tick"
          checked={!skipped.has(id)}
          onChange={() =>
            setSkipped((prev) => {
              const next = new Set(prev);
              if (!next.delete(id)) next.add(id);
              return next;
            })
          }
        />
        <span>
          <b>{name}</b>
          {change}
        </span>
      </label>
    </li>
  );

  return (
    <div className="lesson">
      <Link to="/app" className="know-back">
        <ArrowLeft size={16} /> Back to the cortex
      </Link>
      {done ? (
        <>
          <h1>Tidied up.</h1>
          <p className="lesson-lede">
            {[done.topics > 0 && `${done.topics} ${done.topics === 1 ? 'topic has' : 'topics have'} a category`, done.notes > 0 && `${done.notes} ${done.notes === 1 ? 'lesson has' : 'lessons have'} a better place`].filter(Boolean).join(', and ') || 'Nothing had to change'}.
          </p>
          <Link to="/app" className="btn-lime">
            See your topics
          </Link>
        </>
      ) : (
        <>
          <h1>Tidy your topics</h1>
          <p className="lesson-lede">New lessons are filed by themselves. This is for what was there before: it suggests a category for each topic, and a topic for lessons that never got one. No topic is renamed or deleted.</p>
          {plan && !busy && chosen + skipped.size === 0 && <p role="status">Everything already has its place.</p>}
          {plan && plan.topics.length > 0 && (
            <section className="keep">
              <h2>Categories</h2>
              <ul className="keep-cards">{plan.topics.map((t) => row(t.folderId, t.name, t.category === t.now ? `Stays in ${t.category}` : `From ${t.now} to ${t.category}`))}</ul>
            </section>
          )}
          {plan && plan.notes.length > 0 && (
            <section className="keep">
              <h2>Lessons without a topic</h2>
              <ul className="keep-cards">{plan.notes.map((n) => row(n.noteId, n.title, `To ${n.topic}${n.category ? `, in ${n.category}` : ''}`))}</ul>
            </section>
          )}
          {busy === 'looking' && <Making work="tidy" label="Looking through your topics." />}
          {error && (
            <p role="alert" className="mind-error">
              {error}
            </p>
          )}
          <div className="ask-actions tidy-actions">
            {!plan ? (
              <button type="button" className="btn-lime" disabled={busy !== null} onClick={() => void look()}>
                Suggest a tidy-up
              </button>
            ) : (
              chosen + skipped.size > 0 && (
                <button type="button" className="btn-lime" disabled={busy !== null || chosen === 0} onClick={() => void apply()}>
                  {busy === 'moving' ? 'Tidying…' : `Make ${chosen === 1 ? 'this change' : `these ${chosen} changes`}`}
                </button>
              )
            )}
          </div>
        </>
      )}
    </div>
  );
}
