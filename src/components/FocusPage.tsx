import { useEffect } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { openMini } from '../lib/desktop';
import { activityName, entryName, languageNames } from '../lib/format';
import { entryTravels } from '../lib/motion';
import { usePractice } from '../lib/practice';
import { Scene } from './art';
import { Button, Clock, Transport } from './controls';

/** One task and its clock. Coming and going never touches the time. */
export const FocusPage = ({ night }: { night: boolean }) => {
  const { current, settings, view } = usePractice();
  const navigate = useNavigate();
  useEffect(() => {
    const leave = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') void navigate('/');
    };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [navigate]);

  if (!current) return view.loaded ? <Navigate to="/" replace /> : null;
  return (
    <main className="focus">
      <Button icon="back" onClick={() => void navigate('/')}>Exit focus</Button>
      <section className="sheet" style={entryTravels(current)}>
        <Scene night={night} />
        <div className="face">
          <p className="sub">{languageNames(current, settings)} · {activityName(current.activity)}</p>
          <h1 lang={current.languages[0].id}>{entryName(current)}</h1>
          <Clock entry={current} />
          <Transport entry={current} big />
          {!window.LedgerPhone && <Button icon="mini" onClick={() => void openMini()}>Mini timer</Button>}
        </div>
      </section>
    </main>
  );
};
