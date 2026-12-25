import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ACTIVITIES, creditedSeconds, directionOf, entrySeconds, monthOf, shiftDay, totalsFor, weekOf, type Activity, type Entry, type Totals,
} from '../../shared/docket.ts';
import { isOfKind, type Kind } from '../../shared/goals.ts';
import { hourOf, hoursFor, planDay, type Block } from '../lib/calendar';
import { brief, duration, entryName, hourName, kindName, longDay, monthName, shortDay, tagNames, timeOfDay, timeRange } from '../lib/format';
import { useSmoothState } from '../lib/motion';
import { usePractice } from '../lib/practice';
import { Spot } from './art';
import { Button, IconButton } from './controls';
import { EntryDialog } from './EntryDialog';

const VIEWS = ['day', 'week', 'month'] as const;
type View = (typeof VIEWS)[number];
const HOUR_HEIGHT = 52;
const SHOWN_IN_MONTH = 3;
/** A block in the week needs this many hours of height before a second line fits whole. */
const ROOM_FOR_TIME = 0.95;

const Split = ({ totals }: { totals: Totals }) => (
  <p className="split">
    <span className="in">Input {duration(totals.input)}</span>
    <span className="out">Output {duration(totals.output)}</span>
    {totals.study > 0 && <span className="study">Study {duration(totals.study)}</span>}
  </p>
);

/** Unsaved time is paler, because the totals leave it out. */
const look = (entry: Entry): string => `slip ${directionOf(entry.activity)}${entry.status === 'open' ? ' unsaved' : ''}`;
type Wanted = (entry: Entry) => boolean;
/** What a filter leaves out folds away where it is, and unfolds when it is wanted again. */
const folding = (entry: Entry, wanted: Wanted) =>
  wanted(entry) ? { className: look(entry) } : { className: `${look(entry)} away`, 'aria-hidden': true, tabIndex: -1 };
const Name = ({ entry }: { entry: Entry }) => <b className="name" lang={entry.languages[0].id}>{entryName(entry)}</b>;

/** Left off on a phone, where the name needs the room. */
const Tags = ({ entry }: { entry: Entry }) => {
  const names = tagNames(entry, usePractice().settings);
  return names && <span className="tagged"> · {names}</span>;
};

interface DayTime { date: string; entries: Entry[]; totals: Totals }

const dayLabel = ({ date, totals }: DayTime): string =>
  `${longDay(date)}: input ${duration(totals.input)}, output ${duration(totals.output)}`;

/** Hours down the side, practice where it happened. One day or seven. */
const TimeGrid = ({ days, wanted, onOpenDay, onEdit }: { days: DayTime[]; wanted: Wanted; onOpenDay: (day: string) => void; onEdit: (entry: Entry) => void }) => {
  const { now, today } = usePractice();
  const single = days.length === 1;
  const plans = days.map(({ date, entries }) => planDay(entries, date, now));
  const nowHour = days.some(({ date }) => date === today) ? hourOf(now) : undefined;
  const { from, to } = hoursFor(plans, nowHour);
  const hours = Array.from({ length: to - from }, (_, index) => from + index);

  const times = ({ startedAt, endedAt, running }: Block): string =>
    `${timeOfDay(startedAt)} to ${running ? 'now' : timeOfDay(endedAt)}`;
  /** Corrected or partly hand-written time differs from what the clock saw, so say what it came to. */
  const counted = (entry: Entry): string => {
    const seen = entry.intervals.reduce((sum, { startedAt, endedAt }) => sum + ((endedAt ?? now) - startedAt) / 1000, 0);
    const seconds = entrySeconds(entry, now);
    return Math.abs(seconds - seen) >= 60 ? ` · counts as ${duration(seconds)}` : '';
  };

  return (
    <div className={single ? 'calendar single' : 'calendar'}>
      {!single && (
        <div className="heads">
          <span />
          {days.map((day) => (
            <button
              key={day.date} type="button" className={day.date === today ? 'head today' : 'head'} disabled={day.date > today}
              aria-label={dayLabel(day)} onClick={() => onOpenDay(day.date)}
            >
              {shortDay(day.date)}
              <b>{Number(day.date.slice(8))}</b>
              <small>{day.totals.total > 0 ? brief(day.totals.total) : ''}</small>
            </button>
          ))}
        </div>
      )}
      {plans.some(({ untimed }) => untimed.length > 0) && (
        <div className={plans.some(({ untimed }) => untimed.some(wanted)) ? 'untimed' : 'untimed away'}>
          <small>Any time</small>
          {plans.map(({ untimed }, index) => (
            <div key={days[index].date}>
              {untimed.map((entry) => (
                <button key={entry.id} type="button" {...folding(entry, wanted)} title={entryName(entry)} aria-label={`Edit ${entryName(entry)}`} onClick={() => onEdit(entry)}>
                  <Spot activity={entry.activity} /><Name entry={entry} />
                  <small>{duration(entrySeconds(entry, now))}{single && <Tags entry={entry} />}</small>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="hours" style={{ height: hours.length * HOUR_HEIGHT, backgroundSize: `100% ${HOUR_HEIGHT}px` }}>
        <div aria-hidden="true">
          {hours.map((hour) => <small key={hour} style={{ height: HOUR_HEIGHT }}>{hour > from && hourName(hour)}</small>)}
        </div>
        {plans.map(({ blocks }, index) => (
          <div key={days[index].date} className="column">
            {blocks.map((block) => (
              <button
                key={`${block.entry.id} ${block.startedAt}`} type="button" {...folding(block.entry, wanted)}
                style={{ top: (block.top - from) * HOUR_HEIGHT, height: (block.bottom - block.top) * HOUR_HEIGHT - 2 }}
                title={`${entryName(block.entry)}, ${times(block)}`} aria-label={`Edit ${entryName(block.entry)}, ${times(block)}`}
                onClick={() => onEdit(block.entry)}
              >
                <Spot activity={block.entry.activity} /><Name entry={block.entry} />
                {single
                  ? <small>{times(block)}{counted(block.entry)}<Tags entry={block.entry} /></small>
                  : block.bottom - block.top >= ROOM_FOR_TIME && <small>{block.running ? `${timeOfDay(block.startedAt)} –` : timeRange(block.startedAt, block.endedAt)}</small>}
              </button>
            ))}
            {days[index].date === today && nowHour !== undefined && (
              <i className="now" style={{ top: (nowHour - from) * HOUR_HEIGHT }} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

const MonthGrid = ({ days, wanted, onOpenDay }: { days: DayTime[]; wanted: Wanted; onOpenDay: (day: string) => void }) => {
  const { now, today, settings } = usePractice();
  const firstWeek = weekOf(days[0].date, settings.weekStartsOn);
  return (
    <div className="month">
      {firstWeek.map((date) => <small key={date} aria-hidden="true">{shortDay(date)}</small>)}
      {days.map((day, index) => {
        const worked = day.entries
          .filter((entry) => entrySeconds(entry, now) > 0)
          .sort((a, b) => entrySeconds(b, now) - entrySeconds(a, now));
        const matching = worked.filter(wanted);
        // "1 more" takes the same room as the one it hides.
        const fits = matching.length === SHOWN_IN_MONTH + 1 ? matching.length : SHOWN_IN_MONTH;
        const listed = matching.slice(0, fits);
        return (
          <button
            key={day.date} type="button" className={day.date === today ? 'cell today' : 'cell'} disabled={day.date > today}
            style={index === 0 ? { gridColumnStart: firstWeek.indexOf(day.date) + 1 } : undefined}
            aria-label={dayLabel(day)} onClick={() => onOpenDay(day.date)}
          >
            <span className="date"><b>{index + 1}</b><small>{day.totals.total > 0 && brief(day.totals.total)}</small></span>
            {worked.map((entry) => <span key={entry.id} {...folding(entry, (one) => listed.includes(one))}><Name entry={entry} /></span>)}
            {matching.length > fits && <small className="more">{matching.length - fits} more</small>}
          </button>
        );
      })}
    </div>
  );
};

/** What these days hold, and how much of each. Press one to see only that, and another to see both. */
const Filters = ({ saved, shown, language, only, onChange }: {
  saved: Entry[]; shown: Entry[]; language: string; only: Kind[]; onChange: (only: Kind[]) => void;
}) => {
  const { now, settings } = usePractice();
  const seconds = (kind: Kind, entries: Entry[]): number =>
    entries.filter((entry) => isOfKind(entry, kind)).reduce((sum, entry) => sum + creditedSeconds(entry, language, now), 0);
  const tags = new Set(settings.languages.flatMap((one) => one.tags).map(({ id }): Kind => `tag:${id}`));
  // One that was picked stays, so it can be let go of on a day without it.
  const found = [...ACTIVITIES, ...tags].filter((kind) => only.includes(kind) || seconds(kind, shown) > 0);
  if (found.length < 2 && only.length === 0) return null;
  return (
    <div className="filters" role="group" aria-label="Show only">
      {found.map((kind) => {
        const on = only.includes(kind);
        const time = seconds(kind, saved);
        return (
          <button
            key={kind} type="button" className={`chip ${kind.startsWith('tag:') ? 'tag' : directionOf(kind as Activity)}`} aria-pressed={on}
            onClick={() => onChange(on ? only.filter((other) => other !== kind) : [...only, kind])}
          >
            {kindName(kind, settings, language)} {time > 0 && <small>{brief(time)}</small>}
          </button>
        );
      })}
      {only.length > 0 && <Button icon="close" onClick={() => onChange([])}>Show all</Button>}
    </div>
  );
};

export const LookBackPage = () => {
  const { view: docket, today, now, settings } = usePractice();
  const params = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  // Not smooth states. The calendar folds things away itself.
  const [language, setLanguage] = useState('all');
  const [only, setOnly] = useState<Kind[]>([]);
  const [dialog, setDialog] = useSmoothState<{ entry?: Entry } | null>(null);
  const day = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : today;
  const view = VIEWS.find((name) => name === search.get('view')) ?? 'week';
  const show = (next: string, as: View = view): void =>
    void navigate(`/look-back/${next > today ? today : next}?view=${as}`, { replace: as === view });

  const dates = { day: [day], week: weekOf(day, settings.weekStartsOn), month: monthOf(day) }[view];
  const all = docket.entries.filter((entry) => entry.status !== 'removed' && dates.includes(entry.day));
  const shown = all.filter((entry) => language === 'all' || entry.languages.some((share) => share.id === language));
  const wanted: Wanted = (entry) => shown.includes(entry) && (only.length === 0 || only.some((kind) => isOfKind(entry, kind)));
  const filed = shown.filter((entry) => entry.status === 'filed');
  const saved = filed.filter(wanted);
  const days = dates.map((date) => ({
    date,
    entries: all.filter((entry) => entry.day === date),
    totals: totalsFor(saved.filter((entry) => entry.day === date), language, now),
  }));
  const unsaved = dates.find((date) => shown.some((entry) => entry.status === 'open' && entry.day === date));
  const waiting = totalsFor(shown.filter((entry) => entry.status === 'open' && entry.day === unsaved), language, now).total;
  const current = dates.includes(today);
  const title = {
    day: longDay(day),
    week: current ? 'This week' : `Week of ${longDay(dates[0]).replace(/^\w+, /, '')}`,
    month: monthName(day),
  }[view];

  return (
    <div className="page sheet wide">
      <div className="spread top">
        <h1>{title}</h1>
        <div className="line">
          <Button disabled={current} onClick={() => show(today)}>Today</Button>
          <IconButton icon="prev" name={`Earlier ${view}`} onClick={() => show(view === 'week' ? shiftDay(day, -7) : shiftDay(dates[0], -1))} />
          <IconButton icon="next" name={`Later ${view}`} disabled={current} onClick={() => show(view === 'week' ? shiftDay(day, 7) : shiftDay(dates[dates.length - 1], 1))} />
        </div>
      </div>
      <div className="spread views">
        <div className="tabs" role="group" aria-label="View">
          {VIEWS.map((name) => (
            <button key={name} type="button" aria-pressed={name === view} onClick={() => show(day, name)}>{name[0].toUpperCase() + name.slice(1)}</button>
          ))}
        </div>
        {settings.languages.length > 1 && (
          <select aria-label="Language" value={language} onChange={(event) => setLanguage(event.target.value)}>
            <option value="all">All languages</option>
            {settings.languages.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
      </div>
      <div className="spread sums">
        <Split totals={totalsFor(saved, language, now)} />
        <div className="line">
          {unsaved && <Button icon="today" look="outline" onClick={() => void navigate(`/review/${unsaved}`)}>Review {duration(waiting)} unsaved</Button>}
          {view === 'day' && <Button icon="plus" onClick={() => setDialog({})}>Add time</Button>}
        </div>
      </div>
      <Filters saved={filed} shown={shown} language={language} only={only} onChange={setOnly} />
      {view === 'month'
        ? <MonthGrid days={days} wanted={wanted} onOpenDay={(date) => show(date, 'day')} />
        : <TimeGrid days={days} wanted={wanted} onOpenDay={(date) => show(date, 'day')} onEdit={(entry) => setDialog({ entry })} />}
      {dialog && <EntryDialog entry={dialog.entry} day={day} onClose={() => setDialog(null)} />}
    </div>
  );
};
