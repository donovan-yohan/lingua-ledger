import { useNavigate, useParams } from 'react-router-dom';
import { creditedSeconds, shiftDay, totalsFor, weekOf, type Entry, type Totals } from '../../shared/docket.ts';
import { duration, entryName, longDay, shortDay } from '../lib/format';
import { useSmoothState } from '../lib/motion';
import { usePractice } from '../lib/practice';
import { Button, EntryLabel, IconButton } from './controls';
import { EntryDialog } from './EntryDialog';

const Split = ({ totals }: { totals: Totals }) => (
  <p className="split">
    <span className="in">Input {duration(totals.input)}</span>
    <span className="out">Output {duration(totals.output)}</span>
    {totals.study > 0 && <span className="study">Study {duration(totals.study)}</span>}
  </p>
);

export const LookBackPage = () => {
  const { view, today, now, settings } = usePractice();
  const params = useParams();
  const navigate = useNavigate();
  const [language, setLanguage] = useSmoothState('all');
  const [dialog, setDialog] = useSmoothState<{ entry?: Entry } | null>(null);
  const day = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : today;
  const show = (next: string) => void navigate(`/look-back/${next > today ? today : next}`, { replace: true });

  const saved = view.entries.filter(
    (entry) => entry.status === 'filed' && (language === 'all' || entry.languages.some((share) => share.id === language)),
  );
  const week = weekOf(day, settings.weekStartsOn);
  const days = week.map((date) => ({ date, totals: totalsFor(saved.filter((entry) => entry.day === date), language, now) }));
  const most = Math.max(1, ...days.map(({ totals }) => totals.total));
  const entries = saved.filter((entry) => entry.day === day);
  const label = week.includes(today) ? 'This week' : `Week of ${longDay(week[0]).replace(/^\w+, /, '')}`;

  return (
    <div className="page sheet">
      <div className="spread week">
        <h1>{label}</h1>
        <div className="line">
          {settings.languages.length > 1 && (
            <select aria-label="Language" value={language} onChange={(event) => setLanguage(event.target.value)}>
              <option value="all">All languages</option>
              {settings.languages.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
          <IconButton icon="prev" name="Earlier week" onClick={() => show(shiftDay(day, -7))} />
          <IconButton icon="next" name="Later week" disabled={week.includes(today)} onClick={() => show(shiftDay(day, 7))} />
        </div>
      </div>
      <Split totals={totalsFor(saved.filter((entry) => week.includes(entry.day)), language, now)} />
      <div className="bars">
        {days.map(({ date, totals }, index) => (
          <button
            key={index} type="button" aria-pressed={date === day} disabled={date > today} onClick={() => show(date)}
            aria-label={`${longDay(date)}: input ${duration(totals.input)}, output ${duration(totals.output)}`}
          >
            <span>{totals.total > 0 ? Math.round(totals.total / 60) : ''}</span>
            <span className="stack">
              {(['study', 'output', 'input'] as const).map((kind) => (
                <i key={kind} className={kind} style={{ height: `${(totals[kind] / most) * 120}px` }} />
              ))}
            </span>
            {date === today ? 'Today' : shortDay(date)}
          </button>
        ))}
      </div>
      <section aria-label={longDay(day)}>
        <div className="spread">
          <h2>{longDay(day)}</h2>
          <Button icon="plus" onClick={() => setDialog({})}>Add time</Button>
        </div>
        {entries.length === 0 ? <p className="sub">Nothing saved.</p> : (
          <>
            <Split totals={totalsFor(entries, language, now)} />
            <ul className="rows">
              {entries.map((entry) => (
                <li key={entry.id} className="row">
                  <EntryLabel entry={entry} />
                  <b>{duration(creditedSeconds(entry, language, now))}</b>
                  <IconButton icon="edit" name={`Edit ${entryName(entry)}`} onClick={() => setDialog({ entry })} />
                </li>
              ))}
            </ul>
          </>
        )}
        {view.entries.some((entry) => entry.status === 'open' && entry.day === day) && (
          <Button icon="today" look="outline" onClick={() => void navigate(`/review/${day}`)}>Review unsaved time</Button>
        )}
      </section>
      {dialog && <EntryDialog entry={dialog.entry} day={day} onClose={() => setDialog(null)} />}
    </div>
  );
};
