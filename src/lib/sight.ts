declare global {
  interface Window {
    /** The Android app. src/lib/phone.ts gives it a better shape. */
    LedgerPhone?: { call: (id: string, command: string, given: string) => void };
  }
}

/**
 * The Android app's timer page. Nobody ever sees it, but Android calls it visible. Were it
 * hidden, Android would freeze it, along with the lock that lets one page send at a time.
 */
export const outOfSight = typeof window !== 'undefined' && Boolean(window.LedgerPhone) && window.location.pathname === '/mini';
/** Whether someone may be looking, so it is worth asking the server for news. */
export const inView = (): boolean => !outOfSight && document.visibilityState === 'visible';
