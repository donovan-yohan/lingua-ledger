import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  entrySeconds, runningInterval, studyDay, timeExercise, type Activity, type Entry, type EntryDetails, type Exercise, type Interval,
} from '../../shared/docket.ts';
import { stepFor, type Step } from '../../shared/goals.ts';
import type { Language, Settings } from '../../shared/settings.ts';
import { createDocketStore, type DocketView } from './docketStore';
import { smoothly, useSmoothState } from './motion';

/** After this long without a break, ask whether the clock was forgotten. */
export const LONG_STRETCH = 3 * 60 * 60 * 1000;

export interface Practice {
  userId: string;
  view: DocketView;
  now: number;
  /** The time at this moment. `now` is the last one drawn, and can lag in a hidden window. */
  clock: () => number;
  today: string;
  settings: Settings;
  /** Languages offered for new practice. */
  languages: Language[];
  open: Entry[];
  running: Entry | undefined;
  /** The running entry, or the one most recently worked on. */
  current: Entry | undefined;
  /** A stretch long enough to have been forgotten, until the learner answers. */
  forgotten: { entry: Entry; interval: Interval } | null;
  lastRemoved: Entry | null;
  /** The goal the last stretch moved, until it has been shown. Only for stops the learner made here. */
  progress: Step | null;
  dismissProgress: () => void;
  /** Returns the entry's id. A title already open today is picked up again instead of repeated. */
  start: (activity: Activity, languageId: string, title?: string) => string;
  exercise: (details: Exercise) => ReturnType<typeof timeExercise>;
  resume: (entry: Entry) => void;
  pause: () => void;
  edit: (entry: Entry, patch: Partial<EntryDetails>, minutes?: number) => void;
  add: (details: EntryDetails, minutes: number) => void;
  remove: (entry: Entry) => void;
  undoRemove: () => void;
  saveDay: (entries: Entry[]) => void;
  stillGoing: () => void;
  stoppedAt: (at: number) => void;
  /** Whether this device was the one to start that stretch. Undefined if it has never noted starting any. */
  startedHere: (intervalId: string) => boolean | undefined;
  syncNow: () => void;
  dismissRefusal: () => void;
  /** Resolves with what was saved. Needs a connection. */
  saveSettings: (change: (settings: Settings) => Settings) => Promise<Settings>;
}

const PracticeContext = createContext<Practice | null>(null);

const newId = (): string => crypto.randomUUID();
const lastWorked = (entry: Entry): number => entry.intervals.at(-1)?.startedAt ?? entry.createdAt;

/** What decides where things sit. Everything else, like a passing second, can change in place. */
const layoutOf = ({ entries, sync, refusal, loaded }: DocketView): string =>
  JSON.stringify([
    sync === 'offline' || sync === 'signed-out' ? sync : '', refusal, loaded,
    entries.map((entry) => [
      entry.id, entry.status, entry.day, entry.activity, entry.tags, entry.title, entry.languages, Boolean(runningInterval(entry)),
    ]),
  ]);

export const PracticeProvider = ({ userId, settings, saveSettings, children }: {
  userId: string;
  settings: Settings;
  saveSettings: Practice['saveSettings'];
  children: ReactNode;
}) => {
  const store = useMemo(() => createDocketStore({ userId }), [userId]);
  useEffect(() => store.connect(), [store]);
  const [view, setView] = useState(store.getView);
  useEffect(() => {
    let layout = layoutOf(store.getView());
    const show = (): void => setView(store.getView());
    show();
    return store.subscribe(() => {
      const next = layoutOf(store.getView());
      if (next === layout) show();
      else smoothly(show);
      layout = next;
    });
  }, [store]);
  const [now, setNow] = useState(store.now);
  const [lastRemoved, setLastRemoved] = useSmoothState<Entry | null>(null);
  const [answered, setAnswered] = useSmoothState<{ intervalId: string; at: number } | null>(null);

  const [progress, setProgress] = useSmoothState<Step | null>(null);
  const dismissProgress = useCallback(() => setProgress(null), [setProgress]);

  const open = useMemo(() => view.entries.filter((entry) => entry.status === 'open'), [view.entries]);
  const running = open.find((entry) => runningInterval(entry));
  const runningId = running && runningInterval(running)?.id;
  useEffect(() => {
    const tick = (): void => setNow(store.now());
    tick();
    const timer = window.setInterval(tick, runningId ? 1000 : 15_000);
    return () => window.clearInterval(timer);
  }, [store, runningId, view]);

  const today = studyDay(now);
  const current = running ?? [...open].sort((a, b) => lastWorked(b) - lastWorked(a))[0];

  const interval = running && runningInterval(running);
  const since = interval && answered?.intervalId === interval.id ? answered.at : interval?.startedAt;
  const forgotten = running && interval && since !== undefined && now - since > LONG_STRETCH ? { entry: running, interval } : null;

  const begin = useCallback(
    (details: EntryDetails) => {
      const entryId = newId();
      store.send({ type: 'start', entryId, intervalId: newId(), details });
      return entryId;
    },
    [store],
  );

  /** Say how far this stretch went, before the press that ends it. */
  const ending = (): void => {
    if (!interval) return;
    const step = stepFor(settings, view.entries, interval.startedAt, store.now());
    if (step) setProgress(step);
  };

  const value: Practice = {
    userId, view, now, clock: store.now, today, settings, open, running, current, forgotten, lastRemoved, progress, dismissProgress, saveSettings,
    languages: settings.languages.filter((language) => language.active),
    exercise: (details) => {
      ending();
      return timeExercise(store, details);
    },
    start: (activity, languageId, title = '') => {
      ending();
      const day = studyDay(store.now());
      const same = title && open.find((entry) =>
        entry.title === title && entry.activity === activity && entry.day === day
        && entry.languages.length === 1 && entry.languages[0].id === languageId);
      if (!same) return begin({ activity, tags: [], title, note: '', link: '', day, languages: [{ id: languageId, weight: 1 }] });
      store.send({ type: 'resume', entryId: same.id, intervalId: newId() });
      return same.id;
    },
    resume: (entry) => {
      ending();
      const day = studyDay(store.now());
      if (entry.day === day) {
        store.send({ type: 'resume', entryId: entry.id, intervalId: newId() });
      } else {
        // Yesterday's row keeps yesterday's time. Picking it up again is a new row for today.
        const { activity, tags, title, note, link, languages } = entry;
        begin({ activity, tags, title, note, link, languages, day });
      }
    },
    pause: () => {
      ending();
      if (running) store.send({ type: 'pause' });
    },
    edit: (entry, patch, minutes) => {
      // Send only what changed here, so an untouched field cannot overwrite another device's edit.
      const changed = Object.fromEntries(
        Object.entries(patch).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(entry[field as keyof EntryDetails])),
      );
      const correction = minutes === undefined
        ? {}
        : { correction: { seconds: Math.round(minutes * 60), taps: entry.taps.map((tap) => tap.id) } };
      const all = { ...changed, ...correction };
      if (Object.keys(all).length > 0) store.send({ type: 'edit', entryId: entry.id, patch: all });
    },
    add: (details, minutes) =>
      store.send({ type: 'add', entryId: newId(), seconds: Math.round(minutes * 60), details }),
    remove: (entry) => {
      store.send({ type: 'remove', entryId: entry.id });
      setLastRemoved(entry);
    },
    undoRemove: () => {
      if (lastRemoved) store.send({ type: 'restore', entryId: lastRemoved.id });
      setLastRemoved(null);
    },
    saveDay: (entries) => {
      const at = store.now();
      const worked = entries.filter((entry) => entrySeconds(entry, at) > 0);
      const untouched = entries.filter((entry) => entrySeconds(entry, at) === 0);
      store.send(
        ...untouched.map((entry) => ({ type: 'remove', entryId: entry.id }) as const),
        ...(worked.length > 0 ? [{ type: 'file', entryIds: worked.map((entry) => entry.id) } as const] : []),
      );
      setLastRemoved(null);
    },
    stillGoing: () => {
      if (interval) setAnswered({ intervalId: interval.id, at: store.now() });
    },
    stoppedAt: (at) => {
      if (interval) store.send({ type: 'pause', at });
    },
    startedHere: store.startedHere,
    syncNow: () => void store.sync(),
    dismissRefusal: store.dismissRefusal,
  };

  return <PracticeContext.Provider value={value}>{children}</PracticeContext.Provider>;
};

// Classroom also works for guests, without a ledger.
// oxlint-disable-next-line react/only-export-components
export const useOptionalPractice = () => useContext(PracticeContext);

// The provider and its hook share one context instance on purpose.
// oxlint-disable-next-line react/only-export-components
export const usePractice = (): Practice => {
  const practice = useContext(PracticeContext);
  if (!practice) throw new Error('usePractice must be used inside PracticeProvider');
  return practice;
};
