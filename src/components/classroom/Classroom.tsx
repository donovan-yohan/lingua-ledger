import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { begin, type Progress } from '../../../shared/learning.ts';
import { lessonSchema, type Lesson } from '../../../shared/lesson.ts';
import { api } from '../../lib/api';
import {
  assignments, bookId, copyOf, cover, download, keepLesson, openBook, readClassroomFile, refresh, savePage, shelf,
  type Book, type Cover, type Volume,
} from '../../lib/classroom';
import { Spot } from '../art';
import { Bar, Button, Dialog, IconButton } from '../controls';
import { Access } from '../Teachers';
import { FirstLesson } from './FirstLesson';
import { Nook } from './illustrations';
import { Notebook } from './Notebook';
import { Question } from './Question';
import { useStudyDay } from './useStudyDay';
import './classroom.css';

type Session = { mode: 'practice' | 'notebook' | 'preview'; volume: Volume };
const preview = (lesson: Lesson): Session => ({ mode: 'preview', volume: { lesson, source: 'file', progress: begin(lesson), revision: 0 } });
const problem = (error: unknown): string => error instanceof SyntaxError ? 'Choose a lesson or backup.' :
  error instanceof Error && !(error instanceof DOMException) ? error.message : 'Can’t save on this device.';

const LessonPage = ({ initial, owner, close }: { initial: Session; owner: string; close: () => void }) => {
  const [volume, setVolume] = useState(initial.volume);
  const [notebook, setNotebook] = useState(initial.mode === 'notebook');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const pending = useRef(false);
  const { lesson, progress } = volume;
  const temporary = initial.mode === 'preview';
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
        <div className="sheet face"><Spot /><h1>Preview</h1>
          <Button look="primary" onClick={close}>Close preview</Button></div>
      ) : (
        <Notebook owner={owner} volume={volume} close={close} resume={() => setNotebook(false)}
          review={(queue) => void change(begin(lesson, progress.events, queue))} />
      )}
    </div>
  );
};

const Draft = ({ owner }: { owner: string }) => {
  const { previewId } = useParams();
  const [draft, setDraft] = useState<Session>();
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const path = `/api/classroom/preview/${encodeURIComponent(previewId ?? '')}`;
  useEffect(() => {
    if (owner === 'guest' || !previewId) return;
    let active = true;
    void api<{ lesson: unknown }>(path, 'GET', undefined, 10_000, owner)
      .then(({ lesson }) => { if (active) setDraft(preview(lessonSchema.parse(lesson))); })
      .catch(() => { if (active) setError('This preview is no longer available.'); });
    return () => { active = false; };
  }, [owner, previewId, path]);
  if (draft) return <LessonPage initial={draft} owner={owner} close={() => navigate('/classroom', { replace: true })} />;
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
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [reloadId, setReload] = useState(0);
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
          const latest = await refresh(owner, current);
          if (!current()) return;
          setAssigned(latest);
        }
        setStatus('ready');
      } catch {
        if (current()) setStatus('unavailable');
      }
    };
    const reload = () => { if (!document.hidden) void load(); };
    void load();
    // Teachers can send a lesson while the student already has Classroom open.
    const timer = owner === 'guest' ? undefined : window.setInterval(reload, 60_000);
    window.addEventListener('online', reload);
    document.addEventListener('visibilitychange', reload);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', reload);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [owner, reloadId]);
  useEffect(() => () => { pending.current?.abort(); }, [owner]);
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
    const volume = await openBook(owner, book, visit);
    enter({ mode, volume });
  });
  const importFile = ({ lesson, progress }: Incoming) => run(async (visit) => {
    await keepLesson(owner, lesson, 'file', visit);
    const existing = await openBook(owner, cover(lesson, 'file'), visit);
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
  ];
  const saved = new Map(local.map(({ book, page }) => [bookId(book), page]));
  const past = local.filter(({ book, page }) => book.source === 'example' ? !!page :
    book.source === 'assigned' && !live.some((other) => bookId(other) === bookId(book)));
  const later = live.filter((book) => book.startDay && book.startDay > today);
  const row = (book: Book, i: number) => {
    const page = saved.get(bookId(book));
    const current = page?.progress.current;
    const started = !!page?.progress.events.length;
    const done = current === null;
    const remaining = current && page ? page.progress.queue.indexOf(current) : 0;
    const caption = book.source === 'file' ? 'On this device' : null;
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
      {status === 'unavailable' && <p role="status">Couldn’t check for lessons. <Button onClick={() => setReload((n) => n + 1)}>Try again</Button></p>}
      {!books.length && !later.length && (status === 'loading' ? <p role="status">Checking for lessons…</p> :
        status === 'ready' && <FirstLesson owner={owner} night={night} openFile={() => picker.current?.click()} />)}
      {books.map(row)}
      {later.map((book) => <div className="spread" key={bookId(book)}><b>{book.title}</b><small>{book.startDay}</small></div>)}
      {past.length > 0 && <details><summary>Earlier lessons</summary>
        {past.map(({ book }) => <Button key={bookId(book)} onClick={() => open(book, 'notebook')}>{book.title} · v{book.version}</Button>)}
      </details>}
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
const Connect = ({ owner }: { owner: string }) => {
  const navigate = useNavigate();
  return <Access owner={owner} close={() => navigate('/classroom', { replace: true })} />;
};
const PreviewRoute = ({ owner }: { owner: string }) => {
  const { previewId } = useParams();
  return <Draft key={previewId} owner={owner} />;
};
export default function Classroom({ owner, night }: { owner: string; night: boolean }) {
  return (
    <Routes>
      <Route path="immersion" element={<Navigate to="/classroom" replace />} />
      <Route path="connect" element={<Connect owner={owner} />} />
      <Route path="preview/:previewId" element={<PreviewRoute owner={owner} />} />
      <Route path="*" element={<Room owner={owner} night={night} />} />
    </Routes>
  );
}
