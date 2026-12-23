import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { DOMAINS, type DomainId } from '../../shared/brand';
import { categoryOf } from '../../shared/naming';
import type { TodayPlan } from '../../shared/today';
import type { RadarSummary } from '../../shared/types';
import { HomeBelow } from '../components/HomeBelow';
import { KineticButton } from '../components/KineticButton';
import { TodayList } from '../components/TodayList';
import { TopicCell } from '../components/TopicCell';
import type { ScreenTopic } from '../cortex/engine';
import { headline, memoryState, rankTopics, regionOf, STATE_LABEL } from '../cortex/model';
import { REGION_COLOR } from '../cortex/palette';
import { useCortex } from '../cortex/stage';
import { useSceneScroll, type SceneStop } from '../cortex/useSceneScroll';
import { Making } from '../components/Making';
import { api, ApiError } from '../lib/api';
import { prepareToday } from '../lib/prepare';

const LABEL_LIMIT = 6;
const HIT_RADIUS = 30;
const LIST_LIMIT = 8;
const SCENES: Record<string, SceneStop> = {
  now: {},
  path: { turn: 0.9, tilt: 0.12, zoom: 0.9, x: 0.42 },
  known: { turn: 1.9, glass: 1, zoom: 0.84, x: 0.33 },
  fading: { turn: 2.7, tilt: -0.1, zoom: 1.1, veil: 0.62 },
};

export function RadarHomePage() {
  const navigate = useNavigate();
  const cortex = useCortex();
  const [radar, setRadar] = useState<RadarSummary | null>(null);
  const [today, setToday] = useState<TodayPlan | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [only, setOnly] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDomain, setNewDomain] = useState<DomainId>('cs');
  const [newCategory, setNewCategory] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [launchingDecay, setLaunchingDecay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const [showAll, setShowAll] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  useSceneScroll(rootRef, SCENES, radar);

  const stageRef = useRef<HTMLElement | null>(null);
  const labelRefs = useRef(new Map<string, HTMLElement>());
  const positions = useRef<ScreenTopic[]>([]);

  const loadRadar = useCallback(async () => {
    setLoadError(false);
    try {
      const data = await api.radar();
      setRadar(data);
      cortex.setTopics(data.folders);
    } catch {
      setLoadError(true);
    }
  }, [cortex]);

  useEffect(() => {
    void loadRadar();
  }, [loadRadar]);

  // Read apart from the topics, so home never waits for it. New ways to ask are written while the student looks around.
  useEffect(() => {
    let gone = false;
    api
      .today()
      .then((plan) => {
        if (gone) return;
        setToday(plan);
        if (plan.unprepared) void prepareToday();
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);

  const ranked = useMemo(() => rankTopics(radar?.folders ?? []), [radar]);
  const labelled = useMemo(() => {
    const top = ranked.slice(0, LABEL_LIMIT);
    const extra = hovered ? ranked.find((t) => t.id === hovered) : undefined;
    return extra && !top.includes(extra) ? [...top, extra] : top;
  }, [ranked, hovered]);

  // Labels follow their neurons every frame, so they are moved directly instead of through React state.
  useEffect(() => {
    cortex.track((topics) => {
      positions.current = topics;
      const stage = stageRef.current;
      if (!stage) return;
      const { top, bottom } = stage.getBoundingClientRect();
      if (bottom < 0) return;
      const width = stage.clientWidth;
      const floor = (stage.querySelector('.mind-now') as HTMLElement | null)?.offsetTop ?? Infinity;
      const rows = topics
        .filter((t) => labelRefs.current.has(t.id))
        .sort((a, b) => a.y - b.y)
        // Measure every label before moving any, so the browser lays them out once.
        .map((t) => ({ ...t, wide: labelRefs.current.get(t.id)!.offsetWidth }));
      let lastY = -Infinity;
      for (const t of rows) {
        const y = Math.max(t.y - 34, lastY + 34);
        lastY = y;
        const el = labelRefs.current.get(t.id)!;
        const right = t.x + 16 + t.wide < width;
        const x = right ? t.x + 16 : t.x - 16 - t.wide;
        el.style.transform = `translate(${x}px, ${y - top}px)`;
        // Labels never cover the headline; the same number is in the list.
        el.style.visibility = y - top + 32 > floor ? 'hidden' : 'visible';
      }
    });
    // A still cortex draws no frames, so scrolling has to ask for them.
    window.addEventListener('scroll', cortex.refresh, { passive: true });
    return () => {
      cortex.track(null);
      window.removeEventListener('scroll', cortex.refresh);
    };
  }, [cortex]);

  const point = useCallback(
    (id: string | null) => {
      setHovered(id);
      cortex.focus(id);
    },
    [cortex],
  );

  function nearest(x: number, y: number): string | null {
    let best: string | null = null;
    let bestD = HIT_RADIUS;
    for (const t of positions.current) {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < bestD) {
        bestD = d;
        best = t.id;
      }
    }
    return best;
  }

  const planned = today?.items.length ?? 0;
  const recallAt = planned > 0 ? '/app/today' : '/app/drill';
  const cardCount = (radar?.folders ?? []).reduce((n, f) => n + f.totalCards, 0);

  // Space starts recall, unless a control has focus and Space already means something there.
  useEffect(() => {
    if (cardCount === 0) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, a')) return;
      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        navigate(recallAt);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, cardCount, recallAt]);

  async function handleCreateFolder(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await api.createFolder({
        name: newName.trim(),
        domain: newDomain,
        category: newCategory.trim(),
        description: newDesc.trim(),
      });
      navigate(`/app/folders/${res.folder.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The topic was not saved. Try again.');
    } finally {
      setCreating(false);
    }
  }

  async function handleLaunchDecayQuiz(folderId?: string) {
    setLaunchingDecay(true);
    setError(null);
    try {
      const res = await api.generateQuiz({
        folderId: folderId ?? null,
        mode: 'interview',
        triggerType: 'auto_decay',
        questionCount: 5,
      });
      navigate(`/app/quizzes/${res.quiz.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The quiz could not be built. Try again.');
    } finally {
      setLaunchingDecay(false);
    }
  }

  if (!radar) {
    return (
      <div className="mind-loading" role="status">
        {loadError ? (
          <>
            <p>Your topics could not be loaded.</p>
            <button type="button" className="btn-ghost" onClick={() => void loadRadar()}>
              Try again
            </button>
          </>
        ) : (
          <p>Finding your topics…</p>
        )}
      </div>
    );
  }

  const categories = new Map<string, number>();
  for (const f of radar.folders) categories.set(categoryOf(f), (categories.get(categoryOf(f)) ?? 0) + 1);
  const visible = categories.has(only) ? ranked.filter((f) => categoryOf(f) === only) : ranked;
  // The weakest topic decides which category comes first, so what needs work stays on top.
  const groups = new Map<string, typeof ranked>();
  for (const t of showAll ? visible : visible.slice(0, LIST_LIMIT)) groups.set(categoryOf(t), [...(groups.get(categoryOf(t)) ?? []), t]);
  const weakest = radar.decayingFolders.find((f) => memoryState(f) !== 'new');
  const unlimited = radar.quota.hasByokKey || radar.quota.plan === 'admin';

  return (
    <div ref={rootRef}>
    <div className="mind" data-scene="now">
      <section
        ref={stageRef}
        className="mind-stage"
        aria-label="Today"
        style={{ cursor: hovered ? 'pointer' : undefined }}
        onPointerMove={(e) => {
          if (e.pointerType !== 'mouse') return;
          if ((e.target as HTMLElement).closest('a, button')) return;
          const id = nearest(e.clientX, e.clientY);
          if (id !== hovered) point(id);
        }}
        onPointerLeave={() => point(null)}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a, button, .mind-now')) return;
          const id = nearest(e.clientX, e.clientY);
          if (id) navigate(`/app/folders/${id}`);
        }}
      >
        <div className="mind-labels" aria-hidden="true">
          {labelled.map((t) => (
            <Link
              key={t.id}
              to={`/app/folders/${t.id}`}
              tabIndex={-1}
              ref={(el) => {
                if (el) labelRefs.current.set(t.id, el);
                else labelRefs.current.delete(t.id);
              }}
              className="mind-label"
              data-on={hovered === t.id}
              onPointerEnter={() => point(t.id)}
            >
              <span>{t.name}</span>
              <b style={{ color: REGION_COLOR[regionOf(t.domain)] }}>
                {memoryState(t) === 'new' ? 'New' : `${t.meanRetrievability}%`}
              </b>
            </Link>
          ))}
        </div>

        <div className="mind-now">
          <h1>{planned > 0 ? `${planned} ${planned === 1 ? 'thing' : 'things'} to bring back today.` : headline({ dueTotal: radar.dueTotal, topicCount: radar.folders.length, cardCount })}</h1>
          <div className="mind-actions">
            {radar.folders.length === 0 ? (
              <button type="button" className="btn-lime" onClick={() => setShowCreate(true)}>
                <Plus size={17} /> Add a topic
              </button>
            ) : (
              <KineticButton to={cardCount > 0 || planned > 0 ? recallAt : `/app/folders/${ranked[0].id}`} size="lg">
                {planned > 0 ? "Start today's revision" : cardCount === 0 ? 'Add cards' : radar.dueTotal > 0 ? 'Start recall' : 'Practise anyway'}
              </KineticButton>
            )}
            {cardCount > 0 && (
              <span className="mind-key">
                or press <kbd>Space</kbd>
              </span>
            )}
          </div>
          <dl className="mind-facts">
            <div>
              <dt>Holding</dt>
              <dd>{radar.folders.some((f) => memoryState(f) !== 'new') ? `${radar.overallRetention}%` : 'New'}</dd>
            </div>
            <div>
              <dt>Recalled today</dt>
              <dd>{radar.reviewedToday}</dd>
            </div>
            <div>
              <dt>Streak</dt>
              <dd>
                {radar.streakDays} {radar.streakDays === 1 ? 'day' : 'days'}
              </dd>
            </div>
            <div>
              <dt>Videos today</dt>
              <dd>
                {unlimited
                  ? 'No limit'
                  : `${radar.quota.videoWatchesUsed} of ${radar.quota.videoWatchesLimit}`}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="mind-topics" aria-labelledby="topics-title">
        {today && <TodayList plan={today} />}
        <div className="mind-topics-head">
          <h2 id="topics-title">Topics</h2>
          <div className="mind-topics-tools">
          {radar.folders.length > 1 && (
            <Link to="/app/tidy" className="btn-ghost">
              Tidy
            </Link>
          )}
          <button
            type="button"
            className="btn-ghost"
            aria-expanded={showCreate}
            onClick={() => setShowCreate((v) => !v)}
          >
            <Plus size={15} /> New topic
          </button>
          </div>
        </div>

        {launchingDecay && <Making work="quiz" label="Writing your quiz." />}
        {error && (
          <p role="alert" className="mind-error">
            {error}
          </p>
        )}

        {showCreate && (
          <form onSubmit={handleCreateFolder} className="mind-form">
            <label>
              Name
              <input
                type="text"
                required
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Discrete structures"
              />
            </label>
            <label>
              Region
              <select value={newDomain} onChange={(e) => setNewDomain(e.target.value as DomainId)}>
                {DOMAINS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Category (optional)
              <input type="text" maxLength={40} list="home-categories" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder="Mathematics" />
              <datalist id="home-categories">
                {[...categories.keys()].map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label>
              What is it for? (optional)
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="January exam"
              />
            </label>
            <button type="submit" disabled={creating} className="btn-lime">
              {creating ? 'Adding…' : 'Add topic'}
            </button>
          </form>
        )}

        {weakest && (
          <div className="mind-weakest">
            <p>
              <strong>{weakest.name}</strong> is fading fastest, down to {weakest.meanRetrievability}%.
            </p>
            <button
              type="button"
              className="btn-ghost"
              disabled={launchingDecay}
              onClick={() => void handleLaunchDecayQuiz(weakest.id)}
            >
              {launchingDecay ? 'Building quiz…' : 'Recover it with a quiz'}
            </button>
          </div>
        )}

        {categories.size > 1 && (
          <div className="mind-regions" role="group" aria-label="Filter by category">
            <button type="button" aria-pressed={!categories.has(only)} onClick={() => setOnly('')}>
              All {radar.folders.length}
            </button>
            {[...categories].map(([name, count]) => (
              <button key={name} type="button" aria-pressed={only === name} onClick={() => setOnly(name)}>
                {name} {count}
              </button>
            ))}
          </div>
        )}

        {visible.length === 0 ? (
          <p className="mind-empty">
            Add a topic, then give it notes, a lecture video or your own questions. You can also sync an Obsidian vault from Settings.
          </p>
        ) : (
          [...groups].map(([name, topics]) => (
          <section key={name} aria-label={name}>
          {categories.size > 1 && <h3 className="mind-group">{name}</h3>}
          <ol className="mind-list" onPointerLeave={() => point(null)}>
            {topics.map((t) => (
              <li key={t.id}>
                <Link
                  to={`/app/folders/${t.id}`}
                  data-on={hovered === t.id}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && point(t.id)}
                  onFocus={() => point(t.id)}
                  onBlur={() => point(null)}
                >
                  <TopicCell topic={t} />
                  <span className="mind-row-main">
                    <span className="mind-row-name">{t.name}</span>
                    <span className="mind-row-meta">
                      {STATE_LABEL[memoryState(t)]}
                      <span className="sr-only">, {DOMAINS.find((d) => d.id === regionOf(t.domain))?.label}</span>
                      {t.dueCards > 0 ? `, ${t.dueCards} due` : ''}
                      {t.noteCount > 0 && `, ${t.noteCount} ${t.noteCount === 1 ? 'note' : 'notes'}`}
                      {t.sourceCount > 0 && `, ${t.sourceCount} ${t.sourceCount === 1 ? 'video' : 'videos'}`}
                      {t.pendingCards > 0 ? `, ${t.pendingCards} cards to approve` : ''}
                    </span>
                  </span>
                  {memoryState(t) !== 'new' && <span className="mind-row-pct">{t.meanRetrievability}%</span>}
                </Link>
              </li>
            ))}
          </ol>
          </section>
          ))
        )}
        {!showAll && visible.length > LIST_LIMIT && (
          <button type="button" className="btn-ghost" onClick={() => setShowAll(true)}>
            Show all {visible.length} topics
          </button>
        )}
      </section>
    </div>
    {radar.folders.length > 0 && <HomeBelow radar={radar} ranked={ranked} today={today} />}
    </div>
  );
}
