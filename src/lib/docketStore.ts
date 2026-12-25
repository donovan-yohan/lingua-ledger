import { learnerHeader } from './api.ts';
import { inView } from './sight.ts';
import {
  applyOp, latest, Refused, renameFocuses, stamp, type Change, type Docket, type DocketOp, type Entry, type OpResult,
} from '../../shared/docket.ts';

export type SyncState = 'synced' | 'saving' | 'offline' | 'signed-out';

export interface DocketView {
  entries: Entry[];
  sync: SyncState;
  /** The last change the server would not accept, in words the learner can act on. */
  refusal: string | null;
  loaded: boolean;
}

interface QueuedOp {
  key: string;
  op: DocketOp;
}

export interface DocketStore {
  getView: () => DocketView;
  subscribe: (listener: () => void) => () => void;
  /** Give `at` only for something that happened earlier than now. */
  send: (...changes: Change[]) => void;
  dismissRefusal: () => void;
  /** Whether this device was the one to start that stretch. Undefined if it has never noted starting any. */
  startedHere: (intervalId: string) => boolean | undefined;
  /** Server-corrected time in epoch milliseconds. */
  now: () => number;
  /** Resolves once everything queued has been delivered or delivery has failed. */
  sync: () => Promise<SyncState>;
  connect: () => () => void;
}

export interface DocketStoreOptions {
  userId: string;
  request?: typeof fetch;
  storage?: Storage;
  clock?: () => number;
}

const POLL_MS = 4000;
/** A connection that is there but silent counts as none after this long. Sending again is always safe. */
const PATIENCE = 30_000;
const BATCH = 50;

const optimistic = (entries: Entry[], ops: DocketOp[]): Entry[] =>
  ops.reduce((current, op) => {
    try {
      return applyOp(current, op);
    } catch (error) {
      if (error instanceof Refused) return current;
      throw error;
    }
  }, entries);

/**
 * The learner's docket in this browser. Changes appear at once, wait in local
 * storage until the server has them, and are safe to deliver more than once.
 */
export const createDocketStore = ({
  userId,
  request = (path, init) => fetch(path, { ...init, signal: AbortSignal.timeout(PATIENCE) }),
  storage = window.localStorage,
  clock = Date.now,
}: DocketStoreOptions): DocketStore => {
  const queueKey = `ledger:${userId}:queue`;
  const docketKey = `ledger:${userId}:docket`;
  const startedKey = `ledger:${userId}:started`;
  const read = <Value>(key: string, fallback: Value): Value => {
    try {
      return (JSON.parse(storage.getItem(key) ?? 'null') as Value | null) ?? fallback;
    } catch {
      return fallback;
    }
  };

  /** A copy kept since before tags existed has none. */
  const readDocket = (): Docket | null => {
    const kept = read<Docket | null>(docketKey, null);
    return kept && { ...kept, entries: kept.entries.map((entry) => ({ ...renameFocuses(entry), tags: renameFocuses(entry).tags ?? [] })) };
  };

  let docket = readDocket();
  // Memory stays authoritative for this tab if storage is full or blocked.
  let queue = read<QueuedOp[]>(queueKey, []);
  let offset = 0;
  /** Until the first reply, the server's clock is unknown even if the docket is cached. */
  let heardFromServer = false;
  /** False once a write fails. From then on this tab's memory holds work storage does not. */
  let stored = true;
  let sync: SyncState = queue.length > 0 ? 'saving' : 'synced';
  let refusal: string | null = null;
  let lastStarted: string | null = null;
  const listeners = new Set<() => void>();
  const now = (): number => clock() + offset;

  const expected = (): Entry[] => optimistic(docket?.entries ?? [], queue.map((item) => item.op));
  const buildView = (): DocketView => ({
    entries: expected().filter((entry) => entry.status !== 'removed'),
    sync,
    refusal,
    loaded: docket !== null,
  });
  let view = buildView();
  const publish = (): void => {
    view = buildView();
    listeners.forEach((listener) => listener());
  };

  const saveQueue = (change: (queued: QueuedOp[]) => QueuedOp[]): void => {
    queue = change(queue);
    try {
      // Another tab may have queued work since this one last looked.
      storage.setItem(queueKey, JSON.stringify(change(read<QueuedOp[]>(queueKey, []))));
    } catch {
      stored = false;
    }
  };
  const mergeQueue = (): void => {
    const shared = read<QueuedOp[]>(queueKey, []);
    const known = new Set(shared.map((item) => item.key));
    queue = [...shared, ...queue.filter((item) => !known.has(item.key))];
  };
  const accept = (next: Docket): void => {
    offset = next.now - clock();
    heardFromServer = true;
    if (docket && next.version < docket.version) return;
    docket = next;
    try {
      storage.setItem(docketKey, JSON.stringify(next));
    } catch {
      // The server copy is authoritative.
    }
  };

  const deliver = async (): Promise<SyncState> => {
    mergeQueue();
    try {
      do {
        const batch = queue.slice(0, BATCH);
        const response = batch.length > 0
          ? await request('/api/docket', {
              method: 'POST',
              headers: { ...learnerHeader(userId), 'Content-Type': 'application/json' },
              body: JSON.stringify({ ops: batch.map((item) => item.op) }),
            })
          : await request(`/api/docket?since=${heardFromServer ? docket?.version : ''}`, { headers: learnerHeader(userId) });
        if (response.status === 401) return 'signed-out';
        if (!response.ok) return 'offline';
        if (response.status !== 204) {
          const body = (await response.json()) as Docket | { docket: Docket; results: OpResult[] };
          if ('results' in body) {
            const delivered = new Set(batch.map((item) => item.key));
            refusal = body.results.find((result) => !result.ok)?.error ?? refusal;
            accept(body.docket);
            saveQueue((queued) => queued.filter((item) => !delivered.has(item.key)));
          } else {
            accept(body);
          }
        }
      } while (queue.length > 0);
      return 'synced';
    } catch {
      return 'offline';
    }
  };

  let inFlight: Promise<SyncState> | null = null;
  const syncNow = (): Promise<SyncState> => {
    // One tab delivers at a time, so an old edit can never land after a newer one.
    inFlight ??= (navigator.locks
      ? navigator.locks.request(`docket:${userId}`, deliver)
      : deliver()
    ).then((result) => {
      inFlight = null;
      sync = result;
      publish();
      return result === 'synced' && queue.length > 0 ? syncNow() : result;
    });
    return inFlight;
  };

  return {
    getView: () => view,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send: (...changes) => {
      let entries = expected();
      const added = changes.map((change) => {
        // The server's clock is only known to within a reply's delay. Never step behind what is already recorded.
        const op = stamp(entries, change, Math.max(now(), latest(entries) + 1));
        entries = optimistic(entries, [op]);
        return { key: crypto.randomUUID(), op };
      });
      const started = changes.findLast((change) => change.type === 'start' || change.type === 'resume');
      if (started) {
        lastStarted = started.intervalId;
        try {
          storage.setItem(startedKey, JSON.stringify(lastStarted));
        } catch {
          // Only the other pages on this device miss it.
        }
      }
      saveQueue((queued) => [...queued, ...added]);
      sync = 'saving';
      publish();
      void syncNow();
    },
    dismissRefusal: () => {
      refusal = null;
      publish();
    },
    startedHere: (intervalId) => {
      const kept = read<string | null>(startedKey, null) ?? lastStarted;
      return kept === null ? undefined : intervalId === kept || intervalId === lastStarted;
    },
    now,
    sync: syncNow,
    connect: () => {
      const refresh = (): void => {
        // A hidden window has nothing to show, but may still have something to send.
        if (inView() || queue.length > 0) void syncNow();
      };
      const onStorage = (event: StorageEvent): void => {
        if (event.key !== queueKey && event.key !== docketKey) return;
        const shared = readDocket();
        if (shared && shared.version >= (docket?.version ?? 0)) docket = shared;
        if (stored) queue = read<QueuedOp[]>(queueKey, []);
        publish();
      };
      const timer = window.setInterval(refresh, POLL_MS);
      window.addEventListener('online', refresh);
      window.addEventListener('storage', onStorage);
      document.addEventListener('visibilitychange', refresh);
      void syncNow();
      return () => {
        window.clearInterval(timer);
        window.removeEventListener('online', refresh);
        window.removeEventListener('storage', onStorage);
        document.removeEventListener('visibilitychange', refresh);
      };
    },
  };
};
