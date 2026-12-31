import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { entrySeconds } from '../shared/docket.ts';
import type { Settings } from '../shared/settings.ts';
import { Icon, Spot } from './components/art';
import { Button } from './components/controls';
import { GoalsPage, GoalToast } from './components/goals';
import { DownloadPage } from './components/DownloadPage';
import { FocusPage } from './components/FocusPage';
import { LookBackPage } from './components/LookBackPage';
import { FloatingTimer, MiniTimer } from './components/MiniTimer';
import { PracticePage } from './components/PracticePage';
import { ReviewPage } from './components/ReviewPage';
import { SettingsPage } from './components/SettingsPage';
import { TeacherRequest } from './components/TeacherRequest';
import { UpdateNotice } from './components/UpdateNotice';
import { ConnectDesktopPage, SetupPage, SignInPage } from './components/Welcome';
import { WhatsNewPage } from './components/WhatsNewPage';
import { useAccount } from './lib/account';
import { startClassroomSync } from './lib/classroomSync';
import { clock, entryName } from './lib/format';
import { smoothly, travels } from './lib/motion';
import { usePhoneWake } from './lib/phone';
import { PracticeProvider, usePractice } from './lib/practice';

const RETURN_TO = 'ledger:return-to';
const teacherLink = /^\/teacher\/([0-9a-f-]{36})$/;
const needsAccount = (path: string) => /^\/classroom\/(connect|preview\/[0-9a-f-]{36})\/*$/i.test(path);
const returnsAfterSignIn = (path: string) => path === '/desktop' || teacherLink.test(path) || needsAccount(path);
const Classroom = lazy(() => import('./components/classroom/Classroom'));

const isNight = (theme: Settings['theme'], hour: number): boolean =>
  theme === 'auto' ? hour < 7 || hour >= 18 : theme === 'dark';

const useNight = (theme: Settings['theme']): boolean => {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = new Date().getHours();
      if (next !== hour) smoothly(() => setHour(next));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [hour]);
  const night = isNight(theme, hour);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = night ? 'night' : 'day';
  }, [night]);
  return night;
};

/** The address changes at once. The screen follows, moving from the old one. */
const useShownLocation = () => {
  const location = useLocation();
  const [shown, setShown] = useState(location);
  useLayoutEffect(() => {
    if (location === shown) return;
    smoothly(() => {
      setShown(location);
      const screen = (path: string): string => path.split('/')[1];
      if (screen(location.pathname) !== screen(shown.pathname)) document.documentElement.scrollTop = 0;
    });
  }, [location, shown]);
  return shown;
};

/** Things the learner should know about, wherever they are. Quiet when all is well. */
const Notices = () => {
  const { view, lastRemoved, undoRemove, dismissRefusal, progress, dismissProgress } = usePractice();
  usePhoneWake();
  const location = useLocation();
  return (
    <div className="notices" aria-live="polite">
      {view.sync === 'offline' && (
        <p className="sheet offline-note" style={travels('notice-offline', 'notice')}>
          <Icon name="offline" /><span>Offline. Your time is kept on this device.</span>
        </p>
      )}
      {view.sync === 'signed-out' && (
        <p className="sheet" style={travels('notice-signed-out', 'notice')}>You were signed out. Your time is kept here. <a href="/">Sign in</a></p>
      )}
      {view.refusal && <p className="sheet" style={travels('notice-refusal', 'notice')}>{view.refusal} <Button onClick={dismissRefusal}>OK</Button></p>}
      {location.pathname !== '/focus' && <UpdateNotice />}
      {lastRemoved && <p className="sheet" style={travels('notice-removed', 'notice')}>Removed {entryName(lastRemoved)}. <Button onClick={undoRemove}>Undo</Button></p>}
      {progress && <GoalToast step={progress} onDone={dismissProgress} />}
    </div>
  );
};

const PageTitle = () => {
  const { running, now } = usePractice();
  useEffect(() => {
    document.title = running ? `${clock(entrySeconds(running, now))} · ${entryName(running)}` : 'Lingua Ledger';
  }, [running, now]);
  return null;
};

const App = () => {
  const { state, reload, saveSettings, signOut, forget } = useAccount();
  const [cleanup, setCleanup] = useState<{ id: string; failed: boolean }>();
  const removeLessons = async (id: string) => {
    setCleanup({ id, failed: false });
    try {
      const { eraseClassroom } = await import('./lib/classroom');
      await eraseClassroom(id);
      setCleanup(undefined);
    } catch { setCleanup({ id, failed: true }); }
  };
  const deleted = (id: string) => {
    forget(id);
    void removeLessons(id);
  };
  const location = useShownLocation();
  const ready = state.phase === 'ready' ? state : null;
  const settings = ready?.settings ?? null;
  const user = ready?.session.user ?? null;
  const owner = user?.id;
  useLayoutEffect(() => {
    if (owner) return startClassroomSync(owner);
  }, [owner]);
  const night = useNight(settings?.theme ?? 'auto');

  // These fonts are large lists of small files, so fetch only the ones this learner reads.
  const reads = settings?.languages.map((language) => language.id).join(' ') ?? '';
  useEffect(() => {
    if (/\bja\b/.test(reads)) void import('@fontsource/m-plus-rounded-1c/700.css');
    if (/\b(cmn|zh)\b/.test(reads)) void import('@fontsource-variable/chiron-goround-tc/index.css');
  }, [reads]);

  // Google brings everyone back to the front page. Only resume a known in-app destination.
  useEffect(() => {
    if (!ready) return;
    const destination = returnsAfterSignIn(location.pathname);
    if (!user && destination) sessionStorage.setItem(RETURN_TO, location.pathname + location.search);
    if (user) {
      const target = sessionStorage.getItem(RETURN_TO);
      sessionStorage.removeItem(RETURN_TO);
      if (target && !destination && returnsAfterSignIn(target.split('?')[0])) window.location.replace(target);
    }
  }, [ready, user, location]);

  if (cleanup) return (
    <main className="focus">
      {cleanup.failed ? (
        <div className="sheet">
          <p role="alert">Your account was deleted, but some lessons or progress may still be on this device.</p>
          <div className="line wrap">
            <Button look="primary" onClick={() => void removeLessons(cleanup.id)}>Retry removal</Button>
            <Button onClick={() => setCleanup(undefined)}>Close</Button>
          </div>
        </div>
      ) : <p role="status">Removing lessons from this device…</p>}
    </main>
  );
  if (location.pathname === '/download') return <DownloadPage night={night} />;
  if (state.phase === 'loading') return <main className="focus" aria-busy="true"><p className="sub">Opening your ledger…</p></main>;
  const classroom = (
    <Suspense fallback={<div className="page" aria-busy="true"><Spot /></div>}>
      <Classroom key={user?.id ?? 'guest'} owner={user?.id ?? 'guest'} night={night} />
    </Suspense>
  );
  if (!user && /^\/classroom(\/|$)/.test(location.pathname) && !needsAccount(location.pathname)) return (
    <>
      <header className="bar spread">
        <NavLink to="/" className="brand" aria-label="Lingua Ledger"><Spot /><span>Lingua Ledger</span></NavLink>
        <NavLink to="/" className="button">Sign in</NavLink>
      </header>
      <main><Routes location={location}><Route path="/classroom/*" element={classroom} /></Routes></main>
    </>
  );
  if (state.phase === 'unreachable') {
    return (
      <main className="focus">
        <p role="alert">{state.message}</p>
        <Button look="primary" onClick={() => void reload()}>Try again</Button>
      </main>
    );
  }
  // Whoever signs in next starts at the front page, not in the last person's settings.
  if (!user && location.pathname === '/settings') return <Navigate to="/" replace />;
  if (!user) return <SignInPage night={night} session={state.session} onSignedIn={() => void reload()} />;
  const request = teacherLink.exec(location.pathname);
  if (request) return <TeacherRequest key={`${user.id}:${request[1]}`} user={user} night={night} id={request[1]} />;
  if (location.pathname === '/desktop') return <ConnectDesktopPage night={night} name={user.name} />;
  if (!settings) {
    return (
      <SetupPage
        night={night} name={user.name} onDone={(first) => saveSettings((existing) => existing ?? first)}
        onRestored={() => void reload()} onSignOut={() => void signOut()}
      />
    );
  }

  const docked = /^\/(look-back|settings|goals|whats-new|classroom)/.test(location.pathname);
  const page = (
    <>
      <header className="bar">
        <NavLink to="/" className="brand" aria-label="Lingua Ledger"><Spot /><span>Lingua Ledger</span></NavLink>
        <nav aria-label="Main">
          <NavLink to="/" end className="button" aria-label="Practice"><Icon name="today" /><span>Practice</span></NavLink>
          <NavLink to="/classroom" className="button" aria-label="Classroom"><Icon name="school" /><span>Classroom</span></NavLink>
          <NavLink to="/look-back" className="button" aria-label="Look back"><Icon name="week" /><span>Look back</span></NavLink>
        </nav>
        <NavLink to="/settings" className="button round" aria-label="Settings" title="Settings"><Icon name="gear" /></NavLink>
      </header>
      <main className={docked ? 'with-dock' : ''}>
        <Routes>
          <Route path="/" element={<PracticePage night={night} />} />
          <Route path="/classroom/*" element={classroom} />
          <Route path="/review/:day" element={<ReviewPage />} />
          <Route path="/look-back/:day?" element={<LookBackPage />} />
          <Route
            path="/settings"
            element={<SettingsPage user={user} onSignOut={signOut} onReload={reload} onDeleted={deleted} />}
          />
          <Route path="/goals" element={<GoalsPage />} />
          <Route path="/whats-new" element={<WhatsNewPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {docked && <MiniTimer hidePaused={location.pathname.startsWith('/classroom')} />}
    </>
  );

  return (
    <PracticeProvider
      key={user.id} userId={user.id} settings={settings}
      saveSettings={(change) => saveSettings((latest) => change(latest ?? settings))}
    >
      <PageTitle />
      <Routes location={location}>
        <Route path="/mini" element={<FloatingTimer />} />
        <Route path="/focus" element={<FocusPage night={night} />} />
        <Route path="*" element={page} />
      </Routes>
      {location.pathname !== '/mini' && <Notices />}
    </PracticeProvider>
  );
};

export default App;
