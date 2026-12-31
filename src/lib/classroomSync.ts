import { createStore, get, promisifyRequest } from 'idb-keyval';
import { api, ApiError, learnerHeader } from './api';
import type { Page } from './classroom';

export const classroomStore = createStore('ledger-classroom', 'books');

let notify: ((key: string) => void) | undefined;
export const pageSaved = (key: string) => notify?.(key);

/** The saved pages are the outbox. Only hold keys and acknowledged revisions in memory. */
export const startClassroomSync = (owner: string) => {
  const prefix = `${owner}:progress:assigned:`;
  const scan = Symbol('assigned pages');
  type Job = string | typeof scan;
  const pending = new Set<Job>();
  const failed = new Set<Job>();
  const sent = new Map<string, number>();
  let running = false;
  let retry: number | undefined;
  let delay = 5000;
  const active = () => notify === enqueue && navigator.onLine && owner !== 'guest' && learnerHeader()['X-Ledger-User'] === owner;

  const discover = async () => {
    const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
    const keys = await classroomStore('readonly', (books) => promisifyRequest(books.getAllKeys(range)));
    for (const key of keys) if (typeof key === 'string') pending.add(key);
  };
  const send = async (key: string) => {
    const page = await get<Page>(key, classroomStore);
    if (!active() || !page?.progress.events.length || sent.get(key) === page.revision) return;
    await api('/api/classroom/progress', 'POST', { progress: page.progress, pageRevision: page.revision }, 30_000, owner);
    sent.set(key, page.revision);
  };
  const drain = async () => {
    if (running) return;
    running = true;
    for (const job of pending) {
      if (!active()) break;
      // A save during either await can put this key back at the end of the queue.
      pending.delete(job);
      try {
        if (job === scan) await discover();
        else await send(job);
        failed.delete(job);
      } catch (error) {
        failed.add(job);
        if (error instanceof ApiError && [0, 401, 403, 429].includes(error.status)) break;
      }
    }
    running = false;
    if (!active()) return;
    if (!failed.size) delay = 5000;
    else if (retry === undefined) {
      retry = window.setTimeout(() => {
        retry = undefined;
        for (const job of failed) pending.add(job);
        void drain();
      }, delay);
      delay = Math.min(delay * 2, 300_000);
    }
  };
  const enqueue = (job: Job) => {
    if (!active() || (job !== scan && !job.startsWith(prefix))) return;
    pending.add(job);
    void drain();
  };
  const backfill = () => enqueue(scan);
  notify = enqueue;
  backfill();
  window.addEventListener('online', backfill);
  return () => {
    window.clearTimeout(retry);
    window.removeEventListener('online', backfill);
    if (notify === enqueue) notify = undefined;
  };
};
