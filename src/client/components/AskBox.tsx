import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookOpen, Boxes, Compass, Gamepad2, Layers, Link2, Paperclip, X } from 'lucide-react';
import type { PieceKind } from '../../shared/learn';
import { useNavigate } from 'react-router-dom';
import { METHODS, type Advice } from '../../shared/path';
import { askFor, BRING_FILES, BRING_LINKS, BRING_PICTURES, BRING_TEXT, isVideo, linksIn, needsReading, type PlanTopic, type StudyPlan } from '../../shared/bring';
import { api, ApiError } from '../lib/api';
import { shrink } from '../lib/shrink';
import { useMake } from '../lib/use-make';
import { Making } from './Making';
import { SpeakButton } from './SpeakButton';
import { WayPicker } from './WayPicker';

const MAKING: Record<PieceKind, string> = { lesson: 'Writing your lesson.', anatomy: 'Taking it apart.', game: 'Building the game.' };
/** More than this cannot be sent in one go. */
const MOST_BYTES = 20 * 1024 * 1024;
interface Added {
  name: string;
  size: number;
  /** Its words, then the pictures inside it. */
  parts: File[];
  note?: string;
}
const size = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

/**
 * Name anything to learn, or drop in everything there is about it: words, files, videos and pages.
 * All of it becomes one lesson that uses every way of learning, or topics to pick from.
 */
export function AskBox({ initial = '', noteId, compact = false, onPlan }: { initial?: string; noteId?: string; compact?: boolean; onPlan?: () => void }) {
  const [text, setText] = useState(initial);
  const navigate = useNavigate();
  const [files, setFiles] = useState<Added[]>([]);
  const [opening, setOpening] = useState(0);
  const [link, setLink] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const { make, making, error } = useMake();
  const [plan, setPlan] = useState<StudyPlan | null>(null);
  const [asked, setAsked] = useState<{ question: string; noteId?: string; advice: Advice } | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [doing, setDoing] = useState<'read' | 'advise' | 'start' | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  // Reading takes a while. Whoever has moved on by then is not pulled away: the lesson waits for them in Learn.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // Opened with a topic from a study plan further down the page: come up to it.
  useEffect(() => {
    if (!initial || compact) return;
    box.current?.scrollIntoView({ block: 'center' });
    box.current?.focus({ preventScroll: true });
  }, [initial, compact]);
  const reading = needsReading(text, files.length);
  const links = linksIn(text);
  const videos = links.filter(isVideo);
  /** Something to learn from was brought, not only a question. */
  const material = reading || videos.length > 0;
  const busy = doing !== null || making !== null || opening > 0;
  const ask = (kind: PieceKind) => void make(kind, { question: text, noteId });
  const fail = (err: unknown) => setUnread(err instanceof ApiError ? err.message : 'That did not work. Check your connection and try again.');

  async function add(more: Iterable<File>) {
    const list = [...more];
    const fit = list.slice(0, Math.max(0, BRING_FILES - files.length));
    if (fit.length === 0) return setUnread(`${BRING_FILES} files is the most in one go.`);
    setOpening((n) => n + 1);
    setUnread(null);
    try {
      // Only needed once somebody adds a file.
      const { openUp } = await import('../lib/documents');
      const opened = await Promise.all(
        fit.map(async (file): Promise<Added | string> => {
          try {
            const { parts, note } = await openUp(file);
            if (parts.some((f) => f.size > MOST_BYTES && !f.type.startsWith('image/'))) return `${file.name} is over 20 MB. ${/^(video|audio)/.test(parts[0].type) ? 'Cut it shorter, or add a link to a public YouTube video.' : 'Add a smaller part of it.'}`;
            return { name: file.name, size: file.size, parts, note };
          } catch (err) {
            return err instanceof Error ? err.message : `${file.name} could not be opened.`;
          }
        }),
      );
      setFiles((had) => [...had, ...opened.filter((o) => typeof o !== 'string')].slice(0, BRING_FILES));
      const said = [...opened.filter((o) => typeof o === 'string'), ...(fit.length < list.length ? [`Only the first ${BRING_FILES} files were added.`] : [])];
      setUnread(said.join(' ') || null);
    } catch {
      setUnread('The files could not be opened. Check your connection and try again.');
    } finally {
      setOpening((n) => n - 1);
    }
  }

  function addLink() {
    const typed = (link ?? '').trim();
    const full = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
    if (!/^https?:\/\/[^\s/]+\.[a-z]{2,}(\/|\?|$)/i.test(full)) return setUnread('That is not a link. Copy it from the address bar or the Share button.');
    if (links.length >= BRING_LINKS) return setUnread(`${BRING_LINKS} links is the most in one go.`);
    if (!links.includes(full)) setText((t) => `${t.trimEnd()}${t.trim() ? '\n' : ''}${full}`);
    setLink(null);
    setUnread(null);
    box.current?.focus();
  }

  async function advise(question: string, about?: string, note: string | null = null) {
    setDoing('advise');
    setUnread(note);
    try {
      setAsked({ question, noteId: about, advice: (await api.adviseMethods({ question, noteId: about })).advice });
    } catch (err) {
      fail(err);
    } finally {
      setDoing(null);
    }
  }
  const pick = (topic: PlanTopic, note?: string | null) => advise(askFor(topic), topic.noteId, note);

  /** Says what is missing or too long, before anything is sent. */
  function wrong(): string | null {
    if (text.length > BRING_TEXT) return `That is ${text.length.toLocaleString('en-GB')} characters, and ${BRING_TEXT.toLocaleString('en-GB')} fit here. Save it as a text file and add that instead.`;
    return files.length === 0 && text.trim().length < 3 ? 'Write what you want to understand, or add a file.' : null;
  }
  async function send(one: boolean) {
    const pictures = files.flatMap((f) => f.parts.slice(1));
    const all = [...files.flatMap((f) => f.parts.slice(0, 1)), ...pictures.slice(0, BRING_PICTURES)];
    const { plan: found } = await api.bring(text.trim(), await Promise.all(all.map((f) => shrink(f))), one);
    const missed = files.flatMap((f) => f.note ?? []);
    if (pictures.length > BRING_PICTURES) missed.push(`Only the first ${BRING_PICTURES} pictures inside your documents were read.`);
    return { ...found, unread: [...missed, ...found.unread] };
  }

  /** Everything they brought and every way of learning, as one lesson. */
  async function goAll() {
    if (busy || speaking) return;
    const problem = wrong();
    if (problem) return setUnread(problem);
    setUnread(null);
    let ready: { question: string; noteId?: string; advice: Advice } | null = null;
    try {
      let about: { question: string; noteId?: string; more?: string[]; unread?: string[] } = { question: text.trim(), noteId };
      if (reading) {
        setDoing('read');
        const { topics, unread: missed } = await send(true);
        about = { question: askFor(topics[0]), noteId: topics[0].noteId, more: topics[0].more, unread: missed };
      }
      setDoing('advise');
      const { advice } = await api.adviseMethods({ question: about.question, noteId: about.noteId });
      ready = { question: about.question, noteId: about.noteId, advice: { ...advice, best: [...METHODS] } };
      setDoing('start');
      const { path } = await api.createPath({ ...about, methods: [...METHODS], advice });
      if (here.current) navigate(`/app/learn/${path.id}`);
    } catch (err) {
      fail(err);
      // It was read already. Starting it again must not mean reading it again.
      if (ready) setAsked(ready);
    } finally {
      setDoing(null);
    }
  }

  async function go() {
    if (busy || speaking) return;
    const problem = wrong();
    if (problem) return setUnread(problem);
    if (!reading) return void advise(text.trim(), noteId);
    setDoing('read');
    setUnread(null);
    try {
      const found = await send(false);
      if (found.topics.length > 1) {
        setPlan(found);
        onPlan?.();
        setDoing(null);
      } else {
        await pick(found.topics[0], found.unread.length > 0 ? `Not everything was read. ${found.unread.join(' ')}` : null);
      }
    } catch (err) {
      fail(err);
      setDoing(null);
    }
  }

  if (asked)
    return <WayPicker key={asked.advice.by} advice={asked.advice} question={asked.question} noteId={asked.noteId} onBack={() => setAsked(null)} onAgain={() => advise(asked.question, asked.noteId)} asking={doing === 'advise'} error={unread} />;
  if (plan) return <TopicPicker plan={plan} busy={doing === 'advise'} error={unread} onPick={(t) => void pick(t)} onBack={() => setPlan(null)} />;

  return (
    <form
      className="ask"
      data-compact={compact}
      data-over={over}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void (material ? goAll() : go());
      }}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        if (!busy) void add([...e.dataTransfer.files]);
      }}
    >
      <label htmlFor="ask-question">{compact ? 'Learn something from these notes' : 'What do you want to understand?'}</label>
      <div className="ask-box">
        <textarea
          id="ask-question"
          ref={box}
          rows={compact ? 2 : 4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            if (e.clipboardData.files.length === 0) return;
            e.preventDefault();
            if (!busy) void add([...e.clipboardData.files]);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void (material ? goAll() : go());
            }
          }}
          placeholder={compact ? 'Why do agents need memory?' : 'Say what you want to learn, then add anything about it: Word, PDF, slides, photos, a video link.'}
        />
        {(files.length > 0 || links.length > 0) && (
          <ul className="ask-files" aria-label="What this lesson is made from">
            {links.map((l) => (
              <li key={l}>
                <span>
                  {isVideo(l) ? 'Video' : 'Page'} <small>{l.replace(/^https?:\/\/(www\.)?/i, '')}</small>
                </span>
                <button type="button" aria-label={`Remove ${l}`} disabled={busy} onClick={() => setText((t) => t.replace(l, '').trim())}>
                  <X size={16} />
                </button>
              </li>
            ))}
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`}>
                <span>
                  {f.name} <small>{size(f.size)}</small>
                </span>
                <button type="button" aria-label={`Remove ${f.name}`} disabled={busy} onClick={() => setFiles((had) => had.filter((_, n) => n !== i))}>
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        aria-label="Files to learn from"
        onChange={(e) => {
          void add([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      {link !== null && (
        <div className="ask-link">
          <label htmlFor="ask-link">Link to a YouTube video or a page</label>
          <div>
            <input
              id="ask-link"
              type="url"
              autoFocus
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setLink(null);
                if (e.key !== 'Enter') return;
                e.preventDefault();
                addLink();
              }}
              placeholder="https://www.youtube.com/watch?v=…"
            />
            <button type="button" className="btn-ghost" onClick={addLink}>
              Add it
            </button>
          </div>
        </div>
      )}
      <div className="ask-actions">
        <button type="button" className="btn-ghost" disabled={busy || files.length >= BRING_FILES} onClick={() => picker.current?.click()}>
          <Paperclip size={16} /> {opening > 0 ? 'Opening…' : 'Add files'}
        </button>
        <button type="button" className="btn-ghost" disabled={busy} aria-expanded={link !== null} onClick={() => setLink((l) => (l === null ? '' : null))}>
          <Link2 size={16} /> Add a video or link
        </button>
        <SpeakButton onText={setText} onBusy={setSpeaking} max={BRING_TEXT} disabled={busy} />
      </div>
      <div className="ask-actions">
        <button type="submit" className="btn-lime" disabled={busy || speaking}>
          {material ? <Layers size={16} /> : <Compass size={16} />} {speaking ? 'Finish speaking first' : material ? 'Make one lesson from all of it' : 'Find the best way to learn it'}
        </button>
        {material && (
          <button type="button" className="btn-ghost" disabled={busy || speaking} onClick={() => void go()}>
            <Compass size={16} /> {reading ? 'Split it into topics' : 'Let me pick the ways'}
          </button>
        )}
      </div>
      <div className="ask-actions ask-direct" hidden={material || busy || speaking}>
        <span>Or go straight to</span>
        <button type="button" className="btn-ghost" onClick={() => void goAll()}>
          <Layers size={16} /> everything in one
        </button>
        <button type="button" className="btn-ghost" onClick={() => ask('lesson')}>
          <BookOpen size={16} /> a lesson
        </button>
        <button type="button" className="btn-ghost" onClick={() => ask('anatomy')}>
          <Boxes size={16} /> the pieces
        </button>
        <button type="button" className="btn-ghost" onClick={() => ask('game')}>
          <Gamepad2 size={16} /> a game
        </button>
      </div>
      {doing === 'read' ? (
        <Making work="bring" label="Reading everything you brought." />
      ) : doing ? (
        <Making work="advise" label="Working out the best way to learn it." />
      ) : making ? (
        <Making work={making} label={MAKING[making]} />
      ) : (
        <p className="ask-note">
          {material
            ? `One lesson: ${videos.length > 0 ? 'Gemini watches the video, then you ' : 'you '}read it, take it to pieces, play it and get tested on it. ${reading ? 'All of this is sent to Gemini. LockIn keeps notes on it, not the files.' : ''}`
            : 'The passages in your notes that match are sent to Gemini to write this. It is saved to your cortex by itself.'}
        </p>
      )}
      {(unread ?? error) && (
        <p role="alert" className="mind-error">
          {unread ?? error}
        </p>
      )}
    </form>
  );
}

/** What was found in the pile. One is learned now, and the others wait in Learn. */
function TopicPicker({ plan, busy, error, onPick, onBack }: { plan: StudyPlan; busy: boolean; error: string | null; onPick: (t: PlanTopic) => void; onBack: () => void }) {
  const [chosen, setChosen] = useState(plan.start);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="ways" aria-labelledby="topics-title">
      <h2 id="topics-title" tabIndex={-1} ref={heading}>
        {plan.topics.length} topics in {plan.title}
      </h2>
      {plan.unread.length > 0 && <p className="ask-note">Not everything was read. {plan.unread.join(' ')}</p>}
      <fieldset disabled={busy}>
        <legend>Pick the one to learn first. The others wait for you in Learn.</legend>
        {plan.topics.map((t, i) => (
          <label key={t.noteId} className="way">
            <input type="radio" name="topic" checked={chosen === i} onChange={() => setChosen(i)} />
            <span>
              <b>{t.title}</b>
              {i === plan.start && <i>Start here</i>}
              <span>{t.why}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {busy ? (
        <Making work="advise" label="Working out the best way to learn it." />
      ) : (
        <div className="ask-actions">
          <button type="button" className="btn-lime" onClick={() => onPick(plan.topics[chosen])}>
            Find the best way to learn it
          </button>
          <button type="button" className="btn-ghost" onClick={onBack}>
            Bring something else
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
    </section>
  );
}
