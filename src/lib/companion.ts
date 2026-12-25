import { useCallback, useEffect, useRef, useState } from 'react';
import { runningInterval, studyDay, type Activity, type Interval } from '../../shared/docket.ts';
import type { AppActivity } from './desktop';
import { usePractice, type Practice } from './practice';

/** An app the learner picked on this computer, and what using it counts as. */
export interface WatchedApp {
  id: string;
  name: string;
  languageId: string;
  activity: Activity;
}

/** A pause in a video is clear at once, give or take a gap between two. Looking away from an app is not. */
const MEDIA_GRACE = 5_000;
const FRONT_GRACE = 2 * 60_000;
/** Looks come every second. A gap this long means the computer slept or the app was closed. */
const MISSED = 60_000;
/** An app they said "Not now" to, or paused by hand, stays quiet until it has been away this long. */
const QUIET = 5 * 60_000;
/** Gone for less than this is still the same visit, and one visit gets one question. */
const VISIT = 10_000;

export interface Following {
  offer: AppActivity | null;
  /** Apps they said "Not now" to, and when each was last there. */
  asked: Record<string, number>;
  /** Apps whose question came up this visit, answered or not, and when each was last there. */
  shown: Record<string, number>;
  /** The entry an app started. `auto` marks a pause this made, which is the only kind it may undo. */
  timing: {
    entryId: string; appId: string; seenAt: number; leftAt: number | null; auto: boolean;
    /** Just started, and maybe not on the page yet. */
    isNew?: boolean;
  } | null;
}
export const NOTHING: Following = { offer: null, asked: {}, shown: {}, timing: null };

interface Seen {
  active: AppActivity[];
  now: number;
  runningId: string | undefined;
  /** When the running clock last started, here or on another device. */
  runningSince?: number;
  /** False when the running clock was last started on another device, which is then the one to stop it. */
  startedHere?: boolean;
  /** Entries that can still be resumed today. */
  openIds: string[];
  /** False while a question would not be seen, so that it is not used up. */
  mayAsk?: boolean;
}
type Step = { next: Following; pauseAt?: number; resume?: string };

/** One look at the picked apps. Only an answer from the learner starts something new. */
export const step = (state: Following, { active, now, runningId, runningSince = 0, startedHere = true, openIds, mayAsk = true }: Seen): Step => {
  const inUse = active.filter((app) => app.playing !== false);
  // A paused video is still there. Playing it again is not a new visit.
  const there = (id: string): boolean => active.some((app) => app.id === id);
  const recent = (times: Record<string, number>, limit: number): Record<string, number> =>
    Object.fromEntries(Object.entries(times).filter(([, at]) => now - at < limit).map(([id, at]) => [id, there(id) ? now : at]));
  const asked = recent(state.asked, QUIET);
  const shown = recent(state.shown, VISIT);

  let { timing } = state;
  let pauseAt: number | undefined;
  const silent = (): Step => ({ next: { offer: null, asked, shown, timing }, pauseAt });
  if (timing?.isNew) {
    if (runningId !== timing.entryId && now - timing.seenAt < VISIT) return silent();
    timing = { ...timing, isNew: false };
  }
  if (timing && (runningId ? runningId !== timing.entryId || !startedHere : !openIds.includes(timing.entryId))) {
    // Saved, or replaced by something they started themselves. No need to ask about the app they are looking at.
    if (there(timing.appId) && now - timing.seenAt < VISIT) shown[timing.appId] = now;
    timing = null;
  }
  if (runningId && !timing) return silent();
  if (timing) {
    const { appId, entryId, seenAt } = timing;
    const here = inUse.some((app) => app.id === appId);
    if (runningId) {
      if (now - seenAt >= MISSED && runningSince < seenAt) {
        pauseAt = Math.max(timing.leftAt ?? seenAt, runningSince);
        // Yesterday's entry stays in yesterday, so there is nothing to come back to.
        timing = openIds.includes(entryId) ? { ...timing, seenAt: now, auto: true } : null;
        return silent();
      }
      // Pressing resume while away starts the wait again.
      const leftAt = here ? null : Math.max(timing.leftAt ?? now, runningSince);
      const media = appId.startsWith('media:');
      const over = leftAt !== null && now - leftAt >= (media ? MEDIA_GRACE : FRONT_GRACE);
      if (over) pauseAt = leftAt;
      timing = { ...timing, seenAt: now, leftAt, auto: over };
      // Between two videos nobody has left yet.
      if (here || (media && !over)) return silent();
    } else if (timing.auto) {
      timing = { ...timing, seenAt: now };
      if (here) {
        timing = { ...timing, leftAt: null, auto: false };
        return { ...silent(), resume: entryId };
      }
    } else {
      const leftAt = there(appId) && now - seenAt < QUIET ? null : timing.leftAt ?? seenAt;
      // They paused it by hand, then left the app for a while. Coming back is a fresh start.
      timing = leftAt !== null && now - leftAt >= QUIET ? null : { ...timing, seenAt: now, leftAt };
    }
  }

  const may = (app: AppActivity): boolean => mayAsk && app.id !== timing?.appId && !(app.id in asked);
  const offer = inUse.find((app) => app.id === state.offer?.id && may(app)) ?? inUse.find((app) => may(app) && !(app.id in shown)) ?? null;
  if (offer) shown[offer.id] = now;
  return { next: { offer, asked, shown, timing }, pauseAt };
};

const keyFor = (userId: string): string => `ledger:${userId}:apps`;
const read = <Kept,>(key: string, otherwise: Kept): Kept => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null) ?? otherwise;
  } catch {
    return otherwise;
  }
};

/** Picked apps stay on this computer. They are never sent to the server. */
export const useWatchedApps = (): [WatchedApp[], (apps: WatchedApp[]) => void] => {
  const key = keyFor(usePractice().userId);
  const [apps, setApps] = useState(() => read<WatchedApp[]>(key, []));
  useEffect(() => {
    // The main window and the small one are separate pages with the same storage.
    const changed = (event: StorageEvent): void => {
      if (event.key === key) setApps(read<WatchedApp[]>(key, []));
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [key]);
  const save = useCallback((next: WatchedApp[]) => {
    localStorage.setItem(key, JSON.stringify(next));
    // Browsers tell every page but this one, and other parts of this page want to know too.
    window.dispatchEvent(new StorageEvent('storage', { key }));
  }, [key]);
  return [apps, save];
};

export interface Offer {
  app: WatchedApp;
  title: string;
}

/** Until this device has noted a start of its own, a clock it was already following counts as its own. */
const isOurs = ({ id, startedAt }: Interval, { timing }: Following, startedHere: Practice['startedHere']): boolean =>
  startedHere(id) ?? startedAt <= (timing?.seenAt ?? 0);

/** Runs in the small window only, so two pages never answer the same app. */
export const useCompanion = () => {
  const practice = usePractice();
  const [apps] = useWatchedApps();
  // Kept so that closing the app in the middle of something does not leave its clock running.
  const key = `ledger:${practice.userId}:following`;
  const [following, setFollowing] = useState<Following>(() => ({ ...NOTHING, ...read(key, NOTHING), offer: null }));
  const latest = useRef({ practice, following, apps });
  useEffect(() => {
    latest.current = { ...latest.current, practice, apps };
  });
  const { companion, phone } = window.ledgerDesktop ?? {};
  /** A phone shows its question as a notification, so there is no point asking before those are allowed. */
  const seen = useRef(!phone);

  const ids = apps.map((app) => app.id).join('\n');
  useEffect(() => companion?.watch(ids ? ids.split('\n') : []), [companion, ids]);

  const change = useCallback((next: Following) => {
    latest.current.following = next;
    localStorage.setItem(key, JSON.stringify(next));
    setFollowing(next);
  }, [key]);

  useEffect(() => {
    if (!companion) return;
    const look = (event: Event): void => {
      const { practice: { running, open, clock, stoppedAt, resume, startedHere }, following: before, apps: picked } = latest.current;
      let active = (event as CustomEvent<AppActivity[]>).detail.filter((app) => picked.some((one) => one.id === app.id));
      // Answering puts this window in front of the app it asks about, and may mean pausing the video. That is not leaving.
      const { offer: put } = before;
      if (put && !phone && document.hasFocus()) active = [put, ...active.filter((app) => app.id !== put.id)];
      const now = clock();
      // `practice.today` is the day last drawn, and can lag behind just after the study day turns.
      const day = studyDay(now);
      const interval = running && runningInterval(running);
      const { next, pauseAt, resume: resumeId } = step(before, {
        active, now, runningId: running?.id, runningSince: interval?.startedAt, startedHere: interval && isOurs(interval, before, startedHere),
        openIds: open.filter((entry) => entry.day === day).map((entry) => entry.id), mayAsk: seen.current,
      });
      // Taking the permission away again restarts the app, so once is enough.
      if (!seen.current && active.length > 0) void phone?.access().then(({ notifications }) => { seen.current = notifications; }, () => undefined);
      change(next);
      if (pauseAt !== undefined) stoppedAt(pauseAt);
      const back = open.find((entry) => entry.id === resumeId);
      if (back) resume(back);
      if (next.offer && next.offer.id !== before.offer?.id) {
        companion.offer(next.offer.name);
        // Out of sight on a phone, this may not have heard about a clock running elsewhere.
        if (phone) latest.current.practice.syncNow();
      }
      // The small window goes back to the clock. On a phone the question is a notification of its own.
      if (!next.offer && before.offer && (phone || !running)) window.ledgerDesktop?.hideMini();
    };
    window.addEventListener('ledger-activity', look);
    return () => window.removeEventListener('ledger-activity', look);
  }, [companion, phone, change]);

  const app = apps.find((one) => one.id === following.offer?.id);
  const { running } = practice;
  // While the clock of the app they left runs out, another app may already ask.
  const free = !running || running.id === following.timing?.entryId;
  const offer: Offer | null = app && following.offer && free ? { app, title: following.offer.title } : null;
  return {
    offer,
    accept: (title: string) => {
      if (!app || !offer) return;
      const { timing } = latest.current.following;
      const interval = running && runningInterval(running);
      // Back to when they left the last app, unless another device has been counting since.
      if (interval && timing?.leftAt != null && isOurs(interval, latest.current.following, practice.startedHere)) {
        practice.stoppedAt(Math.max(timing.leftAt, interval.startedAt));
      }
      const entryId = practice.start(app.activity, app.languageId, title);
      change({ ...latest.current.following, offer: null, timing: { entryId, appId: app.id, seenAt: practice.clock(), leftAt: null, auto: false, isNew: true } });
    },
    decline: () => {
      const { offer: put, asked } = latest.current.following;
      if (put) change({ ...latest.current.following, offer: null, asked: { ...asked, [put.id]: practice.clock() } });
      if (phone || !running) window.ledgerDesktop?.hideMini();
    },
  };
};
