import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Sparkles, Trash2, Upload } from 'lucide-react';
import type { FolderWithHealth, NoteDTO, NoteOrigin } from '../../shared/types';
import { withoutFrontmatter } from '../../shared/learn';
import { Making } from './Making';
import { api, ApiError } from '../lib/api';
import { MarkdownView } from './MarkdownView';

type Say = (banner: { kind: 'ok' | 'err'; text: string } | null) => void;
type Edit = { id: string; folderId: string; title: string; body: string };
type Way = 'write' | 'paste' | 'file';

const PAGE = 20;
const MAX_FILE = 100_000;
const PASTE_FROM: { id: NoteOrigin; label: string }[] = [
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'claude', label: 'Claude' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'video', label: 'Video analysis' },
  { id: 'other', label: 'Somewhere else' },
];
const ORIGIN: Partial<Record<NoteOrigin, string>> = {
  chatgpt: 'From ChatGPT',
  claude: 'From Claude',
  gemini: 'From Gemini',
  video: 'From a video',
  other: 'Pasted',
  file: 'From a file',
  lesson: 'From a lesson',
  vault: 'From your vault',
};
const labelOf = (n: NoteDTO) => ORIGIN[n.origin] ?? (n.authorType === 'user' ? 'Written here' : 'Checked by AI');

/** The first heading or line of a pasted text, for when no title was given. */
function titleFrom(text: string): string {
  const line = withoutFrontmatter(text).split('\n').find((l) => l.trim()) ?? '';
  return line.replace(/^[#>*\-\s]+/, '').replace(/[*_`]/g, '').trim().slice(0, 90);
}

export function TopicNotes({
  folder,
  notes,
  onNote,
  reload,
  say,
}: {
  folder: FolderWithHealth;
  notes: NoteDTO[];
  onNote: (note: NoteDTO) => void;
  reload: () => Promise<void>;
  say: Say;
}) {
  const id = folder.id;
  const draftKey = `lockin_note_draft_${id}`;
  const [way, setWay] = useState<Way>('write');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [autosave, setAutosave] = useState<'idle' | 'saving' | 'saved' | 'draft' | 'failed'>('idle');
  const [from, setFrom] = useState<NoteOrigin>('chatgpt');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasted, setPasted] = useState('');
  const [wantCards, setWantCards] = useState(true);
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [peek, setPeek] = useState(false);
  /** What the server was last given for the note being edited, and the change still waiting to be sent. */
  const sent = useRef<Edit | null>(null);
  const waiting = useRef<{ edit: Edit; timer: number } | null>(null);
  const formRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => setPeek(false), [id]);

  // Restore an unsaved new note when the topic opens.
  useEffect(() => {
    if (editingId) return;
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return;
      const draft = JSON.parse(raw) as { title?: string; body?: string } | null;
      if (draft?.title || draft?.body) {
        setTitle(draft?.title ?? '');
        setBody(draft?.body ?? '');
        setAutosave('draft');
      }
    } catch {
      // ignore corrupted draft
    }
  }, [draftKey, editingId]);

  const dropWaiting = useCallback(() => {
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = null;
  }, []);

  /** Sends the waiting change now, so leaving a note never loses its last words. */
  const flush = useCallback(() => {
    const edit = waiting.current?.edit;
    dropWaiting();
    if (!edit) return;
    sent.current = edit;
    const isLatest = () => sent.current === edit;
    api
      .updateNote(edit.id, { folderId: edit.folderId, title: edit.title, contentMd: edit.body })
      .then((res) => {
        onNote(res.note);
        if (isLatest() && !waiting.current) setAutosave('saved');
      })
      .catch(() => {
        if (isLatest()) {
          sent.current = null;
          setAutosave('failed');
        } else {
          say({ kind: 'err', text: `Your last change to "${edit.title}" was not saved. Open it and try again.` });
        }
      });
  }, [dropWaiting, onNote, say]);

  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), [id]);

  // Saved notes autosave to the server, new ones stay in this browser until they are saved.
  useEffect(() => {
    if (!editingId) {
      if (!title.trim() && !body.trim()) return;
      const timer = window.setTimeout(() => {
        try {
          localStorage.setItem(draftKey, JSON.stringify({ title, body }));
          setAutosave('draft');
        } catch {
          // ignore storage quota errors
        }
      }, 600);
      return () => window.clearTimeout(timer);
    }
    dropWaiting();
    const edit: Edit = { id: editingId, folderId: id, title: title.trim(), body };
    const last = sent.current;
    if (!edit.title || (last?.id === edit.id && last.title === edit.title && last.body === edit.body)) return;
    setAutosave('saving');
    waiting.current = { edit, timer: window.setTimeout(flush, 1200) };
  }, [id, draftKey, editingId, title, body, flush, dropWaiting]);

  function clearForm() {
    sent.current = null;
    setEditingId(null);
    setTitle('');
    setBody('');
    setAutosave('idle');
  }

  async function saveWritten(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    dropWaiting();
    setBusy(true);
    say(null);
    try {
      if (editingId) await api.updateNote(editingId, { folderId: id, title: title.trim(), contentMd: body });
      else await api.createNote(id, { title: title.trim(), contentMd: body });
      try {
        if (!editingId) localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
      clearForm();
      say({ kind: 'ok', text: 'Note saved.' });
      await reload();
    } catch (err) {
      say({ kind: 'err', text: err instanceof ApiError ? err.message : 'The note was not saved. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  async function savePasted(e: FormEvent) {
    e.preventDefault();
    if (!pasted.trim() || busy) return;
    setBusy(true);
    say(null);
    try {
      const { note } = await api.createNote(id, {
        title: pasteTitle.trim() || titleFrom(pasted) || 'Pasted summary',
        contentMd: pasted.trim(),
        origin: from,
      });
      setPasted('');
      setPasteTitle('');
      let text = 'Summary saved.';
      if (wantCards) {
        try {
          const { proposed } = await api.suggestCards(note.id);
          text = `Summary saved. ${proposed} ${proposed === 1 ? 'card is' : 'cards are'} waiting for your approval.`;
        } catch (err) {
          text = `Summary saved, but no cards were made. ${err instanceof ApiError ? err.message : ''}`;
        }
      }
      say({ kind: 'ok', text });
      await reload();
    } catch (err) {
      say({ kind: 'err', text: err instanceof ApiError ? err.message : 'The summary was not saved. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length || busy) return;
    setBusy(true);
    say(null);
    const failed: string[] = [];
    let saved = 0;
    for (const file of [...files]) {
      try {
        if (!/\.(md|markdown|txt)$/i.test(file.name) || file.size > MAX_FILE) throw new Error('unsupported');
        const text = await file.text();
        if (!text.trim()) throw new Error('empty');
        await api.createNote(id, { title: file.name.replace(/\.\w+$/, '').slice(0, 160), contentMd: text, origin: 'file' });
        saved++;
      } catch {
        failed.push(file.name);
      }
    }
    say(
      failed.length
        ? { kind: 'err', text: `${saved} saved. Not saved: ${failed.join(', ')}. Use .md or .txt files with text in them, up to 100 KB.` }
        : { kind: 'ok', text: `${saved} ${saved === 1 ? 'file' : 'files'} saved as notes.` },
    );
    await reload();
    setBusy(false);
  }

  async function verify() {
    if (verifying) return;
    setVerifying(true);
    say(null);
    try {
      const res = await api.verifyFolderNotes(id);
      say({
        kind: 'ok',
        text: `Notes checked. ${res.correctionsCount} corrections and ${res.proposedCardsCount} suggested cards.`,
      });
      await reload();
    } catch (err) {
      say({ kind: 'err', text: err instanceof ApiError ? err.message : 'Your notes could not be checked. Try again.' });
    } finally {
      setVerifying(false);
    }
  }

  async function remove(note: NoteDTO) {
    if (note.id === editingId) dropWaiting();
    try {
      await api.deleteNote(note.id);
      if (note.id === editingId) clearForm();
      await reload();
    } catch (err) {
      say({ kind: 'err', text: err instanceof ApiError ? err.message : 'The note was not deleted. Try again.' });
    }
  }

  function edit(note: NoteDTO) {
    flush();
    sent.current = { id: note.id, folderId: id, title: note.title, body: note.contentMd };
    setAutosave('idle');
    setWay('write');
    setEditingId(note.id);
    setTitle(note.title);
    setBody(note.contentMd);
    formRef.current?.scrollIntoView({ block: 'center' });
  }

  const mine = notes.filter((n) => n.authorType === 'user');
  const fromAi = notes.filter((n) => n.authorType !== 'user');
  const gated = folder.dueCards > 0 && notes.length > 0 && !peek;

  return (
    <div className="notes">
      <div ref={formRef} className="notes-add">
        <div className="notes-ways" role="group" aria-label="How to add a note">
          {(
            [
              ['write', 'Write'],
              ['paste', 'Paste an AI summary'],
              ['file', 'Upload files'],
            ] as const
          ).map(([w, text]) => (
            <button key={w} type="button" aria-pressed={way === w} onClick={() => setWay(w)}>
              {text}
            </button>
          ))}
        </div>

        {way === 'write' && (
          <form onSubmit={saveWritten}>
            <label className="field">
              Title
              <input type="text" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Dijkstra vs Bellman-Ford" />
            </label>
            <label className="field">
              Note
              <textarea rows={7} required value={body} onChange={(e) => setBody(e.target.value)} placeholder="In your own words. Markdown works." />
            </label>
            <div className="notes-save">
              <button type="submit" disabled={busy} className="btn-lime">
                {busy ? 'Saving…' : editingId ? 'Update note' : 'Save note'}
              </button>
              {editingId && (
                <button type="button" className="btn-ghost" onClick={() => {
                    flush();
                    clearForm();
                  }}
                >
                  Done editing
                </button>
              )}
              <span role="status">
                {autosave === 'failed' ? 'Not saved yet. Press Update note to try again.' : autosave === 'saving' ? 'Saving…' : autosave === 'saved' ? 'Saved' : autosave === 'draft' ? 'Draft kept in this browser' : ''}
              </span>
            </div>
          </form>
        )}

        {way === 'paste' && (
          <form onSubmit={savePasted}>
            <fieldset className="notes-from">
              <legend>Where is it from?</legend>
              {PASTE_FROM.map((p) => (
                <label key={p.id} data-on={from === p.id}>
                  <input type="radio" name="from" className="sr-only" checked={from === p.id} onChange={() => setFrom(p.id)} />
                  {p.label}
                </label>
              ))}
            </fieldset>
            <label className="field">
              Summary
              <textarea rows={8} required value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste the whole answer, headings and all." />
            </label>
            <label className="field">
              Title (optional)
              <input type="text" maxLength={160} value={pasteTitle} onChange={(e) => setPasteTitle(e.target.value)} placeholder={titleFrom(pasted) || 'Taken from the first line'} />
            </label>
            <label className="notes-check">
              <input type="checkbox" checked={wantCards} onChange={(e) => setWantCards(e.target.checked)} />
              Suggest recall cards. This sends the summary to Gemini.
            </label>
            <div className="notes-save">
              <button type="submit" disabled={busy || !pasted.trim()} className="btn-lime">
                {busy ? (wantCards ? 'Saving and writing cards…' : 'Saving…') : 'Save summary'}
              </button>
            </div>
            {busy && wantCards && <Making work="recall" label="Saving, and writing cards from it." />}
          </form>
        )}

        {way === 'file' && (
          <label className="notes-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
            e.preventDefault();
            void addFiles(e.dataTransfer.files);
          }}>
            <Upload size={22} aria-hidden="true" />
            <span>{busy ? 'Saving…' : 'Choose .md or .txt files, or drop them here'}</span>
            <input
              type="file"
              className="sr-only"
              accept=".md,.markdown,.txt"
              multiple
              disabled={busy}
              onChange={(e) => {
                void addFiles(e.target.files).then(() => {
                  e.target.value = '';
                });
              }}
            />
          </label>
        )}
      </div>

      <div className="notes-shelf">
        {gated ? (
          <div className="notes-gate">
            <h2>Recall it before you reread it.</h2>
            <p>
              {folder.dueCards} {folder.dueCards === 1 ? 'card is' : 'cards are'} due here. Rereading feels like learning, but
              pulling it out of memory is what makes it last.
            </p>
            <div className="ask-actions">
              <Link to={`/app/drill?folderId=${id}`} className="btn-lime">
                Recall first
              </Link>
              <button type="button" className="btn-ghost" onClick={() => setPeek(true)}>
                Show my {notes.length === 1 ? 'note' : `${notes.length} notes`}
              </button>
            </div>
          </div>
        ) : (
          <>
            <Shelf title="Your notes" notes={mine} empty="Nothing written yet." onEdit={edit} onDelete={remove} />
            {verifying && <Making work="verify" label="Checking your notes." />}
            <Shelf
              title="From AI, videos and lessons"
              notes={fromAi}
              empty="Paste a summary, learn from a video, or have your own notes checked."
              onDelete={remove}
              action={
                mine.length > 0 && (
                  <button type="button" disabled={verifying} onClick={() => void verify()} className="btn-ghost">
                    <Sparkles size={15} /> {verifying ? 'Checking…' : 'Check my notes'}
                  </button>
                )
              }
            />
          </>
        )}
      </div>
    </div>
  );
}

function Shelf({
  title,
  notes,
  empty,
  onEdit,
  onDelete,
  action,
}: {
  title: string;
  notes: NoteDTO[];
  empty: string;
  onEdit?: (note: NoteDTO) => void;
  onDelete: (note: NoteDTO) => Promise<void>;
  action?: React.ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? notes.filter((n) => n.title.toLowerCase().includes(q) || n.contentMd.toLowerCase().includes(q)) : notes;
  }, [notes, query]);

  return (
    <section>
      <div className="notes-head">
        <h2>
          {title} <span>{notes.length}</span>
        </h2>
        {action}
      </div>
      {notes.length > 8 && (
        <input
          type="search"
          className="notes-find"
          aria-label={`Search ${title.toLowerCase()}`}
          placeholder="Search these notes"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(PAGE);
          }}
        />
      )}
      {list.length === 0 ? (
        <p className="mind-empty">{notes.length ? 'No note matches.' : empty}</p>
      ) : (
        <ul className="notes-list">
          {list.slice(0, shown).map((n) => (
            <li key={n.id} data-open={open === n.id}>
              <button type="button" aria-expanded={open === n.id} onClick={() => setOpen(open === n.id ? null : n.id)}>
                <ChevronRight size={16} aria-hidden="true" />
                <span>{n.title}</span>
                <small>{labelOf(n)}</small>
              </button>
              {open === n.id && (
                <div className="notes-body">
                  <MarkdownView content={n.contentMd} />
                  <div className="ask-actions">
                    <Link to={`/app/knowledge?note=${encodeURIComponent(n.id)}`} className="btn-ghost">
                      See its connections
                    </Link>
                    {onEdit && (
                      <button type="button" className="btn-ghost" onClick={() => onEdit(n)}>
                        Edit
                      </button>
                    )}
                    <button type="button" className="btn-ghost" onClick={() => void onDelete(n)}>
                      <Trash2 size={15} /> Delete
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {list.length > shown && (
        <button type="button" className="btn-ghost" onClick={() => setShown((s) => s + PAGE)}>
          Show {Math.min(PAGE, list.length - shown)} more
        </button>
      )}
    </section>
  );
}
