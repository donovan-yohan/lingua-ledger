import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { totalsFor, type Entry } from '../../shared/docket.ts';
import { openMini } from '../lib/desktop';
import { BELT, duration, entryName, longDay, timeOfDay, VERBS } from '../lib/format';
import { entryTravels, travels, useSmoothState } from '../lib/motion';
import { usePractice } from '../lib/practice';
import { Scene, Spot } from './art';
import { Button, Clock, EntryLabel, IconButton, Transport } from './controls';
import { EntryDialog } from './EntryDialog';
import { PinnedGoal } from './goals';

const LAST_LANGUAGE = 'ledger:last-language';

const Belt = () => {
  const { languages, start } = usePractice();
  const [picked, setPicked] = useState(() => localStorage.getItem(LAST_LANGUAGE));
  const language = languages.find((candidate) => candidate.id === picked) ?? languages[0];
  return (
    <section className="belt" aria-label="Start something">
      {languages.length > 1 && (
        <div className="tabs" role="group" aria-label="Language">
          {languages.map(({ id, name }) => (
            <button
              key={id} type="button" aria-pressed={id === language.id}
              onClick={() => { setPicked(id); localStorage.setItem(LAST_LANGUAGE, id); }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <div className="tools">
        {BELT.map((activity) => (
          <button key={activity} type="button" className="tool" aria-label={`${VERBS[activity]}, ${language.name}`} onClick={() => start(activity, language.id)}>
            <Spot activity={activity} />
            {VERBS[activity]}
          </button>
        ))}
      </div>
    </section>
  );
};

const Forgotten = () => {
  const { forgotten, now, stillGoing, stoppedAt } = usePractice();
  const [time, setTime] = useState('');
  if (!forgotten) return null;
  const { entry, interval } = forgotten;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const [hours, minutes] = time.split(':').map(Number);
    const stopped = new Date(interval.startedAt);
    stopped.setHours(hours, minutes, 0, 0);
    // The first time the clock on the wall read this after they began.
    if (stopped.getTime() < interval.startedAt - 60_000) stopped.setDate(stopped.getDate() + 1);
    stoppedAt(Math.min(Math.max(stopped.getTime(), interval.startedAt), now));
  };
  return (
    <form className="sheet notice arrive" onSubmit={submit} aria-label="Still going?">
      <p><b>Still going?</b> {entryName(entry)} has been running for {duration((now - interval.startedAt) / 1000)}, since {timeOfDay(interval.startedAt)}.</p>
      <div className="line">
        <Button look="soft" onClick={stillGoing}>Yes, still going</Button>
        <label className="inline">Stopped at<input type="time" required value={time} onChange={(event) => setTime(event.target.value)} /></label>
        <Button type="submit" look="outline">Fix it</Button>
      </div>
    </form>
  );
};

const Rows = ({ entries, onEdit }: { entries: Entry[]; onEdit: (entry: Entry) => void }) => {
  const { current } = usePractice();
  return (
    <ul className="rows">
      {entries.map((entry) => (
        <li key={entry.id} className={entry.id === current?.id ? 'row current' : 'row'} style={entryTravels(entry, entry.id === current?.id)}>
          <EntryLabel entry={entry} />
          <Clock entry={entry} />
          <Transport entry={entry} />
          <IconButton icon="edit" name={`Edit ${entryName(entry)}`} onClick={() => onEdit(entry)} />
        </li>
      ))}
    </ul>
  );
};

export const PracticePage = ({ night }: { night: boolean }) => {
  const { open, view, today, now, current, running, pause } = usePractice();
  const navigate = useNavigate();
  const [editing, setEditing] = useSmoothState<string | null>(null);
  const [adding, setAdding] = useSmoothState(false);
  const [blocked, setBlocked] = useSmoothState(false);
  const edited = open.find((entry) => entry.id === editing);
  const rows = open.filter((entry) => entry.day === today);
  const earlier = [...new Set(open.filter((entry) => entry.day !== today).map((entry) => entry.day))].sort();
  const saved = view.entries.filter((entry) => entry.status === 'filed' && entry.day === today);
  const total = totalsFor([...rows, ...saved], 'all', now).total;

  const review = (day: string): void => {
    if (running?.day === day) pause();
    void navigate(`/review/${day}`);
  };

  return (
    <div className="page practice">
      <Scene night={night} />
      <div className="spread top">
        <div>
          <h1>Today</h1>
          <p className="sub">{longDay(today)}</p>
        </div>
        {current && (
          <div className="line">
            <Button icon="focus" onClick={() => void navigate('/focus')}>Focus</Button>
            {!window.LedgerPhone && <Button icon="mini" onClick={() => void openMini().then((opened) => setBlocked(!opened))}>Mini timer</Button>}
          </div>
        )}
      </div>
      {blocked && <p role="alert" className="sub">Your browser blocked the mini timer. Allow pop-ups for this site and try again.</p>}
      <PinnedGoal />
      <Forgotten />
      <Belt />
      {rows.length > 0 && <Rows entries={rows} onEdit={(entry) => setEditing(entry.id)} />}
      {earlier.map((day) => (
        <section key={day} aria-label={longDay(day)} className="earlier">
          <div className="spread" style={travels(`day-${day}`)}>
            <h2>{longDay(day)}</h2>
            <Button look="outline" onClick={() => review(day)}>Review</Button>
          </div>
          <Rows entries={open.filter((entry) => entry.day === day)} onEdit={(entry) => setEditing(entry.id)} />
        </section>
      ))}
      <footer className="spread">
        {total > 0 ? <strong className="arrive">{duration(total)} today</strong> : <span />}
        <div className="line">
          <Button icon="plus" onClick={() => setAdding(true)}>Add time</Button>
          {total > 0 && rows.length > 0 && <Button icon="check" look="outline" className="arrive" onClick={() => review(today)}>Review day</Button>}
        </div>
      </footer>
      {edited && <EntryDialog key={edited.id} entry={edited} day={today} onClose={() => setEditing(null)} />}
      {adding && <EntryDialog day={today} onClose={() => setAdding(false)} />}
    </div>
  );
};
