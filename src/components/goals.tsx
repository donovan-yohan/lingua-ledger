import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ACTIVITIES, shiftDay } from '../../shared/docket.ts';
import { DIRECTIONS, goalSeconds, paceOf, type Goal, type Kind, type Step } from '../../shared/goals.ts';
import { deleteGoal, putGoal } from '../../shared/settings.ts';
import { activityName, duration, goalName, goalSpan, kindName } from '../lib/format';
import { travels, useSmoothState } from '../lib/motion';
import { usePractice } from '../lib/practice';
import { Icon } from './art';
import { Button, Dialog, IconButton } from './controls';

const share = (seconds: number, goal: Goal): number => Math.min(1, seconds / (goal.minutes * 60));

/** Fills from one share to another. The words beside it say the same thing. */
const Bar = ({ from, to }: { from?: number; to: number }) => (
  <span className="track" aria-hidden="true">
    <span className={from === undefined ? 'fill' : 'fill grows'} style={{ '--from': from ?? to, '--to': to } as CSSProperties} />
  </span>
);

const useSeconds = (goal: Goal): number => {
  const { view, today, settings, now } = usePractice();
  return goalSeconds(goal, view.entries, today, settings.weekStartsOn, now);
};

const Progress = ({ goal }: { goal: Goal }) => {
  const { settings, today } = usePractice();
  const seconds = useSeconds(goal);
  const pace = paceOf(goal, seconds, today);
  return (
    <>
      <span className="spread">
        <b className="name">{goalName(goal, settings)}</b>
        <span>{duration(seconds)} of {duration(goal.minutes * 60)}</span>
      </span>
      <Bar to={share(seconds, goal)} />
      <small>
        {goalSpan(goal, today, settings.weekStartsOn)}
        {seconds >= goal.minutes * 60 ? ' · done' : pace !== null && ` · about ${duration(Math.max(60, pace))} a day to get there`}
      </small>
    </>
  );
};

/** On Today: the pinned goal, or a quiet way to make the first one. */
export const PinnedGoal = () => {
  const { settings, view } = usePractice();
  const goal = settings.goals.find(({ id }) => id === settings.pinnedGoal);
  if (goal) return view.loaded ? <Link className="goal pinned" to="/goals"><Progress goal={goal} /></Link> : null;
  return <Link className="button goals-link" to="/goals"><Icon name="flag" />{settings.goals.length > 0 ? 'Goals' : 'Set a goal'}</Link>;
};

const SHOWN_FOR = 6000;

/** Slides in when a stretch ends, fills up by what it added, and leaves by itself. */
export const GoalToast = ({ step, onDone }: { step: Step; onDone: () => void }) => {
  const { settings, today } = usePractice();
  useEffect(() => {
    const timer = window.setTimeout(onDone, SHOWN_FOR);
    return () => window.clearTimeout(timer);
  }, [step, onDone]);
  const { goal, before, after } = step;
  const done = before < goal.minutes * 60 && after >= goal.minutes * 60;
  return (
    <p className="sheet goal toast" style={travels('notice-goal', 'notice')}>
      <span className="spread">
        <b className="name">{goalName(goal, settings)}</b>
        <b className="gain">+{duration(after - before)}</b>
      </span>
      <Bar key={after} from={share(before, goal)} to={share(after, goal)} />
      <small>{done && 'Goal reached! '}{duration(after)} of {duration(goal.minutes * 60)} {goalSpan(goal, today, settings.weekStartsOn)}</small>
    </p>
  );
};

const EVERY = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly'], ['dates', 'Dates']] as const;

const EditGoal = ({ goal, onClose }: { goal?: Goal; onClose: () => void }) => {
  const { settings, today, saveSettings } = usePractice();
  const [hours, setHours] = useState(goal ? String(Math.floor(goal.minutes / 60)) : '');
  const [minutes, setMinutes] = useState(goal ? String(goal.minutes % 60) : '');
  const [every, setEvery] = useState<Goal['every']>(goal?.every ?? 'week');
  const [from, setFrom] = useState(goal?.from ?? today);
  const [to, setTo] = useState(goal?.to ?? shiftDay(today, 30));
  const offered = settings.languages.filter((language) => language.active || language.id === goal?.language);
  const [language, setLanguage] = useState(goal?.language ?? (offered.length === 1 ? offered[0].id : 'all'));
  const [kind, setKind] = useState<Kind>(goal?.kind ?? 'all');
  const [error, setError] = useState('');

  // The same tag has the same id in every language, so list it once.
  const tags = settings.languages
    .filter(({ id, active }) => (language === 'all' ? active : id === language))
    .flatMap((one) => one.tags)
    .filter((tag, index, all) => (!tag.removed || kind === `tag:${tag.id}`) && all.findIndex((other) => other.id === tag.id) === index);
  const save = (change: Parameters<typeof saveSettings>[0]): void =>
    void saveSettings(change).then(onClose, (problem: Error) => setError(problem.message));
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const total = Math.round(Number(hours) * 60 + Number(minutes));
    if (total < 1) setError('How long should it be?');
    else {
      save((latest) => putGoal(latest, {
        id: goal?.id ?? crypto.randomUUID(), minutes: total, every, language, kind, ...(every === 'dates' ? { from, to } : {}),
      }));
    }
  };
  return (
    <Dialog title={goal ? 'Edit goal' : 'New goal'} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="tabs even" role="group" aria-label="How often">
          {EVERY.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={every === value} onClick={() => setEvery(value)}>{label}</button>
          ))}
        </div>
        <div className="pair">
          <label>Hours<input autoFocus type="number" inputMode="numeric" min={0} max={9999} value={hours} placeholder="0" onChange={(event) => setHours(event.target.value)} /></label>
          <label>Minutes<input type="number" inputMode="numeric" min={0} max={59} value={minutes} placeholder="0" onChange={(event) => setMinutes(event.target.value)} /></label>
        </div>
        {every === 'dates' && (
          <div className="pair">
            <label>From<input type="date" required value={from} onChange={(event) => setFrom(event.target.value)} /></label>
            <label>To<input type="date" required min={from} value={to} onChange={(event) => setTo(event.target.value)} /></label>
          </div>
        )}
        {offered.length > 1 && (
          <label>Language
            <select
              value={language}
              onChange={(event) => {
                setLanguage(event.target.value);
                // A tag from the last language may mean nothing in this one.
                if (kind.startsWith('tag:')) setKind('all');
              }}
            >
              <option value="all">All languages</option>
              {offered.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
        <label>What counts
          <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
            <option value="all">Everything</option>
            <optgroup label="Kind">{DIRECTIONS.map((one) => <option key={one} value={one}>{kindName(one, settings)}</option>)}</optgroup>
            <optgroup label="Activity">{ACTIVITIES.map((one) => <option key={one} value={one}>{activityName(one)}</option>)}</optgroup>
            {tags.length > 0 && <optgroup label="Tag">{tags.map(({ id, name }) => <option key={id} value={`tag:${id}`}>{name}</option>)}</optgroup>}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        <footer className="spread">
          {goal ? <Button icon="trash" onClick={() => save((latest) => deleteGoal(latest, goal.id))}>Delete</Button> : <span />}
          <Button type="submit" look="primary">Done</Button>
        </footer>
      </form>
    </Dialog>
  );
};

export const GoalsPage = () => {
  const { settings, saveSettings } = usePractice();
  const [dialog, setDialog] = useSmoothState<{ goal?: Goal } | null>(null);
  const [error, setError] = useSmoothState('');
  const pin = (id: string): void => {
    void saveSettings((latest) => ({ ...latest, pinnedGoal: latest.pinnedGoal === id ? null : id })).catch((problem: Error) => setError(problem.message));
  };
  return (
    <div className="page sheet">
      <div className="spread">
        <h1>Goals</h1>
        <Button icon="plus" onClick={() => setDialog({})}>New goal</Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {settings.goals.length === 0 && <p className="sub">No goals yet. Try something small, like 15 minutes a day.</p>}
      <ul className="rows">
        {settings.goals.map((goal) => {
          const name = goalName(goal, settings);
          const pinned = goal.id === settings.pinnedGoal;
          return (
            <li key={goal.id} className="row">
              <div className="goal"><Progress goal={goal} /></div>
              <IconButton
                icon="pin" look={pinned ? 'soft' : 'plain'} className={pinned ? 'live' : ''} aria-pressed={pinned}
                name={`Pin ${name}`} onClick={() => pin(goal.id)}
              />
              <IconButton icon="edit" name={`Edit ${name}`} onClick={() => setDialog({ goal })} />
            </li>
          );
        })}
      </ul>
      {dialog && <EditGoal goal={dialog.goal} onClose={() => setDialog(null)} />}
    </div>
  );
};
