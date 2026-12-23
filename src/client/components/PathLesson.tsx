import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { AnatomyDTO, GameDTO, LessonDTO, PathDTO } from '../../shared/learn';
import { clock, METHOD_INFO, type Method } from '../../shared/path';
import type { Proofed } from '../../shared/second-look';
import type { TodayItem } from '../../shared/today';
import { api, ApiError } from '../lib/api';
import { whenNext } from '../lib/plain';
import type { Work } from '../../shared/progress';
import { Making, MakingAll } from './Making';
import { MarkdownView } from './MarkdownView';
import { AskAbout } from './AskAbout';
import { Filed } from './Filed';
import { CheckedBy } from './CheckedBy';
import { LateChecks } from './LateChecks';
import { RecallSession, type SessionResult } from './RecallSession';

export type Piece = { lesson?: LessonDTO; game?: GameDTO; anatomy?: AnatomyDTO };
type State = 'waiting' | 'making' | 'ready' | 'failed';
type Built = { path?: PathDTO; piece?: Piece; items?: TodayItem[]; proofed?: Proofed; note?: string };

const BUSY: Record<Method, string> = {
  text: 'Writing your lesson…',
  video: 'Looking for the best videos and watching the top one…',
  pieces: 'Taking it to pieces…',
  game: 'Building the game…',
  recall: 'Writing your questions…',
};
const WORK: Record<Method, Work> = { text: 'lesson', video: 'watch', pieces: 'anatomy', game: 'game', recall: 'recall' };
const said = (err: unknown) => (err instanceof ApiError ? err.message : 'That did not work. Try again.');

/** Steps being made right now. Leaving the page and coming back joins the work instead of paying for it twice. */
const underway = new Map<string, Promise<Built>>();

const finding = new Map<string, Promise<PathDTO>>();
/** The videos to choose from. A link the student brought still gets others beside it. */
function findOnce(path: PathDTO): Promise<PathDTO> {
  if (path.videos.some((v) => v.videoId !== path.videoId) || path.watched) return Promise.resolve(path);
  const going = finding.get(path.id) ?? api.findVideos(path.id).then((r) => r.path).finally(() => finding.delete(path.id));
  finding.set(path.id, going);
  return going;
}

async function make(path: PathDTO, method: Method): Promise<Built> {
  if (method === 'recall') return api.pathRecall(path.id);
  if (method === 'video') {
    const found = await findOnce(path);
    if (found.watched || !found.videos[0]) return { path: found };
    // When the best one cannot be watched, the next may be. The one the student brought is never swapped for another.
    let note = '';
    for (const video of found.videos.slice(0, path.videoId ? 1 : 3)) {
      try {
        return await api.watchVideo(found.id, video.videoId, video.title);
      } catch (err) {
        note = said(err);
        // Today's allowance is used up, or there is no key: another video changes nothing.
        if (!(err instanceof ApiError) || err.status !== 502 || /used up|at once/.test(note)) break;
      }
    }
    // The videos are still worth having when nobody could watch one for the student.
    return { path: found, note: `No video could be watched for its key moments. ${note}` };
  }
  const have = path.made[method];
  if (have) return { piece: await api.getLesson(have) };
  // Once a video has been watched, its summary is on the lesson's own note, so the rest builds on it.
  const ask = { question: path.question || path.title, fromId: path.id, noteId: path.watched ? path.saved?.noteId : path.noteId };
  if (method === 'text') return { piece: await api.createLesson(ask) };
  if (method === 'pieces') return { piece: await api.createAnatomy(ask) };
  return { piece: await api.createGame(ask) };
}

function makeOnce(path: PathDTO, method: Method): Promise<Built> {
  const key = `${path.id}:${method}`;
  const going = underway.get(key) ?? make(path, method).finally(() => underway.delete(key));
  underway.set(key, going);
  return going;
}

/** One lesson put together from the ways the student picked. Later steps are made while the first is being read. */
export function PathLesson({ start, piece }: { start: PathDTO; piece: (found: Piece, keep: boolean) => ReactNode }) {
  const [path, setPath] = useState(start);
  const latest = useRef(start);
  const { methods } = start;
  const [states, setStates] = useState<Partial<Record<Method, State>>>({});
  const [built, setBuilt] = useState<Partial<Record<Method, Built>>>({});
  const [errors, setErrors] = useState<Partial<Record<Method, string>>>({});
  const [open, setOpen] = useState<Method>(methods[0]);
  const stepRef = useRef<HTMLDivElement | null>(null);
  const here = useRef(true);
  const [reading, setReading] = useState(false);

  function take(newer: PathDTO) {
    latest.current = newer;
    setPath(newer);
  }

  async function build(method: Method) {
    setStates((s) => ({ ...s, [method]: 'making' }));
    try {
      const done = await makeOnce(latest.current, method);
      if (!here.current) return;
      if (done.path) take(done.path);
      setBuilt((b) => ({ ...b, [method]: done }));
      setStates((s) => ({ ...s, [method]: 'ready' }));
    } catch (err) {
      if (!here.current) return;
      setErrors((e) => ({ ...e, [method]: said(err) }));
      setStates((s) => ({ ...s, [method]: 'failed' }));
    }
  }

  // Made side by side. Only a link the student brought comes first, because the rest is about it, and the questions last, because they ask about the rest.
  useEffect(() => {
    here.current = true;
    let stop = false;
    if (methods.includes('video')) {
      // Playable long before the AI has finished watching, and before the steps in front of it are made.
      findOnce(start)
        .then(({ videos }) => {
          if (stop || latest.current.watched) return;
          take({ ...latest.current, videos });
        })
        .catch(() => {});
    }
    void (async () => {
      const first = Boolean(start.videoId && !start.watched);
      if (first) {
        setReading(true);
        if (methods.includes('video')) await build('video');
        else {
          // Their link is what the lesson is about, even when they chose not to watch it.
          const seen = await makeOnce(start, 'video').catch(() => null);
          if (!stop && seen?.path) take(seen.path);
        }
        if (stop) return;
        setReading(false);
      }
      await Promise.all(methods.filter((m) => m !== 'recall' && !(first && m === 'video')).map(build));
      if (!stop && methods.includes('recall')) await build('recall');
    })();
    return () => {
      stop = true;
      here.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function go(method: Method) {
    setOpen(method);
    requestAnimationFrame(() => {
      stepRef.current?.focus({ preventScroll: true });
      stepRef.current?.scrollIntoView({ block: 'start' });
    });
  }

  const keep = !methods.includes('recall');
  const parts = [
    ...(reading && !methods.includes('video') ? [{ work: 'watch' as const, state: 'making' as const }] : []),
    ...methods.map((m) => ({ work: WORK[m], state: states[m] ?? ('waiting' as const) })),
  ];
  return (
    <>
      <h1>{path.title}</h1>
      <p className="lesson-lede">{path.why}</p>
      {path.unread.length > 0 && <p className="ask-note">Not everything you brought was read. {path.unread.join(' ')}</p>}
      {parts.length > 1 && parts.some((p) => p.state === 'waiting' || p.state === 'making') && <MakingAll label="Making your lesson." parts={parts} />}
      {methods.length > 1 && (
        <nav aria-label="Steps of this lesson">
          <ol className="steps">
            {methods.map((m) => (
              <li key={m}>
                <button type="button" aria-current={open === m ? 'step' : undefined} data-state={states[m] ?? 'waiting'} onClick={() => go(m)}>
                  {METHOD_INFO[m].label}
                  <small>{states[m] === 'ready' ? 'Ready' : states[m] === 'failed' ? 'Did not work' : states[m] === 'making' ? 'Being made' : 'Waiting'}</small>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div ref={stepRef} tabIndex={-1} className="step" role="group" aria-label={METHOD_INFO[open].label}>
        {methods.map((m, i) => {
          const done = built[m];
          const next = methods[i + 1];
          return (
            // Steps stay mounted while hidden, so nothing typed or played is lost.
            <div key={m} data-way={m} hidden={open !== m}>
              {states[m] === 'failed' ? (
                <div className="step-wait">
                  <p role="alert">{errors[m]}</p>
                  <button type="button" className="btn-lime" onClick={() => void build(m)}>
                    Try again
                  </button>
                </div>
              ) : m === 'video' && path.videos.length > 0 ? (
                <Videos
                  key={done ? 'done' : 'early'}
                  path={path}
                  note={done?.note}
                  watching={states[m] === 'making'}
                  onPath={take}
                />
              ) : !done || states[m] !== 'ready' ? (
                <div className="step-wait">
                  {states[m] === 'making' ? (
                    <Making work={WORK[m]} label={BUSY[m]} />
                  ) : reading ? (
                    <Making work="watch" label="Watching your video first…" />
                  ) : (
                    <p>{m === 'recall' ? 'The questions are written once the rest is ready.' : 'Starting…'}</p>
                  )}
                </div>
              ) : m === 'video' ? (
                <Videos
                  path={path}
                  note={done.note}
                  onPath={take}
                />
              ) : m === 'recall' ? (
                <>
                  <Questions items={done.items ?? []} />
                  <CheckedBy checked={path.checked} proofed={done.proofed ?? path.proofed} />
                </>
              ) : (
                done.piece && piece(done.piece, keep)
              )}
              {m === 'video' && path.watched && <AskAbout lessonId={path.id} />}
              {next && (
                <button type="button" className="btn-ghost step-next" onClick={() => go(next)}>
                  Next: {METHOD_INFO[next].label.toLowerCase()}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {path.saved && (
        <Filed saved={path.saved} learnedAt={path.createdAt} onMoved={(saved) => take({ ...latest.current, saved })} />
      )}
    </>
  );
}

function Questions({ items }: { items: TodayItem[] }) {
  const [results, setResults] = useState<SessionResult[] | null>(null);
  if (items.length === 0) return <p className="step-wait">You answered these a short while ago. They come back in your daily revision, once there is something to remember.</p>;
  if (!results) return <RecallSession items={items} onDone={setResults} />;
  const right = results.filter((r) => r.right).length;
  const soonest = Math.min(...results.map((r) => r.nextDueAt));
  return (
    <div className="keep" role="status">
      <h2>
        {right} of {results.length} on the first try.
      </h2>
      <p>These questions are on your schedule now. The first comes back {whenNext(soonest)}, in your daily revision.</p>
      <LateChecks checks={results.map((r) => ({ id: r.item.id, front: r.item.front, grade: r.late }))} />
      <div className="ask-actions">
        <Link to="/app" className="btn-lime">
          Back to the cortex
        </Link>
      </div>
    </div>
  );
}

const ID = /(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/;

function Videos({ path, note, watching = false, onPath }: { path: PathDTO; note?: string; watching?: boolean; onPath: (p: PathDTO) => void }) {
  const [playing, setPlaying] = useState<{ videoId: string; second: number } | null>(null);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(note ?? null);
  const player = useRef<HTMLDivElement | null>(null);
  const { watched } = path;

  function play(videoId: string, second: number) {
    setPlaying({ videoId, second });
    requestAnimationFrame(() => player.current?.scrollIntoView({ block: 'nearest' }));
  }
  async function study(videoId: string, title?: string) {
    if (busy) return;
    setBusy(videoId);
    setError(null);
    try {
      onPath((await api.watchVideo(path.id, videoId, title)).path);
      setLink('');
    } catch (err) {
      setError(said(err));
    } finally {
      setBusy(null);
    }
  }
  function own(e: FormEvent) {
    e.preventDefault();
    const videoId = link.match(ID)?.[1];
    if (videoId) void study(videoId);
    else setError('Paste a link to a public YouTube video.');
  }

  const shown = playing ?? (path.videos[0] ? { videoId: watched?.videoId ?? path.videos[0].videoId, second: 0 } : null);
  return (
    <section className="watch">
      <h2>{path.videos.length > 0 ? 'Watch these' : 'No video yet'}</h2>
      {shown && (
        <div ref={player} className="watch-player">
          <iframe
            key={`${shown.videoId}:${shown.second}`}
            src={`https://www.youtube-nocookie.com/embed/${shown.videoId}?start=${shown.second}&rel=0${playing ? '&autoplay=1' : ''}`}
            title={path.videos.find((v) => v.videoId === shown.videoId)?.title ?? 'Video'}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      )}
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
      {busy && <Making work="watch" label="Watching the video for its key moments." />}
      {watching && !watched && (
        <Making work="watch" label="Finding the moments worth seeing. You can start watching." />
      )}
      {watched && watched.moments.length > 0 && (
        <>
          <h3>Moments worth seeing</h3>
          <ol className="moments">
            {watched.moments.map((m) => (
              <li key={m.second}>
                <button type="button" onClick={() => play(watched.videoId, m.second)}>
                  {path.frames.includes(m.second) && <img src={`/api/frames/${watched.videoId}/${m.second}`} alt={m.visual || m.label} loading="lazy" />}
                  <span>
                    <b>
                      {clock(m.second)} {m.label}
                    </b>
                    <span>{m.concept}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      {watched?.summary && (
        <details>
          <summary>What the video says</summary>
          <MarkdownView content={watched.summary} />
        </details>
      )}
      {path.videos.length > 0 && (
        <>
          <h3>Recommended for you</h3>
          <ul className="recommended">
            {path.videos.map((v) => (
              <li key={v.videoId}>
                <div>
                  <b>{v.title}</b>
                  <span>{[v.channel, v.length].filter(Boolean).join(', ')}</span>
                  {v.why && <p>{v.why}</p>}
                </div>
                <div className="ask-actions">
                  <button type="button" className="btn-ghost" onClick={() => play(v.videoId, 0)}>
                    Play<span className="sr-only"> {v.title}</span>
                  </button>
                  {watched?.videoId !== v.videoId && (
                    <button type="button" className="btn-ghost" disabled={busy !== null} onClick={() => void study(v.videoId, v.title)}>
                      {busy === v.videoId ? 'Watching it…' : 'Find its key moments'}
                      <span className="sr-only"> in {v.title}</span>
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {path.videos.length === 0 && (
        <p>
          YouTube did not answer this time. If the helper on your PC is set up, it will add videos here.{' '}
          <a className="text-link" target="_blank" rel="noreferrer" href={`https://www.youtube.com/results?search_query=${encodeURIComponent(path.videoQuery || path.title)}`}>
            Search YouTube yourself
          </a>
        </p>
      )}
      <form className="watch-own" onSubmit={own}>
        <label htmlFor="own-video">Know a better video? Paste its link</label>
        <div>
          <input id="own-video" type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
          <button type="submit" className="btn-ghost" disabled={busy !== null || !link.trim()}>
            {busy ? 'Watching it…' : 'Use this one'}
          </button>
        </div>
      </form>
    </section>
  );
}
