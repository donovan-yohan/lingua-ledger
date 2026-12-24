/** A picked app in use right now. `playing` is null for one that is only in front. */
export interface AppActivity {
  id: string;
  name: string;
  title: string;
  artist: string;
  playing: boolean | null;
}

/** Noticing practice in other apps. Missing where the computer has no way to. */
export interface CompanionBridge {
  /** Apps open now. Players only appear while they have something loaded. */
  list: () => Promise<{ id: string; name: string }[]>;
  /** The only apps to look at. Each look arrives as a `ledger-activity` event. */
  watch: (ids: string[]) => void;
  /** Show the small window without taking the keyboard. */
  offer: () => void;
  hide: () => void;
  drag: () => void;
  startsWithSystem: () => Promise<boolean>;
  startWithSystem: (on: boolean) => Promise<boolean>;
}

/** What the desktop app adds. Everything else is the same website. */
export interface DesktopBridge {
  openMini: () => void;
  showMain: () => void;
  openBrowser: (url: string) => void;
  companion?: CompanionBridge;
}

declare global {
  interface Window {
    ledgerDesktop?: DesktopBridge;
    documentPictureInPicture?: { requestWindow: (size: { width: number; height: number }) => Promise<Window> };
  }
}

const SIZE = { width: 300, height: 168 };

/** Float the timer: above other apps where the browser allows it, otherwise in a small window. */
export const openMini = async (): Promise<boolean> => {
  if (window.ledgerDesktop) {
    window.ledgerDesktop.openMini();
    return true;
  }
  if (window.documentPictureInPicture) {
    try {
      const pip = await window.documentPictureInPicture.requestWindow(SIZE);
      const frame = pip.document.createElement('iframe');
      frame.src = '/mini';
      frame.title = 'Mini timer';
      frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
      pip.document.body.append(frame);
      return true;
    } catch {
      // Fall through to an ordinary small window.
    }
  }
  return window.open('/mini', 'ledger-mini', `popup,width=${SIZE.width},height=${SIZE.height}`) !== null;
};

export const leaveMini = (): void => {
  if (window.ledgerDesktop) {
    window.ledgerDesktop.showMain();
    return;
  }
  const own = window.top ?? window;
  (own.opener as Window | null)?.focus();
  own.close();
};
