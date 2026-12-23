import { DAY_STARTS_AT_HOUR, entrySeconds, studyDay, type Entry } from '../../shared/docket.ts';

/** Nothing is drawn shorter than half an hour, so a five-minute stretch can still be read and pressed. */
export const SHORTEST = 0.5;
const MINUTE = 60_000;

/** Practice on the calendar. Top and bottom are clock hours, so 25 is 1 am at the end of the day. */
export interface Block {
  entry: Entry;
  startedAt: number;
  endedAt: number;
  running: boolean;
  top: number;
  bottom: number;
}

export interface DayPlan {
  blocks: Block[];
  /** Added by hand or moved from another date, so there is no time of day to show. */
  untimed: Entry[];
}

/** Clock hours since midnight. The small hours count on from the evening before, like the study day. */
export const hourOf = (at: number): number => {
  const date = new Date(at);
  const hour = date.getHours() + date.getMinutes() / 60;
  return hour < DAY_STARTS_AT_HOUR ? hour + 24 : hour;
};

/**
 * Place one day's practice. Stretches never truly overlap, but drawn at a
 * readable size they can. A short break inside one task closes up, and a
 * different task moves down to just below the one before.
 */
export const planDay = (entries: readonly Entry[], day: string, now: number): DayPlan => {
  const own = entries.filter((entry) => entry.day === day && entrySeconds(entry, now) > 0);
  const stretches = own
    .flatMap((entry) => {
      const all = entry.intervals
        .filter(({ startedAt }) => studyDay(startedAt) === day)
        .map(({ startedAt, endedAt }) => ({ entry, startedAt, endedAt: endedAt ?? now, running: endedAt === null }));
      const long = all.filter((stretch) => stretch.running || stretch.endedAt - stretch.startedAt >= MINUTE);
      return long.length > 0 ? long : all.slice(0, 1);
    })
    .sort((a, b) => a.startedAt - b.startedAt);

  const blocks: Block[] = [];
  for (const stretch of stretches) {
    const last = blocks.at(-1);
    const start = hourOf(stretch.startedAt);
    const end = Math.min(24 + DAY_STARTS_AT_HOUR, start + (stretch.endedAt - stretch.startedAt) / (60 * MINUTE));
    if (last && last.entry === stretch.entry && start < last.bottom) {
      Object.assign(last, { endedAt: stretch.endedAt, running: stretch.running, bottom: Math.max(last.bottom, end) });
    } else {
      const top = Math.max(start, last?.bottom ?? 0);
      blocks.push({ ...stretch, top, bottom: Math.max(top + SHORTEST, end) });
    }
  }
  return { blocks, untimed: own.filter((entry) => !blocks.some((block) => block.entry === entry)) };
};

/** The hours worth showing: 8 am to 10 pm, and further when there is something further out. */
export const hoursFor = (plans: readonly DayPlan[], nowHour?: number): { from: number; to: number } => {
  const blocks = plans.flatMap((plan) => plan.blocks);
  const also = nowHour === undefined ? [] : [nowHour];
  return {
    from: Math.floor(Math.min(8, ...also, ...blocks.map(({ top }) => top))),
    to: Math.ceil(Math.max(22, ...also, ...blocks.map(({ bottom }) => bottom))),
  };
};
