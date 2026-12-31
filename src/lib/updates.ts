import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

const HOUR = 60 * 60_000;

let siteIsNewer = false;
const listeners = new Set<() => void>();

/** The page may already be the new one, when it loaded just before its copy was made. */
const isOutdated = async (): Promise<boolean> => {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"]');
  const kept = await caches.match('/');
  return Boolean(script && kept && !(await kept.text()).includes(new URL(script.src).pathname));
};

/** Keep a copy of the site on this device, and notice when a newer one arrives. */
export const keepOffline = (): void => {
  if (!('serviceWorker' in navigator)) return;
  const worker = navigator.serviceWorker;
  worker.addEventListener('controllerchange', () => {
    const controller = worker.controller;
    if (!controller) return;
    const checkCopy = () => {
      if (controller.state !== 'activated') return;
      void isOutdated().then((outdated) => {
        if (worker.controller !== controller) return;
        siteIsNewer = outdated;
        listeners.forEach((listener) => listener());
      }).catch(() => undefined);
    };
    // Until activation ends, caches.match can still return the previous page.
    if (controller.state === 'activating') controller.addEventListener('statechange', checkCopy, { once: true });
    else checkCopy();
  });
  worker.register('/offline.js').then(async (registration) => {
    const check = (): void => void registration.update().catch(() => undefined);
    window.setInterval(check, HOUR);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    await worker.ready;
    window.ledgerDesktop?.opensOffline?.();
  // Private windows may not allow it. Everything else still works.
  }).catch(() => undefined);
};

/** True once this page is older than the copy that would open now. */
export const useSiteUpdate = (): boolean =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => siteIsNewer);

export interface AppUpdate {
  phase: 'ready' | 'installing' | 'failed';
  install: () => void;
}

/** A newer desktop app, which fetches and installs itself. Most changes arrive with the site and never need one. */
export const useAppUpdate = (): AppUpdate | null => {
  const [phase, setPhase] = useState<AppUpdate['phase'] | null>(null);
  const updater = window.ledgerDesktop?.updater;
  useEffect(() => {
    if (!updater) return;
    const check = (): void => void updater.find()
      .then((version) => { if (version) setPhase((now) => now ?? 'ready'); })
      .catch(() => undefined);
    check();
    const timer = window.setInterval(check, 6 * HOUR);
    window.addEventListener('online', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [updater]);
  const install = useCallback(() => {
    setPhase('installing');
    // A desktop app is replaced before this returns. On a phone, Android may still be asking.
    updater?.install().then(() => setPhase('ready'), () => setPhase('failed'));
  }, [updater]);
  return phase && { phase, install };
};
