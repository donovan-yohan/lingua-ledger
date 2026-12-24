import { useCallback, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { outOfSight } from './sight';

/** Changes waiting for the browser to remember how the page looks now. */
let waiting: (() => void)[] | null = null;
/** The page has changed and the browser is about to look at it again. */
let settling = false;

/** The move on screen now. */
let moving: ViewTransition | null = null;
let missed = false;

// Browsers ignore presses on anything that is part of a move, and hand them to
// the root element. So a press ends the move, then goes to what is really there.
document.addEventListener('pointerdown', ({ target }) => {
  missed = moving !== null && target === document.documentElement;
  if (missed) moving?.skipTransition();
}, true);
document.addEventListener('click', ({ target, clientX, clientY }) => {
  if (!missed || target !== document.documentElement) return;
  missed = false;
  const pressed = document.elementFromPoint(clientX, clientY);
  pressed?.closest<HTMLElement>('a, button, input, select, textarea')?.focus();
  pressed?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX, clientY }));
}, true);

const still = (): boolean =>
  // Out of sight, a move would wait for ever to be drawn.
  typeof document.startViewTransition !== 'function' || document.hidden || outOfSight || matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Make a change that moves things, and let the browser carry them from where
 * they were. Changes made together move together. Where motion is unsupported or
 * unwanted the change simply happens. Not for text fields, which must answer at once.
 */
export const smoothly = (change: () => void): void => {
  if (waiting) {
    waiting.push(change);
    return;
  }
  if (settling || still()) {
    change();
    return;
  }
  waiting = [change];
  const transition = document.startViewTransition(async () => {
    const changes = waiting ?? [];
    waiting = null;
    settling = true;
    flushSync(() => changes.forEach((run) => run()));
    // A redirect lands just after the page that asked for it. Let it, so both count as one move.
    await new Promise((done) => setTimeout(done));
  });
  moving = transition;
  const settled = (): void => { settling = false; };
  const ended = (): void => { if (moving === transition) moving = null; };
  transition.finished.then(ended, ended);
  transition.updateCallbackDone.then(settled, settled);
  // A newer change cuts this one short. The page is already right, so there is nothing to do.
  transition.ready.catch(() => undefined);
};

/** State for something that comes and goes, like a dialog or a list. */
export const useSmoothState = <Value>(initial: Value | (() => Value)): [Value, (next: Value) => void] => {
  const [value, setValue] = useState(initial);
  const change = useCallback((next: Value) => smoothly(() => setValue(() => next)), []);
  return [value, change];
};

/** The same name before and after makes one thing travel. A kind lets the styles treat several alike. */
export const travels = (name: string, kind?: 'notice'): CSSProperties => ({ viewTransitionName: name, viewTransitionClass: kind });
/** A task keeps one identity as a row on Today, in focus and as the docked timer. The current one passes in front. */
export const entryTravels = (entry: { id: string }, current = true): CSSProperties =>
  ({ viewTransitionName: `entry-${entry.id}`, viewTransitionClass: current ? 'entry current' : 'entry' });
