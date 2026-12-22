import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookOpen, Boxes, Compass, Gamepad2, Paperclip, X } from 'lucide-react';
import type { PieceKind } from '../../shared/learn';
import type { Advice } from '../../shared/path';
import { askFor, BRING_ACCEPT, BRING_FILES, BRING_TEXT, needsReading, readableType, type PlanTopic, type StudyPlan } from '../../shared/bring';
import { api, ApiError } from '../lib/api';
import { shrink } from '../lib/shrink';
import { useMake } from '../lib/use-make';
import { Making } from './Making';
import { SpeakButton } from './SpeakButton';
import { WayPicker } from './WayPicker';

const MAKING: Record<PieceKind, string> = { lesson: 'Writing your lesson.', anatomy: 'Taking it apart.', game: 'Building the game.' };
const size = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

/**
 * Name anything to learn, or drop in everything there is about it. A question goes straight to the choice of ways.
 * Files, pages and long texts are read first, and become topics to pick from.
 */
export function AskBox({ initial = '', noteId, compact = false, onPlan }: { initial?: string; noteId?: string; compact?: boolean; onPlan?: () => void }) {
  const [text, setText] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const { make, making, error } = useMake();
  const [plan, setPlan] = useState<StudyPlan | null>(null);
  const [asked, setAsked] = useState<{ question: string; noteId?: string; advice: Advice } | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [doing, setDoing] = useState<'read' | 'advise' | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  // Opened with a topic from a study plan further down the page: come up to it.
  useEffect(() => {
    if (!initial || compact) return;
    box.current?.scrollIntoView({ block: 'center' });
    box.current?.focus({ preventScroll: true });
  }, [initial, compact]);
  const reading = needsReading(text, files.length);
  const busy = doing !== null || making !== null;
  const ask = (kind: PieceKind) => void make(kind, { question: text, noteId });
  const fail = (err: unknown) => setUnread(err instanceof ApiError ? err.message : 'That did not work. Check your connection and try again.');

  function add(more: Iterable<File>) {
    const list = [...more];
    const odd = list.filter((f) => !readableType(f));
    const good = list.filter((f) => readableType(f));
    setFiles((had) => [...had, ...good].slice(0, BRING_FILES));
    setUnread(odd.length > 0 ? `${odd.map((f) => f.name).join(', ')} cannot be read. Use PDFs, pictures or text files.` : files.length + good.length > BRING_FILES ? `Only the first ${BRING_FILES} files were added.` : null);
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

  async function go() {
    if (busy || speaking) return;
    if (text.length > BRING_TEXT) {
      setUnread(`That is ${text.length.toLocaleString('en-GB')} characters, and ${BRING_TEXT.toLocaleString('en-GB')} fit here. Save it as a text file and add that instead.`);
      return;
    }
    if (files.length === 0 && text.trim().length < 3) {
      setUnread('Write what you want to understand, or add a file.');
      return;
    }
    if (!reading) return void advise(text.trim(), noteId);
    setDoing('read');
    setUnread(null);
    try {
      const { plan: found } = await api.bring(text.trim(), await Promise.all(files.map(shrink)));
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
        void go();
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
        if (!busy) add(e.dataTransfer.files);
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
            if (!busy) add(e.clipboardData.files);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void go();
            }
          }}
          placeholder={compact ? 'Why do agents need memory?' : 'Ask a question, or drop everything in: PDFs, photos of your notes, links, a whole chapter.'}
        />
        {files.length > 0 && (
          <ul className="ask-files" aria-label="Files to learn from">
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
        accept={BRING_ACCEPT}
        aria-label="Files to learn from"
        onChange={(e) => {
          add(e.target.files ?? []);
          e.target.value = '';
        }}
      />
      <div className="ask-actions">
        <button type="submit" className="btn-lime" disabled={busy || speaking}>
          <Compass size={16} /> {speaking ? 'Finish speaking first' : reading ? 'Read it all and find the topics' : 'Find the best way to learn it'}
        </button>
        <button type="button" className="btn-ghost" disabled={busy || files.length >= BRING_FILES} onClick={() => picker.current?.click()}>
          <Paperclip size={16} /> Add files
        </button>
        <SpeakButton onText={setText} onBusy={setSpeaking} max={BRING_TEXT} disabled={busy} />
      </div>
      <div className="ask-actions ask-direct" hidden={reading || busy || speaking || /youtu\.?be/i.test(text)}>
        <span>Or go straight to</span>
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
      ) : doing === 'advise' ? (
        <Making work="advise" label="Working out the best way to learn it." />
      ) : making ? (
        <Making work={making} label={MAKING[making]} />
      ) : (
        <p className="ask-note">
          {reading
            ? 'All of this is sent to Gemini to be read. LockIn keeps notes on each topic, not the files.'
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
