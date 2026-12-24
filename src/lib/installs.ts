import { useSyncExternalStore } from 'react';

export type System = 'windows' | 'mac' | 'android' | 'ios';

/** The kind of device this is, or null for one with nothing to install. */
export const systemOf = ({ userAgent, maxTouchPoints }: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): System | null => {
  if (/android/i.test(userAgent)) return 'android';
  // An iPad calls itself a Mac, but no Mac has a touch screen.
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  if (/windows nt/i.test(userAgent)) return 'windows';
  return /macintosh/i.test(userAgent) ? 'mac' : null;
};

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>;
}
let offered: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const offer = (next: InstallPrompt | null): void => {
  offered = next;
  listeners.forEach((listener) => listener());
};

/** Chrome says once, early, that the site can go on the home screen. */
export const watchForInstall = (): void => {
  window.addEventListener('beforeinstallprompt', (event) => offer(event as InstallPrompt));
  window.addEventListener('appinstalled', () => offer(null));
};

/** Asks to put the site on the home screen, where the browser has a way to ask. */
export const useInstall = (): (() => void) | null => {
  const event = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => offered);
  return event && (() => {
    offer(null);
    void event.prompt();
  });
};
