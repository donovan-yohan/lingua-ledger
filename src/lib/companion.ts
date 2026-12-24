import { useCallback, useEffect, useRef, useState } from 'react';
import { runningInterval, type Activity } from '../../shared/docket.ts';
import type { AppActivity } from './desktop';
import { usePractice } from './practice';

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
/** After this long out of use, an app may ask again. */
const FORGET_OFFER = 5 * 60_000;

export interface Following {
  offer: AppActivity | null;
  /** Apps already asked about, and when each was last in use. */
  asked: Record<string, number>;
  /** The entry an app started. `auto` marks a pause this made, which is the only kind it may undo. */
  timing: { entryId: string; appId: string; seenAt: number; leftAt: number | null; auto: boolean } | null;
}
export const NOTHING: Following = { offer: null, asked: {}, timing: null };

interface Seen {
  active: AppActivity[];
  now: number;
  runningId: string | undefined;
  /** When the running clock last started, here or on another device. */
  runningSince?: number;
  /** Entries that can still be resumed today. */
  openIds: string[];
}
type Step = { next: Following; pauseAt?: number; resume?: string };

/** One look at the picked apps. Only an answer from the learner starts something new. */
export const step = (state: Following, { active, now, runningId, runningSince = 0, openIds }: Seen): Step => {
  const inUse = active.filter((app) => app.playing !== false);
  const asked = Object.fromEntries(Object.entries(state.asked).filter(([, at]) => now - at < FORGET_OFFER));
  // A paused video is still there. Playing it again is not a reason to ask twice.
  for (const app of active) if (app.id in asked) asked[app.id] = now;

  let { timing } = state;
  // They paused it by hand, then left the app for a while. Coming back is a fresh start, so it may ask.
  const moved = timing && !timing.auto && !runningId && !(timing.appId in asked);
  if (timing && (moved || (runningId && runningId !== timing.entryId) || !openIds.includes(timing.entryId))) timing = null;
  if (timing) {
    const { appId, entryId, seenAt } = timing;
    timing = { ...timing, seenAt: now };
    const here = inUse.some((app) => app.id === appId);
    if (runningId || timing.auto || here) asked[appId] = now;
    if (runningId) {
      if (now - seenAt >= MISSED && runningSince < seenAt) {
        return { next: { offer: null, asked, timing: { ...timing, auto: true } }, pauseAt: timing.leftAt ?? seenAt };
      }
      const leftAt = here ? null : timing.leftAt ?? now;
      const grace = appId.startsWith('media:') ? MEDIA_GRACE : FRONT_GRACE;
      if (leftAt !== null && now - leftAt >= grace) {
        return { next: { offer: null, asked, timing: { ...timing, leftAt, auto: true } }, pauseAt: leftAt };
      }
      return { next: { offer: null, asked, timing: { ...timing, leftAt, auto: false } } };
    }
    if (timing.auto && here) return { next: { offer: null, asked, timing: { ...timing, leftAt: null, auto: false } }, resume: entryId };
    if (timing.auto || here) return { next: { offer: null, asked, timing } };
  }
  if (runningId) return { next: { offer: null, asked, timing } };

  const offer = inUse.find((app) => app.id === state.offer?.id) ?? inUse.find((app) => !(app.id in asked)) ?? null;
  return { next: { offer, asked: offer ? { ...asked, [offer.id]: now } : asked, timing } };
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

/** Runs in the small window only, so two pages never answer the same app. */
export const useCompanion = () => {
  const practice = usePractice();
  const [apps] = useWatchedApps();
  // Kept so that closing the app in the middle of something does not leave its clock running.
  const key = `ledger:${practice.userId}:following`;
  const [following, setFollowing] = useState<Following>(() => ({ ...read(key, NOTHING), offer: null }));
  const latest = useRef({ practice, following, apps });
  useEffect(() => {
    latest.current = { ...latest.current, practice, apps };
  });
  const companion = window.ledgerDesktop?.companion;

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
      const { practice: { running, open, today, clock, stoppedAt, resume }, following: before, apps: picked } = latest.current;
      const active = (event as CustomEvent<AppActivity[]>).detail.filter((app) => picked.some((one) => one.id === app.id));
      const { next, pauseAt, resume: resumeId } = step(before, {
        active, now: clock(), runningId: running?.id, runningSince: running && runningInterval(running)?.startedAt, openIds: open.filter((entry) => entry.day === today).map((entry) => entry.id),
      });
      change(next);
      if (pauseAt !== undefined) stoppedAt(pauseAt);
      const back = open.find((entry) => entry.id === resumeId);
      if (back) resume(back);
      if (next.offer && next.offer.id !== before.offer?.id) {
        companion.offer(next.offer.name);
        // Out of sight on a phone, this may not have heard about a clock running elsewhere.
        if (window.ledgerDesktop?.phone) latest.current.practice.syncNow();
      }
      if (!next.offer && before.offer && !running) window.ledgerDesktop?.hideMini();
    };
    window.addEventListener('ledger-activity', look);
    return () => window.removeEventListener('ledger-activity', look);
  }, [companion, change]);

  const app = apps.find((one) => one.id === following.offer?.id);
  const offer: Offer | null = app && following.offer && !practice.running ? { app, title: following.offer.title } : null;
  return {
    offer,
    accept: (title: string) => {
      if (!app) return;
      const entryId = practice.start(app.activity, app.languageId, title);
      change({ ...latest.current.following, offer: null, timing: { entryId, appId: app.id, seenAt: practice.clock(), leftAt: null, auto: false } });
    },
    decline: () => {
      change({ ...latest.current.following, offer: null });
      window.ledgerDesktop?.hideMini();
    },
  };
};
