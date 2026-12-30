import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { immersionExample } from '../../../examples/immersion.ts';
import dayOne from '../../../examples/xiaoxuetang-day-1.json';
import { begin, type Progress } from '../../../shared/learning.ts';
import { lessonSchema, type Lesson } from '../../../shared/lesson.ts';
import { api } from '../../lib/api';
import {
  assignments, bookId, copyOf, cover, download, keepLesson, openBook, readClassroomFile, refresh, savePage, shelf,
  type Book, type Cover, type Volume,
} from '../../lib/classroom';
import { Spot } from '../art';
import { Bar, Button, Dialog, IconButton } from '../controls';
import { Nook } from './illustrations';
import { Notebook } from './Notebook';
import { Question } from './Question';
import { useStudyDay } from './useStudyDay';
import './classroom.css';

const example = lessonSchema.parse(dayOne);
const exampleBook = cover(example, 'example');
type Session = { mode: 'practice' | 'notebook' | 'preview' | 'sample'; volume: Volume };
const preview = (lesson: Lesson): Session => ({ mode: 'preview', volume: { lesson, source: 'file', progress: begin(lesson), revision: 0 } });
const problem = (error: unknown): string => error instanceof SyntaxError ? 'Choose a lesson or backup.' :
  error instanceof Error && !(error instanceof DOMException) ? error.message : 'Can’t save on this device.';

const LessonPage = ({ initial, owner, close, review }: { initial: Session; owner: string; close: () => void; review?: ReactNode }) => {
  const [volume, setVolume] = useState(initial.volume);
  const [notebook, setNotebook] = useState(initial.mode === 'notebook');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const pending = useRef(false);
  const { lesson, progress } = volume;
  const temporary = initial.mode === 'preview' || initial.mode === 'sample';
  const change = async (next: Progress) => {
    if (pending.current) return false;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      setVolume(temporary ? { ...volume, progress: next } : await savePage(owner, volume, next));
      setNotebook(false);
      return true;
    } catch (e) {
      setError(problem(e));
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };
  const step = lesson.steps.find((one) => one.id === progress.current);
  return (
    <div className="page classroom">
      {error && <p role="alert">{error}</p>}
      {step && !notebook ? (
        <Question key={`${progress.run}:${step.id}`} lesson={lesson} progress={progress} step={step} saving={saving}
          mode={initial.mode === 'notebook' ? 'practice' : initial.mode}
          change={change} close={close} reading={reading} toggleReading={() => setReading((value) => !value)} />
      ) : temporary ? (
        <div className="sheet face"><Spot /><h1>{initial.mode === 'sample' ? 'End of sample' : 'Preview'}</h1>
          <Button look="primary" onClick={close}>{initial.mode === 'sample' ? 'Back to classroom' : 'Close preview'}</Button></div>
      ) : (
        <Notebook owner={owner} volume={volume} close={close} resume={() => setNotebook(false)}
          review={(queue) => void change(begin(lesson, progress.events, queue))} />
      )}
      {review}
    </div>
  );
};

interface Approval { revision: number; approved: boolean }
type DraftLink = Approval & Pick<Cover, 'id' | 'title' | 'locale' | 'version'> & { preview: string };

const Draft = ({ owner }: { owner: string }) => {
  const { previewId } = useParams();
  const [draft, setDraft] = useState<{ session: Session; approval: Approval }>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const path = `/api/classroom/preview/${encodeURIComponent(previewId ?? '')}`;
  useEffect(() => {
    if (owner === 'guest' || !previewId) return;
    let active = true;
    void api<Approval & { lesson: unknown }>(path, 'GET', undefined, 10_000, owner)
      .then(({ lesson, ...approval }) => { if (active) setDraft({ session: preview(lessonSchema.parse(lesson)), approval }); })
      .catch(() => { if (active) setError('This preview is no longer available.'); });
    return () => { active = false; };
  }, [owner, previewId, path]);
  if (draft) {
    const { session, approval: { approved, revision } } = draft;
    const { lesson } = session.volume;
    const decide = async () => {
      setSending(true);
      try {
        const approval = await api<Approval>(path, 'PUT', { revision, approved: !approved }, 10_000, owner);
        setDraft({ session, approval });
      } catch {
        setError('Couldn’t confirm approval. Reopen the draft in Classroom to check.');
      } finally { setSending(false); }
    };
    const review = error ? <p role="alert">{error}</p> : (
      <div className="spread wrap">
        <div><b lang={lesson.locale}>{lesson.title}</b> · v{lesson.version}
          <p className="sub" role="status">{approved ? 'Approved for publication.' : 'Approval lets your teacher publish this draft.'}</p>
        </div>
        <Button look="soft" disabled={sending} onClick={() => void decide()}>{approved ? 'Undo approval' : 'Approve draft'}</Button>
      </div>
    );
    return <LessonPage initial={session} owner={owner} close={() => navigate('/classroom', { replace: true })} review={review} />;
  }
  return (
    <div className="page classroom">
      {owner === 'guest' ? <Link to="/">Sign in to preview</Link> : error ? (
        <><p role="alert">{error}</p><Link to="/classroom">Classroom</Link></>
      ) : <div aria-busy="true"><Spot /></div>}
    </div>
  );
};

type Local = Awaited<ReturnType<typeof shelf>>;
type Incoming = Awaited<ReturnType<typeof readClassroomFile>>;
const Library = ({ owner, night, enter }: { owner: string; night: boolean; enter: (session: Session) => void }) => {
  const [local, setLocal] = useState<Local>([]);
  const [assigned, setAssigned] = useState<Cover[]>([]);
  const [drafts, setDrafts] = useState<DraftLink[]>([]);
  const today = useStudyDay();
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const [incoming, setIncoming] = useState<Incoming>();
  const picker = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    let request = 0;
    const load = async () => {
      const visit = ++request;
      const current = () => active && request === visit;
      try {
        const [saved, previous] = await Promise.all([shelf(owner), assignments(owner)]);
        if (!current()) return;
        setLocal(saved);
        setAssigned(previous ?? []);
        if (owner !== 'guest') {
          const [latest, links] = await Promise.all([
            refresh(owner, current).catch(() => previous),
            api<DraftLink[]>('/api/classroom/drafts', 'GET', undefined, 10_000, owner).catch(() => []),
          ]);
          if (current() && latest) setAssigned(latest);
          if (current()) setDrafts(links);
        }
      } catch (e) { if (current()) setError(problem(e)); }
    };
    const reload = () => { if (!document.hidden) void load(); };
    void load();
    window.addEventListener('online', reload);
    document.addEventListener('visibilitychange', reload);
    return () => {
      active = false;
      pending.current?.abort();
      window.removeEventListener('online', reload);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [owner]);
  const run = async (work: (visit: AbortSignal) => Promise<void>) => {
    if (pending.current) return;
    const visit = new AbortController();
    pending.current = visit;
    setError('');
    setOpening(true);
    try { await work(visit.signal); } catch (e) { setError(problem(e)); } finally {
      pending.current = null;
      setOpening(false);
    }
  };
  const open = (book: Book, mode: 'notebook' | 'practice') => run(async (visit) => {
    const volume = await openBook(owner, book, example, visit);
    enter({ mode, volume });
  });
  const importFile = ({ lesson, progress }: Incoming) => run(async (visit) => {
    await keepLesson(owner, lesson, 'file', visit);
    const existing = await openBook(owner, cover(lesson, 'file'), example, visit);
    if (progress && existing.revision) {
      download(`${lesson.id}-before-restore`, copyOf(existing));
    }
    const volume = progress ? await savePage(owner, existing, progress) : existing;
    enter({ mode: 'practice', volume });
  });
  const live: Book[] = assigned.map((one) => ({ ...one, source: 'assigned' }));
  const books = [
    ...live.filter((book) => !book.startDay || book.startDay <= today),
    ...local.filter(({ book }) => book.source === 'file').map(({ book }) => book),
    exampleBook,
  ];
  const saved = new Map(local.map(({ book, page }) => [bookId(book), page]));
  const past = local.filter(({ book }) => book.source === 'assigned' && !live.some((other) => bookId(other) === bookId(book)));
  const later = live.filter((book) => book.startDay && book.startDay > today);
  const row = (book: Book, i: number) => {
    const page = saved.get(bookId(book));
    const current = page?.progress.current;
    const started = !!page?.progress.events.length;
    const done = current === null;
    const remaining = current && page ? page.progress.queue.indexOf(current) : 0;
    const caption = book.source === 'example' ? 'Draft' : book.source === 'file' ? 'On this device' : null;
    return (
      <article className="book sheet" key={bookId(book)}>
        {i === 0 && <Nook night={night} />}
        <div className="cover">
          <div className="book-name">
            <small>{book.course}{caption && ` · ${caption}`}</small>
            <h2 lang={book.locale}>{book.title}</h2>
            {started && <Bar label="Lesson progress" to={done ? 1 : remaining / page.progress.queue.length} />}
          </div>
          <div className="line">
            <IconButton icon="dots" name={`Notebook: ${book.title}`} disabled={opening} onClick={() => open(book, 'notebook')} />
            <Button look="primary" icon={done ? 'week' : 'play'} disabled={opening} onClick={() => open(book, 'practice')}>
              {done ? 'Progress' : started ? 'Continue' : 'Start'}
            </Button>
          </div>
        </div>
      </article>
    );
  };
  return (
    <div className="page classroom">
      <header className="spread">
        <h1>Classroom</h1>
        <input ref={picker} type="file" hidden accept=".json,application/json" aria-label="Lesson or backup"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void run(async () => setIncoming(await readClassroomFile(file)));
          }} />
        {!window.LedgerPhone && <IconButton icon="folder" name="Open file" disabled={opening} onClick={() => picker.current?.click()} />}
      </header>
      {window.LedgerPhone && <p className="sub">Progress stays in this app. For backups and voice recording, practise in a browser.</p>}
      {error && !incoming && <p role="alert">{error}</p>}
      {drafts.length > 0 && <details><summary>Drafts to review</summary>
        {drafts.map((one) => (
          <div className="spread wrap" key={one.preview}>
            <b lang={one.locale}>{one.title} · v{one.version}</b>
            <Link className="button" to={`/classroom/preview/${one.preview}`} aria-label={`${one.approved ? 'Approved' : 'Review'}: ${one.title}`}>
              {one.approved ? 'Approved' : 'Review'}
            </Link>
          </div>
        ))}
      </details>}
      {books.map(row)}
      {later.map((book) => <div className="spread" key={bookId(book)}><b>{book.title}</b><small>{book.startDay}</small></div>)}
      {past.length > 0 && <details><summary>Earlier lessons</summary>
        {past.map(({ book }) => <Button key={bookId(book)} onClick={() => open(book, 'notebook')}>{book.title} · v{book.version}</Button>)}
      </details>}
      <Link className="button sound-sample" to="/classroom/immersion">Try a picture lesson</Link>
      {incoming && (
        <Dialog title={incoming.lesson.title} onClose={() => setIncoming(undefined)}>
          <p className="sub">{incoming.lesson.course} · v{incoming.lesson.version}</p>
          {incoming.progress && saved.has(bookId(cover(incoming.lesson, 'file'))) && <p>Replace this copy? Your current progress downloads first.</p>}
          {error && <p role="alert">{error}</p>}
          <div className="line wrap">
            <Button icon="play" look="primary" disabled={opening} onClick={() => importFile(incoming)}>{incoming.progress ? 'Restore' : 'Add lesson'}</Button>
            <Button disabled={opening} onClick={() => enter(preview(incoming.lesson))}>Preview</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
};

const Room = ({ owner, night }: { owner: string; night: boolean }) => {
  const [session, setSession] = useState<Session>();
  return session ? <LessonPage owner={owner} initial={session} close={() => setSession(undefined)} /> :
    <Library owner={owner} night={night} enter={setSession} />;
};
const Sample = ({ owner }: { owner: string }) => {
  const navigate = useNavigate();
  const [session] = useState<Session>(() => ({ ...preview(lessonSchema.parse(immersionExample(example))), mode: 'sample' }));
  return <LessonPage initial={session} owner={owner} close={() => navigate('/classroom', { replace: true })} />;
};
const PreviewRoute = ({ owner }: { owner: string }) => {
  const { previewId } = useParams();
  return <Draft key={previewId} owner={owner} />;
};
export default function Classroom({ owner, night }: { owner: string; night: boolean }) {
  return (
    <Routes>
      <Route path="immersion" element={<Sample owner={owner} />} />
      <Route path="preview/:previewId" element={<PreviewRoute owner={owner} />} />
      <Route path="*" element={<Room owner={owner} night={night} />} />
    </Routes>
  );
}
