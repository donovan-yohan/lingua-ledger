import { useEffect, useRef, useState } from 'react';
import { entrySeconds, runningInterval, type Entry } from '../../shared/docket.ts';
import { useWatchedApps } from './companion';
import type { DesktopBridge } from './desktop';
import { activityName, entryName, languageNames } from './format';
import { usePractice } from './practice';

export interface PhoneAccess {
  /** May see which app is open. */
  usage: boolean;
  notifications: boolean;
}

/** What the timer in the phone's notifications says. */
interface PhoneClock {
  title: string;
  detail: string;
  seconds: number;
  running: boolean;
}

/** What only the Android app has. The other side is app/android/src/Page.kt. */
export interface PhoneBridge {
  access: () => Promise<PhoneAccess>;
  allowUsage: () => void;
  appInfo: () => void;
  allowNotifications: () => void;
  /** Make sure the timer page is running out of sight. */
  wake: () => void;
  /** The timer page is up and signed in. */
  ready: () => void;
  timer: (clock: PhoneClock | null) => void;
}

/** The Android app offers one plain function. This gives it the same shape as the desktop apps. */
export const connectPhone = (): void => {
  const native = window.LedgerPhone;
  if (!native) return;
  const waiting = new Map<string, { resolve: (value: unknown) => void; reject: (problem: Error) => void }>();
  window.addEventListener('ledger-answer', (event) => {
    const { id, value, error } = (event as CustomEvent<{ id: string; value?: unknown; error?: string }>).detail;
    const asker = waiting.get(id);
    waiting.delete(id);
    if (error === undefined) asker?.resolve(value);
    else asker?.reject(new Error(error));
  });
  const call = <Result = unknown>(command: string, given: object = {}): Promise<Result> =>
    new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      native.call(id, command, JSON.stringify(given));
    });
  const tell = (command: string, given?: object): void => void call(command, given).catch(() => undefined);
  const bridge: DesktopBridge = {
    openMini: () => undefined,
    hideMini: () => tell('hide'),
    dragMini: () => undefined,
    showMain: () => undefined,
    openBrowser: (url) => tell('openBrowser', { url }),
    updater: { find: () => call('findUpdate'), install: () => call('installUpdate') },
    companion: {
      list: () => call('list'),
      watch: (ids) => tell('watch', { ids }),
      offer: (name) => tell('offer', { name }),
      // Android brings the app back by itself after a restart.
      startsWithSystem: () => Promise.resolve(null),
      startWithSystem: () => Promise.resolve(null),
    },
    phone: {
      access: () => call('access'),
      allowUsage: () => tell('allowUsage'),
      appInfo: () => tell('appInfo'),
      allowNotifications: () => tell('allowNotifications'),
      wake: () => tell('wake'),
      ready: () => tell('ready'),
      timer: (timer) => tell('timer', { timer }),
    },
  };
  window.ledgerDesktop = bridge;
};

/** What Android has allowed, checked again on returning from its settings. */
export const usePhoneAccess = (): PhoneAccess | null => {
  const [access, setAccess] = useState<PhoneAccess | null>(null);
  useEffect(() => {
    const phone = window.ledgerDesktop?.phone;
    if (!phone) return;
    const look = (): void => void phone.access().then(setAccess, () => undefined);
    look();
    window.addEventListener('ledger-access', look);
    return () => window.removeEventListener('ledger-access', look);
  }, []);
  return access;
};

const ASKED = 'ledger:asked-to-notify';

/** On the app's own screens: keep the timer going out of sight while there is something for it to do. */
export const usePhoneWake = (): void => {
  const { running } = usePractice();
  const [apps] = useWatchedApps();
  const runningId = running?.id;
  const ids = apps.map((app) => app.id).join('\n');
  useEffect(() => {
    const { phone, companion } = window.ledgerDesktop ?? {};
    if (phone) companion?.watch(ids ? ids.split('\n') : []);
  }, [ids]);
  useEffect(() => {
    const phone = window.ledgerDesktop?.phone;
    if (!phone || !runningId) return;
    phone.wake();
    // The first clock is the moment a timer in the notifications makes sense.
    if (localStorage.getItem(ASKED)) return;
    localStorage.setItem(ASKED, 'yes');
    void phone.access().then(({ notifications }) => { if (!notifications) phone.allowNotifications(); }, () => undefined);
  }, [runningId]);
};

/** On the page out of sight: show the clock in the notifications, and do what is pressed there. */
export const usePhoneTimer = ({ accept, decline }: { accept: (title: string) => void; decline: () => void }): void => {
  const practice = usePractice();
  const { running, open, today, settings, clock, syncNow } = practice;
  /** The last clock to run since this page opened. It stays after a pause, until Done. */
  const [followed, setFollowed] = useState<string | null>(null);
  if (running && running.id !== followed) setFollowed(running.id);
  const entry: Entry | undefined = running ?? open.find((one) => one.id === followed && one.day === today);

  // The phone counts the seconds itself, so tell it only when something else changes.
  const title = entry && entryName(entry);
  const activity = entry && activityName(entry.activity);
  const says = entry && JSON.stringify([
    title, [languageNames(entry, settings), activity !== title && activity].filter(Boolean).join(' · '), entry.taps, entry.correction, entry.intervals,
  ]);
  const latest = useRef({ practice, entry, accept, decline });
  useEffect(() => { latest.current = { practice, entry, accept, decline }; });

  const phone = window.ledgerDesktop?.phone;
  useEffect(() => phone?.ready(), [phone]);
  useEffect(() => {
    const now = latest.current.entry;
    phone?.timer(says && now ? {
      title: entryName(now),
      detail: JSON.parse(says)[1] as string,
      seconds: Math.floor(entrySeconds(now, clock())),
      running: Boolean(runningInterval(now)),
    } : null);
  }, [phone, says, clock]);

  // A hidden page does not ask for news by itself. While a clock runs, it may have been stopped on another device.
  const runningId = running?.id;
  useEffect(() => {
    if (!phone || !runningId) return;
    const timer = window.setInterval(syncNow, 60_000);
    return () => window.clearInterval(timer);
    // syncNow is new on every render but always does the same thing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, runningId]);

  useEffect(() => {
    if (!phone) return;
    const pressed = (event: Event): void => {
      const { practice: { pause, resume }, entry: shown, accept: start, decline: later } = latest.current;
      const press = (event as CustomEvent<string>).detail;
      if (press === 'start') start('');
      if (press === 'later') later();
      if (press === 'pause') pause();
      if (press === 'resume' && shown) resume(shown);
      if (press === 'done') setFollowed(null);
    };
    window.addEventListener('ledger-press', pressed);
    return () => window.removeEventListener('ledger-press', pressed);
  }, [phone]);
};
