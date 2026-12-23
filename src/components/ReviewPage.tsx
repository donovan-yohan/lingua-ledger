import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { entrySeconds, totalsFor, type Entry } from '../../shared/docket.ts';
import { duration, entryName, longDay, timeOfDay } from '../lib/format';
import { useSmoothState } from '../lib/motion';
import { LONG_STRETCH, usePractice } from '../lib/practice';
import { Button, EntryLabel, IconButton } from './controls';
import { EntryDialog } from './EntryDialog';

const Stretches = ({ entry }: { entry: Entry }) => {
  const { now } = usePractice();
  if (entry.taps.length === 0) return <small>Added by hand</small>;
  return (
    <small>
      {entry.intervals.map((interval) => {
        const end = interval.endedAt ?? now;
        // Seconds-long taps still count in the total, but listing them is noise.
        if (end - interval.startedAt < 60_000 && entry.intervals.length > 1) return null;
        return (
          <span key={interval.startedAt} className={end - interval.startedAt > LONG_STRETCH ? 'stretch long' : 'stretch'}>
            {timeOfDay(interval.startedAt)} to {interval.endedAt === null ? 'now' : timeOfDay(end)}
            {end - interval.startedAt > LONG_STRETCH && ' · long, check this'}
          </span>
        );
      })}
      {entry.correction && <span className="stretch">corrected</span>}
    </small>
  );
};

const Minutes = ({ entry }: { entry: Entry }) => {
  const { now, edit } = usePractice();
  const shown = String(Math.round(entrySeconds(entry, now) / 60));
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (): void => {
    const value = Number(draft);
    if (draft !== null && draft.trim() !== '' && draft !== shown && value >= 0 && value <= 1440) edit(entry, {}, value);
    setDraft(null);
  };
  return (
    <label className="inline minutes">
      <input
        type="number" min={0} max={1440} inputMode="numeric" aria-label={`Minutes for ${entryName(entry)}`} value={draft ?? shown}
        onChange={(event) => setDraft(event.target.value)} onBlur={commit}
        onKeyDown={(event) => { if (event.key === 'Enter') commit(); }}
      />
      min
    </label>
  );
};

export const ReviewPage = () => {
  const { day = '' } = useParams();
  const { open, now, saveDay } = usePractice();
  const navigate = useNavigate();
  const [dialog, setDialog] = useSmoothState<{ entry?: Entry } | null>(null);
  const entries = open.filter((entry) => entry.day === day);
  const { input, output, total } = totalsFor(entries, 'all', now);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return <p className="page">That day does not exist. <Link to="/">Back to practice</Link></p>;
  return (
    <div className="page sheet review">
      <div className="spread">
        <div>
          <h1>Review day</h1>
          <p className="sub">{longDay(day)}</p>
        </div>
        <Button icon="plus" onClick={() => setDialog({})}>Add time</Button>
      </div>
      {entries.length === 0 ? <p className="sub">Nothing waiting to be saved.</p> : (
        <ul className="rows">
          {entries.map((entry) => (
            <li key={entry.id} className="row">
              <EntryLabel entry={entry} />
              <Minutes entry={entry} />
              <IconButton icon="edit" name={`Edit ${entryName(entry)}`} onClick={() => setDialog({ entry })} />
              <Stretches entry={entry} />
            </li>
          ))}
        </ul>
      )}
      <footer className="spread">
        <div>
          <strong>{duration(total)}</strong>
          <p className="split"><span className="in">{duration(input)} in</span> <span className="out">{duration(output)} out</span></p>
        </div>
        <Button
          icon="check" look="primary" disabled={total === 0}
          onClick={() => { saveDay(entries); void navigate(`/look-back/${day}?view=day`); }}
        >
          Save day
        </Button>
      </footer>
      {dialog && <EntryDialog entry={dialog.entry} day={day} onClose={() => setDialog(null)} />}
    </div>
  );
};
