/**
 * One learner's whole day in a real browser, driven by the Ardia command line.
 *
 * The app runs here with a throwaway database and a clock this file can move, so
 * "three hours later" takes no time. It has its own hostname, which keeps its
 * cookies and storage apart from anything else open in Ardia.
 */
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { immersionExample } from '../../examples/immersion.ts';
import { lessonSchema } from '../../shared/lesson.ts';
import { entrySeconds, type Activity, type Docket, type Entry } from '../../shared/docket.ts';

const port = process.env.PRACTICE_DAY_PORT ?? '4176';
const origin = `http://practice-day.localhost:${port}`;
const work = mkdtempSync(join(tmpdir(), 'lingua-ledger-day.'));
const evidence = '.evidence/practice-day';
rmSync(evidence, { recursive: true, force: true });
mkdirSync(evidence, { recursive: true });
mkdirSync(join(work, 'downloads'));

// The app takes its time from the server. Begin two days ago at 9 am so the day never runs into the real present.
const realNow = Date.now;
const morning = new Date(realNow() - 2 * 86_400_000).setHours(9, 0, 0, 0);
let shift = morning - realNow();
Date.now = () => realNow() + shift;

for (const name of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) delete process.env[name];
Object.assign(process.env, {
  PORT: port, HOST: '127.0.0.1', PUBLIC_URL: origin, DATABASE_PATH: join(work, 'ledger.db'),
  DEV_LOGIN: '1', DEV_LOGIN_HOST: new URL(origin).hostname,
});
// Titles come from other services. Answer for them, so the day needs no internet and never changes.
globalThis.fetch = async (input) => Response.json(
  String(input).includes('oembed') ? { title: '日本語の会話 Ep.12' } : { data: { Page: { media: [] } } },
);
await import('../../server/main.ts');

// ---- Driving Ardia ----

const run = promisify(execFile);
const session = `lingua-ledger-day-${process.pid}`;
const output = join(work, 'returned.json');
const browser = async <Value = void>(code: string, tries = 0): Promise<Value> => {
  rmSync(output, { force: true });
  try {
    await run('ardia', ['repl', '--session', session, '--out', output, '-e', code], { maxBuffer: 1e8, timeout: 120_000 });
  } catch (error) {
    const { stdout = '', stderr = '', message } = error as Error & { stdout?: string; stderr?: string };
    // Ardia will not press something that is still moving. Nothing was pressed, so try again once it lands.
    if (tries < 10 && /covered by <html>/.test(stderr + stdout)) {
      await new Promise((done) => setTimeout(done, 150));
      return browser(code, tries + 1);
    }
    throw new Error(`${code.trim().slice(0, 200)}\n${stderr || stdout || message}`, { cause: error });
  }
  try {
    return JSON.parse(readFileSync(output, 'utf8')) as Value;
  } catch {
    return undefined as Value;
  }
};
/** Ardia shortens long values and unpacks strings that look like JSON, so replies come back in marked pieces. */
const download = async (url: string): Promise<string> => {
  const length = await browser<number>(`return await p.evaluate(async (url) => { window.reply = await (await fetch(url)).text(); return window.reply.length; }, ${JSON.stringify(url)});`);
  let whole = '';
  while (whole.length < length) whole += (await browser<string>(`return await p.evaluate((from) => '|' + window.reply.slice(from, from + 3000), ${whole.length});`)).slice(1);
  return whole;
};
const quoted = (value: unknown): string => JSON.stringify(value);
const landed = `await p.waitForFunction(() => !document.activeViewTransition && !document.getAnimations().some(({ effect }) => effect.pseudoElement?.startsWith('::view-transition')));`;
// A click can return before the browser has even run the view transition's update.
const act = (code: string) => browser(`${code} ${landed}`);
const click = (name: string, role = 'button') => act(`await p.getByRole(${quoted(role)}, { name: ${quoted(name)}, exact: true }).first().click();`);
const fill = (label: string, value: string) => act(`await p.getByLabel(${quoted(label)}, { exact: true }).first().fill(${quoted(value)});`);
// Ardia counts a wrapped select's options as part of its label, so match on how the label begins.
const pick = (label: string, value: string) => act(`await p.locator(${quoted(`xpath=//select[@aria-label="${label}" or ancestor::label[starts-with(normalize-space(.), "${label}")]]`)}).first().selectOption(${quoted(value)});`);
/** A block on the calendar says its times after its name. */
const clickBlock = (name: string) => act(`await p.locator(${quoted(`button[aria-label^="Edit ${name}, "]`)}).first().click();`);
const press = (key: string) => act(`await p.press(${quoted(key)});`);
const text = () => browser<string>(`${landed} return await p.evaluate(() => document.body.innerText);`);
/** Measure the new layout as soon as it exists, without waiting for the move to finish. */
const hurry = (names: string[]) => browser(`for (const name of ${quoted(names)}) {
  const [x, y] = await p.evaluate(async (name) => {
    await document.activeViewTransition?.ready;
    const box = [...document.querySelectorAll('button, a')].find((element) => (element.getAttribute('aria-label') || element.textContent.trim()) === name).getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  }, name);
  await p.mouse.click(x, y);
  await new Promise((done) => setTimeout(done, 60));
}`);
const path = () => browser<string>('return await p.evaluate(() => location.pathname);');
const go = (to: string) => browser(`await p.goto(${quoted(origin + to)});`);
const size = (width: number, height: number) => browser(`await browse('set', 'viewport', '${width}', '${height}');`);
const shot = async (name: string): Promise<void> => {
  const { path: file } = await browser<{ path: string }>(`${landed} return await p.screenshot({ format: 'png' });`);
  cpSync(file, join(evidence, `${name}.png`));
};
/** Time passes, then the learner comes back to a running or paused task. */
const later = async (minutes: number): Promise<void> => {
  shift += minutes * 60_000;
  await browser(`await p.reload(); await p.locator('.transport').first().waitFor(); ${landed}`);
};

// ---- Checking ----

let checks = 0;
const problems: string[] = [];
const check = (what: string, passed: boolean, seen?: unknown): void => {
  checks += 1;
  if (!passed) problems.push(what);
  console.log(`${passed ? '  ok  ' : ' FAIL '} ${what}${passed || seen === undefined ? '' : `\n        saw: ${typeof seen === 'string' ? seen.replace(/\s+/g, ' ').slice(0, 400) : quoted(seen)}`}`);
};
/** Wait for the page to say something, so a check never races a save. */
const says = async (what: string, wanted: string): Promise<void> => {
  let seen = '';
  for (let tries = 0; tries < 20; tries += 1) {
    seen = await text();
    if (seen.includes(wanted)) break;
    await new Promise((done) => setTimeout(done, 150));
  }
  check(what, seen.includes(wanted), seen);
};
const entries = async (): Promise<Entry[]> => {
  const docket = JSON.parse(await download('/api/docket')) as Docket;
  return docket.entries.filter((entry) => entry.status !== 'removed');
};
/** What the server has stored, once this browser has nothing left to send. */
const stored = async (): Promise<Entry[]> => {
  await browser(`await p.waitForFunction(() => Object.keys(localStorage).filter((key) => key.endsWith(':queue')).every((key) => localStorage.getItem(key) === '[]'));`);
  return entries();
};
const minutes = async (activity: Activity): Promise<number> =>
  (await stored()).filter((entry) => entry.activity === activity).reduce((sum, entry) => sum + entrySeconds(entry, Date.now()), 0) / 60;
/** The day itself takes a little real time, so allow the clock under a minute of it. */
const near = async (what: string, activity: Activity, wanted: number): Promise<void> => {
  const seen = await minutes(activity);
  check(`${what}: ${wanted} min`, Math.abs(seen - wanted) < 0.9, seen);
};
const fits = async (what: string): Promise<void> => {
  const spill = await browser<string[]>(`return await p.evaluate(() => {
    const wide = document.documentElement.clientWidth;
    const named = (element) => (element.getAttribute('aria-label') || element.textContent || element.tagName).trim().slice(0, 40);
    // The radio group mirrors each choice in a hidden form input. Measure the actual button.
    const mirror = (e) => e.matches('input[data-slot=radio-input][aria-hidden=true][tabindex="-1"]') &&
      getComputedStyle(e).pointerEvents === 'none' && getComputedStyle(e).opacity === '0' && e.previousElementSibling?.matches('button[role=radio]');
    const controls = [...document.querySelectorAll('button, a, input, select, textarea')].filter((element) =>
      !mirror(element) && element.getClientRects().length > 0 && element.checkVisibility({ visibilityProperty: true }));
    return [
      ...(document.documentElement.scrollWidth > wide ? ['page scrolls sideways'] : []),
      ...controls.filter((element) => !element.closest('.filters')).filter((element) => { const box = element.getBoundingClientRect(); return box.right > wide + 1 || box.left < -1; }).map((element) => 'off screen: ' + named(element)),
      ...controls.filter((element) => element.tagName === 'SELECT' && getComputedStyle(element).textOverflow !== 'ellipsis').filter((element) => {
        const style = getComputedStyle(element);
        const pen = document.createElement('canvas').getContext('2d');
        pen.font = style.font;
        return pen.measureText(element.selectedOptions[0]?.text ?? '').width > element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + 1;
      }).map((element) => 'cut off: ' + element.selectedOptions[0].text),
      ...controls.filter((element) => !element.matches('[type=checkbox], p a') &&
        Math.min(element.offsetWidth, element.offsetHeight) < (element.closest('.question') ? 44 : 24)).map((element) => 'too small: ' + named(element)),
      ...controls.filter((element) => element.matches('.choice')).filter((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return !element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }).map((element) => 'covered: ' + named(element)),
    ];
  });`);
  check(`${what} fits`, spill.length === 0, spill);
};
const part = (name: string): void => console.log(`\n${name}`);
const signIn = async (name: string): Promise<void> => {
  await fill('Test sign-in', name);
  await click('Come in');
};

// ---- The day ----

const LONG = '通勤中に聞いた日本語のポッドキャスト：北海道の小さな町で暮らす人たちの冬の過ごし方について（第百二十八回・前編）';

const day = async (): Promise<void> => {
  part('Arriving');
  await browser(`let p = await openTab(${quoted(origin)});`);
  await size(1280, 800);
  // Ardia only keeps errors from the first time it is asked.
  await browser(`await browse('errors', '--uncaught');`);
  await go('/classroom/immersion');
  await says('old sample links lead to setup', 'Connect an agent');
  check('guests get no default lesson', (await path()) === '/classroom' &&
    await browser<number>(`return await p.locator('.book, .question').count();`) === 0);
  await shot('00-guest-classroom');
  await browser(`await p.setInputFiles('input[aria-label="Lesson or backup"]', [${quoted(join(process.cwd(), 'examples/parts.json'))}]);`);
  await click('Preview');
  await size(390, 844);
  const picturesReady = `await p.waitForFunction(() => document.querySelectorAll('.composition img').length === 3 &&
    [...document.querySelectorAll('.composition img')].every(image => image.naturalWidth > 0));`;
  await browser(picturesReady);
  await browser(`await p.locator('.piece').nth(0).click();`);
  await press('Tab');
  await press('Space');
  check('the keyboard links the second picture to its spelling and sound', await browser<boolean>(`return await p.evaluate(() =>
    document.activeElement.matches('.piece[aria-pressed=true]') && document.querySelector('.joined [data-active]')?.textContent === '山' &&
    document.querySelector('.whole .phonetic [data-active]')?.textContent === 'shān');`));
  await fits('An illustrated word on a phone');
  await shot('00-word-parts');
  await click('Next');
  await browser(picturesReady);
  await browser(`await p.locator('.piece').nth(1).click();`);
  check('two identical trees can highlight different strokes', await browser<boolean>(`return await p.evaluate(() => {
    const strokes = document.querySelectorAll('.whole [data-active] polyline');
    return strokes.length === 4 && strokes[0].getAttribute('points') === '48,31 92,31';
  });`));
  await fits('A character on a phone');
  await shot('00-character-parts');
  await pick('Preview step', 'find-volcano');
  await click('山林', 'radio');
  await click('Check');
  await says('a mistake offers another try', '再试试');
  check('a mistake does not give away the parts', await browser<number>(`return await p.locator('.composition').count();`) === 0);
  await click('火山', 'radio');
  await click('Check');
  await browser(picturesReady);
  await says('success brings the illustrated word back', 'huǒshān');
  check('the parts replace the choices and leave Next in reach', await browser<boolean>(`return await p.evaluate(() =>
    !document.querySelector('.choice') && document.querySelector('.question footer .primary').getBoundingClientRect().bottom <= innerHeight);`));
  await click('Close preview');
  await size(1280, 800);
  await says('closing the example leaves the classroom empty', 'Your lessons go here');
  await click('Connect an agent', 'link');
  await says('connecting as a guest first asks for sign-in', 'Test sign-in');
  await go('/');
  await signIn('Mio');
  await says('greets the learner by name', 'Hi, Mio');
  await hurry(['Japanese', 'Mandarin']);
  const chosen = await browser<number>(`${landed} return await p.evaluate(() => document.querySelectorAll('button[aria-label^="Remove "]').length);`);
  check('two quick presses both count', chosen === 2, chosen);
  await fits('Choosing languages');
  await click('Start');
  await says('sign-in returns to teaching access', 'Create 90-day key');
  await click('Close');
  await click('Practice', 'link');
  await says('an empty day offers something to start', 'Listen');
  check('an empty day does not offer a review', !(await text()).includes('Review day'));
  await shot('01-empty-day');

  part('Writing in practice from before breakfast');
  await click('Add time');
  await fill('What was it?', '朝の読書');
  await pick('Activity', 'reading');
  await fill('Minutes', '15');
  await click('Done');
  await says('it shows on today', '15 min today');
  await near('reading by hand', 'reading', 15);

  part('Switching tasks');
  await click('Listen, Japanese');
  await later(20);
  await click('Mandarin');
  await click('Speak, Mandarin');
  await later(10);
  await click('Resume Listening');
  await later(5);
  await click('Pause Listening');
  await later(30);
  await near('listening, in two sittings', 'listening', 25);
  await near('speaking, stopped by the switch', 'speaking', 10);
  await shot('02-after-switching');

  part('Giving it a very long name');
  await click('Edit Listening');
  await fill('What was it?', LONG);
  for (const tag of ['Kanji', 'Pitch accent', 'Conjugations']) await click(tag);
  await click('New tag');
  await browser(`await p.locator('.new-tag input').fill('教科書');`);
  await click('Add');
  await browser(`await p.getByRole('button', { name: '教科書', exact: true }).waitFor();`);
  await shot('03-edit');
  await click('Done');
  await says('the name shows', LONG);
  await says('and what it was for', 'Kanji, Pitch accent, Conjugations, 教科書');
  await near('renaming leaves the time alone', 'listening', 25);
  await fits('Today with a long name');

  part('Focus');
  await click(`Resume ${LONG}`);
  await click('Focus');
  const focused = await text();
  check('focus hides everything else', !focused.includes('Look back') && !focused.includes('Speaking') && !focused.includes('Add time'), focused);
  await fits('Focus');
  await shot('04-focus');
  await later(10);
  await browser(`await p.getByRole('button', { name: 'Exit focus', exact: true }).waitFor();`);
  check('focus survives a reload', (await path()) === '/focus', await path());
  await press('Escape');
  check('Escape leaves focus', (await path()) === '/', await path());
  await click('Focus');
  await hurry(['Exit focus', 'Focus', 'Exit focus']);
  check('so does the button, even in a hurry', (await path()) === '/', await path());
  await near('the clock ran through all of it', 'listening', 35);

  part('Mini timer');
  await browser(`const mini = await openTab(${quoted(`${origin}/mini`)});`);
  await browser(`await mini.getByRole('button', { name: ${quoted(`Pause ${LONG}`)}, exact: true }).click();`);
  await browser(`await p.getByRole('button', { name: ${quoted(`Resume ${LONG}`)}, exact: true }).first().waitFor();`);
  check('pausing there pauses here', !(await stored()).some((entry) => entry.taps.some((tap) => tap.stoppedAt === null)));
  const speaking = (await entries()).find((entry) => entry.activity === 'speaking');
  await browser(`await mini.getByLabel('Switch to').selectOption(${quoted(speaking?.id)});`);
  await browser(`await p.getByRole('button', { name: 'Pause Speaking', exact: true }).first().waitFor();`);
  check('switching there switches here', true);
  await browser(`await closeTab(mini);`);
  await later(5);
  await click('Pause Speaking');
  await near('closing the mini timer left the clock running', 'speaking', 15);

  part('Removing something by mistake');
  await click('Edit 朝の読書');
  await click('Remove');
  await says('it says what was removed', 'Removed 朝の読書');
  await near('it is gone', 'reading', 0);
  await click('Undo');
  await browser(`await p.getByRole('button', { name: 'Edit 朝の読書', exact: true }).waitFor();`);
  await near('undo brings it all back', 'reading', 15);

  part('Forgetting to stop');
  // The answer is given in whole minutes, so begin on one. Otherwise a slow run rounds the half hour down.
  await later((60_000 - (Date.now() % 60_000)) / 60_000);
  await click('Japanese');
  await click('Write, Japanese');
  const began = new Date(Date.now() + 30 * 60_000);
  await later(200);
  await says('it asks, and says how long it has been', 'running for 3 h 20 min');
  await shot('05-still-going');
  await fits('Still going?');
  await fill('Stopped at', `${String(began.getHours()).padStart(2, '0')}:${String(began.getMinutes()).padStart(2, '0')}`);
  await click('Fix it');
  await browser(`await p.getByRole('button', { name: 'Resume Writing', exact: true }).first().waitFor();`);
  const writing = await minutes('writing');
  check('only the real half hour counts', writing > 28.5 && writing < 31, writing);

  part('Losing the connection');
  await browser(`await browse('set', 'offline', 'on');`);
  await click('Watch, Japanese');
  await says('it says the time is safe', 'Your time is kept on this device');
  await click('Pause Watching');
  await click('Resume Watching');
  await shot('06-offline');
  // The tab closes before the connection returns, so only what was kept on this device can come back.
  await browser(`await closeTab(p);`);
  shift += 45 * 60_000;
  await browser(`p = await openTab('about:blank');`);
  await browser(`await browse('set', 'offline', 'on');`);
  await browser(`await p.goto(${quoted(origin)});`);
  await size(1280, 800);
  await says('it opens with no connection at all', 'Your time is kept on this device');
  await shot('06-opened-offline');
  await browser(`await browse('set', 'offline', 'off');`);
  await browser(`await browse('errors', '--uncaught');`);
  await click('Pause Watching');
  await near('practice begun offline reached the server', 'watching', 45);
  check('the offline notice goes away', !(await text()).includes('Offline'));

  part('One task, two languages');
  await click('Edit Watching');
  await click('Mandarin', 'checkbox');
  check('Mandarin is selected', await browser<boolean>(`return await p.evaluate(() =>
    [...document.querySelectorAll('dialog label.check')].some(label => label.textContent.trim() === 'Mandarin' && label.querySelector('input').checked));`));
  await fill('Minutes in Japanese', '30');
  await fill('Minutes in Mandarin', '15');
  await shot('07-two-languages');
  await click('Done');
  await says('both show', 'Japanese + Mandarin');
  await near('splitting leaves the total alone', 'watching', 45);

  part('Using only the keyboard');
  const reached = await browser<boolean>(`
    await p.evaluate(() => document.activeElement?.blur());
    for (let tries = 0; tries < 40; tries += 1) {
      await p.press('Tab');
      if (await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Read, Japanese')) return true;
    }
    return false;`);
  check('Tab reaches every activity', reached);
  const ring = await browser<string>(`return await p.evaluate(() => { const style = getComputedStyle(document.activeElement); return style.outlineStyle + ' ' + style.outlineWidth + ' ' + style.boxShadow; });`);
  check('the focused control is marked', !/^none .* none$|^\S+ 0px none$/.test(ring), ring);
  await press('Enter');
  await browser(`await p.getByRole('button', { name: 'Pause Reading', exact: true }).first().waitFor();`);
  await later(12);
  await click('Pause Reading');
  await click('Add time');
  await press('Escape');
  check('Escape closes a dialog', (await browser<number>(`return await p.locator('dialog').count();`)) === 0);

  part('Reviewing the day');
  await click('Review day');
  await shot('08-review');
  await fits('Review');
  await browser(`await p.getByLabel('Minutes for Speaking').fill('20'); await p.press('Enter');`);
  await near('a corrected number sticks', 'speaking', 20);
  // Input is 35 listening, 45 watching, 15 and 12 reading. Output is 30 writing and 20 speaking.
  await says('input adds up', '1 h 47 min in');
  await says('output adds up', '50 min out');
  await click('Save day');
  await says('one press saves everything and shows it', 'Input 1 h 47 min');
  await says('with the output beside it', 'Output 50 min');
  const filed = await stored();
  check('nothing is left waiting', filed.every((entry) => entry.status === 'filed'));
  const tagged = filed.find((entry) => entry.title === LONG);
  if (!tagged) throw new Error('Missing tagged listening entry.');
  await shot('09-look-back');
  await fits('Look back');
  for (const view of ['Week', 'Month']) {
    await click(view);
    await says(`the ${view.toLowerCase()} has the same input`, 'Input 1 h 47 min');
    await says('and the same output', 'Output 50 min');
    await shot(`09-look-back-${view.toLowerCase()}`);
    await fits(`Look back by ${view.toLowerCase()}`);
  }
  await click('Day');

  part('Second thoughts');
  await clickBlock('Speaking');
  await fill('Minutes', '25');
  await click('Done');
  await says('a saved entry can still change', 'Output 55 min');
  await pick('Language', 'cmn');
  await says('Mandarin alone: its input', 'Input 15 min');
  await says('Mandarin alone: its output', 'Output 25 min');
  await pick('Language', 'all');

  part('Looking at one kind of practice');
  const chip = (name: string) => browser(`await p.locator('.filters .chip').filter({ hasText: ${quoted(name)} }).first().click();`);
  /** Hold the fold halfway, where a jump or a leftover would show. */
  const midway = `await p.evaluate(async () => { await document.activeViewTransition?.ready; for (const move of document.getAnimations()) { move.pause(); move.currentTime = 110; } });`;
  const blocks = () => browser<string[]>(`${landed}
    await p.waitForFunction(() => !document.getAnimations().some(({ effect }) => effect.target?.matches('.untimed, .slip')));
    return await p.evaluate(() => [...document.querySelectorAll('.calendar .slip, .month .slip')]
      .filter((one) => one.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((one) => one.querySelector('.name').textContent));`);
  for (const view of ['Day', 'Week', 'Month']) {
    await click(view);
    const whole = await blocks();
    await browser(`${landed} await p.locator('.filters .chip').filter({ hasText: 'Kanji' }).first().click(); ${midway}`);
    const { path: held } = await browser<{ path: string }>(`return await p.screenshot({ format: 'png' });`);
    cpSync(held, join(evidence, `09-filter-${view.toLowerCase()}-midway.png`));
    await browser(`await p.evaluate(() => { for (const move of document.getAnimations()) move.play(); });`);
    const some = await blocks();
    check(`${view}: only what is tagged Kanji stays`, some.length > 0 && some.every((name) => name === LONG), some);
    await says('and the totals follow', 'Input 35 min');
    await shot(`09-filter-${view.toLowerCase()}`);
    await fits(`Filtered ${view.toLowerCase()}`);
    await chip('Speaking');
    const more = await blocks();
    check(`${view}: a second one unfolds beside it`, more.length > some.length && more.length < whole.length, more);
    await click('Show all');
    const again = await blocks();
    check(`${view}: everything comes back`, again.join() === whole.join(), [whole, again]);
  }
  await click('Day');

  part('The next morning, with something left from last night');
  await go('/');
  shift += 3 * 3_600_000;
  await browser('await p.reload();');
  await click('Listen, Japanese');
  await later(8);
  await click('Pause Listening');
  await later(14 * 60);
  await browser(`await p.getByRole('button', { name: 'Resume Listening', exact: true }).first().waitFor();`);
  check('last night is still there to review', (await browser<number>(`return await p.getByRole('button', { name: 'Review', exact: true }).count();`)) === 1);
  const morningText = await text();
  check('today starts empty', !/\d min today/.test(morningText), morningText);
  await click('Resume Listening');
  await later(6);
  await says('picking it up again counts for today', '6 min today');
  const listening = (await stored()).filter((entry) => entry.activity === 'listening' && entry.status === 'open');
  check('and yesterday keeps its own', listening.length === 2 && new Set(listening.map((entry) => entry.day)).size === 2, listening.map((entry) => entry.day));
  await click('Pause Listening');
  await shot('10-next-morning');

  part('A goal');
  await click('Set a goal', 'link');
  await shot('10-no-goals');
  await click('New goal');
  await fill('Hours', '1');
  await pick('Language', 'ja');
  await pick('What counts', 'listening');
  await shot('10-new-goal');
  await fits('New goal');
  await click('Done');
  await says('it names itself', 'Japanese · Listening');
  await click('New goal');
  await click('Dates');
  await fill('Hours', '100');
  await click('Done');
  await says('one with an end says the pace', 'a day to get there');
  await shot('10-goals');
  await fits('Goals');
  await click('Practice', 'link');
  await shot('10-pinned');
  await click('Resume Listening');
  await later(18);
  await browser(`await p.getByRole('button', { name: 'Pause Listening', exact: true }).first().click();`);
  await says('pausing shows what it added', '+18 min');
  await shot('10-toast');
  await browser(`await p.getByText('+18 min').waitFor({ state: 'detached', timeout: 15000 });`);
  check('and it leaves by itself', !(await text()).includes('+18 min'));

  part('Pasting a link');
  await click('Add time');
  await fill('What was it?', '');
  await browser(`await p.evaluate(() => {
    const field = [...document.querySelectorAll('dialog input')][0];
    const clipboardData = new DataTransfer();
    clipboardData.setData('text', 'https://youtu.be/abc-DEF_123');
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });`);
  await browser(`await p.waitForFunction(() => document.querySelector('dialog input').value.includes('日本語の会話'));`);
  check('the title fills itself in', true);
  await shot('10-link');
  await fits('Pasting a link');
  await click('Close');

  part('On a phone, at night');
  await size(390, 844);
  await go('/settings');
  await click('Night');
  await browser(`await p.waitForFunction(() => document.documentElement.dataset.theme === 'night');`);
  await click('Edit tag 教科書');
  await fill('Name', 'Genki');
  await fits('Edit tag on a phone');
  await shot('11-phone-edit-tag');
  await click('Done');
  await browser(`await p.getByRole('button', { name: 'Edit tag Genki', exact: true }).waitFor();`);
  const mandarin = await browser<number>(`return await p.locator('[aria-label="Mandarin tags"] button[aria-label="Edit tag Genki"]').count();`);
  check('a tag belongs to one language', mandarin === 0, mandarin);
  for (const [name, to] of [['Settings', '/settings'], ['Today', '/'], ['Look back', '/look-back'], ['Look back day', '/look-back?view=day'], ['Look back month', '/look-back?view=month'], ['Goals', '/goals'], ['Focus', '/focus'], ['Mini timer', '/mini']]) {
    await go(to);
    await browser(`await p.waitForFunction(() => document.body.innerText.length > 20);`);
    await fits(`${name} on a phone`);
    await shot(`11-phone-${name.toLowerCase().replaceAll(' ', '-')}`);
  }
  // The next morning can be in a different week. Open the week with the renamed tag.
  await go(`/look-back/${tagged.day}?view=week`);
  await chip('Genki');
  await browser(`await p.getByRole('button', { name: 'Show all', exact: true }).waitFor();`);
  await says('the renamed tag finds the saved entry', 'Input 35 min');
  const filtered = await blocks();
  check('only the entry tagged Genki stays on the phone', filtered.length > 0 && filtered.every((name) => name === LONG), filtered);
  await shot('11-phone-filtered');
  await fits('Filtered on a phone');
  await go('/look-back?view=day');
  await click('Add time');
  await fill('Minutes', '176');
  await click('Done');
  await says('a full day waits to be reviewed', 'Review 3 h 20 min unsaved');
  await fits('A full day on a phone');
  await go('/');
  await click('Add time');
  await fits('Add time on a phone');
  await shot('11-phone-add-time');
  await click('Close');

  part('Practice and preview in Classroom');
  const ledger = await stored();
  await click('Classroom', 'link');
  await says('the empty classroom offers teacher setup', 'Connect an agent');
  check('only the learner’s lessons belong on the shelf', !/小学堂|一 二 三|Drafts to review|Try a picture lesson/.test(await text()));
  await fits('Classroom on a phone');
  await shot('11-classroom');
  await size(320, 660);
  await fits('Small classroom');
  await click('How to make a lesson');
  await says('the file guide explains how to preview', 'Open lesson file');
  await fits('Lesson help');
  await click('Close');
  await click('Connect an agent', 'link');
  await says('agent setup explains direct delivery', 'publish straight to your Classroom');
  await fits('Agent setup');
  await click('Close');
  await size(390, 844);
  const addOwnLesson = async () => {
    await browser(`await p.setInputFiles('input[aria-label="Lesson or backup"]', [${quoted(join(process.cwd(), 'examples/xiaoxuetang-day-1.json'))}]);`);
    await click('Add lesson');
  };
  await browser(`await p.setInputFiles('input[aria-label="Lesson or backup"]', [${quoted(join(process.cwd(), 'examples/verbi.json'))}]);`);
  await click('Preview');
  await pick('Preview step', 'from-memory');
  await fill('Answer', 'scrivere');
  await click('Check');
  await says('preview checks the typed answer', 'Esatto!');
  await click('Close preview');
  check('browsing and previewing leave the ledger alone', quoted(await stored()) === quoted(ledger));
  await addOwnLesson();
  await says('practice starts at the first question', '1 / 24');
  check('the character waits for the recording', await browser<boolean>(`return await p.evaluate(() =>
    document.querySelector('.lesson-blocks .word')?.textContent === '' && !!document.querySelector('.exercise footer .primary:disabled'));`));
  await click('Listen');
  await browser(`await p.waitForFunction(() => document.querySelector('.exercise footer .primary:enabled') !== null);`);
  check('the recording reveals the character', await browser<boolean>(`return await p.evaluate(() =>
    document.querySelector('.lesson-blocks .word b')?.innerText === '一');`));
  await click('Next');
  await says('the learner moves on', '2 / 24');
  await browser('await p.reload();');
  await click('Continue');
  await says('a reload keeps the question', '2 / 24');
  await fits('Listening on a phone');
  await shot('11-classroom-listening');
  await click('Skip');
  await says('skipping moves forward', '3 / 24');
  await click('Previous');
  await says('Previous reopens the skipped question', '2 / 24');
  await click('Listen');
  await browser(`await p.waitForFunction(() => document.querySelector('.exercise footer .primary:enabled') !== null);`);
  await click('Next');
  await says('the skipped question can be completed', '3 / 24');
  await click('Previous');
  await says('Previous returns to the completed question', '2 / 24');
  await click('Previous');
  await says('earlier answers stay available without a second attempt', '1 / 24');
  await click('Pause lesson');
  check('the preview left no lesson behind', !(await text()).includes('Leggere e scrivere'));
  const partial = await stored();
  const classroom = (rows: Entry[]) => rows.filter((row) => row.tags.includes('classroom'));
  const counted = (row: Entry) => row.taps.length > 0 && row.taps.every((tap) => tap.stoppedAt !== null && tap.stoppedAt > tap.startedAt);
  check('continuing after a reload combines both stretches in one entry', partial.length === ledger.length + 1 &&
    classroom(partial).length === 1 && classroom(partial)[0].taps.length >= 2 && counted(classroom(partial)[0]));

  part('From pictures to words');
  const orchard = join(work, 'orchard.json');
  const sample = lessonSchema.parse(JSON.parse(readFileSync('examples/xiaoxuetang-day-1.json', 'utf8')));
  writeFileSync(orchard, quoted(immersionExample(sample)));
  await browser(`await p.setInputFiles('input[aria-label="Lesson or backup"]', [${quoted(orchard)}]);`);
  await click('Preview');
  await browser(`await p.locator('.choice').first().waitFor();`);
  await click('跳过');
  await browser(`await p.locator('.waiting-choices').waitFor();`);
  await click('跳过');
  await click('跳过');
  await click('跳过');
  await fill('答案', '2');
  await press('Tab');
  await press('Tab');
  check('the keyboard reaches Check', await browser<boolean>(`return await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === '确认');`));
  await press('Enter');
  await browser(`await p.locator('.hint').waitFor();`);
  check('a typed miss returns to the empty field instead of Skip', await browser<boolean>(`return await p.evaluate(() =>
    document.activeElement?.matches('input.typed') && document.activeElement.value === '');`));
  await fill('答案', '二');
  await press('Enter');
  check('Enter checks a typed answer and focuses Next', await browser<boolean>(`return await p.evaluate(() =>
    document.activeElement?.getAttribute('aria-label') === '下一个' && !!document.querySelector('.right'));`));
  check('holding Enter cannot skip feedback', await browser<boolean>(`return await p.evaluate(() => {
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    return document.activeElement?.getAttribute('aria-label') === '下一个' && !document.activeElement.dispatchEvent(held);
  });`));
  await click('Close preview');
  await browser(`await p.locator('.book').first().waitFor();`);
  check('previewing a picture lesson leaves the shelf unchanged', await browser<number>(`return await p.locator('.book').count();`) === 1);
  check('the picture preview adds no time', quoted(await stored()) === quoted(partial));
  await browser(`await p.setInputFiles('input[aria-label="Lesson or backup"]', [${quoted(orchard)}]);`);
  await click('Add lesson');
  const question = () => browser<string>(`return await p.evaluate(() => document.querySelector('.question').textContent);`);
  const listen = async () => {
    await click('听');
    await browser(`await p.waitForFunction(() => !!document.querySelector('[role="radio"]:not([aria-disabled="true"])'));`);
  };
  await browser(`await p.locator('.choice[aria-disabled="true"]').first().waitFor();`);
  check('nothing is written before the recording', await question() === '');
  check('the main sound button stands out, not the back button', await browser<boolean>(`return await p.evaluate(() => {
    const size = (name) => document.querySelector('button[aria-label="' + name + '"]').getBoundingClientRect().width;
    return size('听') > size('上一个') && size('上一个') >= 44;
  });`));
  await listen();
  check('only the pictures are shown after listening', await question() === '' &&
    await browser<number>(`return await p.locator('.choice .flash-art').count();`) === 3);
  await fits('Picture choices');
  await shot('11-pictures');
  await click('一个苹果', 'radio');
  await click('确认');
  await browser(`await p.locator('.retry').waitFor();`);
  check('a miss does not give the word away', await question() === '');
  const choiceFocused = () => browser<boolean>(`return await p.evaluate(() => document.activeElement?.matches('.choice[role="radio"]'));`);
  check('a miss returns focus to a picture', await choiceFocused());
  await click('两个苹果', 'radio');
  await click('确认');
  await browser(`await p.locator('.reveal').waitFor();`);
  check('a correct answer reveals just the character', await question() === '二');
  await click('下一个');
  await browser(`await p.locator('.waiting-choices').waitFor();`);
  check('the second set of choices waits for the audio', await browser<number>(`return await p.locator('.choice').count();`) === 0);
  await listen();
  check('the labels appear without readings', await browser<boolean>(`return await p.evaluate(() =>
    [...document.querySelectorAll('.choice')].every((choice) => choice.querySelector('.flash-art') && /^[一二三]$/.test(choice.textContent)));`));
  await fits('Pictures with words');
  await shot('11-picture-words');
  await click('三个苹果 三', 'radio');
  await click('确认');
  await says('a correct answer can reveal pronunciation', 'sān');
  await click('下一个');
  await browser(`await p.locator('.choice').first().waitFor();`);
  check('word buttons replace the pictures', await browser<number>(`return await p.locator('.choice .flash-art').count();`) === 0);
  await fits('Word choices');
  await shot('11-words');
  await click('提示');
  await says('the learner can ask for a reading', 'yī');
  check('asking for a reading returns focus to a word', await choiceFocused());
  await click('暂停');
  const lessons = classroom(await stored());
  check('both lessons count once in Mandarin', lessons.length === 2 && lessons.every((row) =>
    row.activity === 'lesson' && row.languages[0].id === 'cmn' && counted(row)) &&
    lessons.some((row) => row.title === sample.title) && lessons.some((row) => row.title === '苹果'));
  await says('the missed question is due, not the unfinished one', 'Review due (1)');
  await fits('Review due on a phone');
  await shot('11-review-due');
  await click('Review due (1)');
  await listen();
  check('review repeats the original listening exercise without adding text', await question() === '' &&
    await browser<number>(`return await p.locator('.choice .flash-art').count();`) === 3);
  await click('两个苹果', 'radio');
  await click('确认');
  await browser(`await p.locator('.reveal').waitFor();`);
  await click('下一个');
  await says('the round ends after one independent answer', 'Review finished · 1 recalled without help');
  await browser(`await p.locator('.book').first().waitFor();`);
  check('the lesson stays in progress and no more review is due', !(await text()).includes('Review due') &&
    await browser<number>(`return await p.getByRole('button', { name: 'Continue', exact: true }).count();`) === 2);
  const reviews = classroom(await stored()).filter((row) => row.activity === 'vocabulary');
  check('one vocabulary review counts in Mandarin with the review and vocab tags', reviews.length === 1 &&
    reviews[0].languages[0].id === 'cmn' && reviews[0].tags.includes('review') && reviews[0].tags.includes('vocab') && counted(reviews[0]));
  await size(320, 640);
  await go('/');
  await says('Today shows the logged review', 'Vocabulary review');
  await fits('Today with Classroom entries on a small phone');
  check('the vocabulary label fits above its controls', await browser<boolean>(`return await p.evaluate(() => {
    const label = [...document.querySelectorAll('.practice .row .label')].find((el) => el.querySelector('.name')?.textContent === 'Vocabulary review');
    return !!label && label.getBoundingClientRect().bottom <= label.parentElement.querySelector('.transport').getBoundingClientRect().top;
  });`));
  await size(1280, 800);

  part("What's new");
  await go('/settings');
  await click('See what changed', 'link');
  await says('it says what changed', 'Review due');
  await fits("What's new");
  await shot('12-whats-new');
  await size(390, 844);
  await fits("What's new on a phone");
  await shot('12-phone-whats-new');

  part('Getting the app');
  writeFileSync(join(work, 'downloads', 'Lingua-Ledger-Setup.exe'), 'x');
  writeFileSync(join(work, 'downloads', 'Lingua-Ledger.dmg'), 'x');
  await size(390, 844);
  await go('/download');
  await says('it offers this computer its own app', 'Download for Mac');
  await says('and shows the others', 'iPhone and iPad');
  await fits('Get the app on a phone');
  await shot('12-phone-download');
  await size(1280, 800);
  await shot('12-download');
  await go('/');

  part('Moving to a new account with a backup');
  const before = await stored();
  const sum = (list: Entry[]): number => Math.round(list.reduce((total, entry) => total + entrySeconds(entry, Date.now()), 0));
  await go('/settings');
  const link = await browser<string>(`
    await p.getByRole('link', { name: 'Download a backup', exact: true }).waitFor();
    return await p.evaluate(() => document.querySelector('a[download]').getAttribute('href'));`);
  const file = join(work, 'backup.json');
  writeFileSync(file, await download(link));
  await click('Sign out');
  await browser(`await p.getByLabel('Test sign-in').waitFor();`);
  await signIn('Ren');
  await says('a different learner starts fresh', 'Hi, Ren');
  await browser(`await p.setInputFiles('input[type=file]', [${quoted(file)}]);`);
  await says('the backup is described first', `${before.length} entries`);
  await shot('12-restore');
  await browser(`await p.locator('dialog').getByRole('button', { name: 'Restore', exact: true }).click();`);
  await browser(`await p.getByRole('button', { name: 'Listen, Japanese', exact: true }).waitFor();`);
  check('then it lands on practice', (await path()) === '/', await path());
  const after = await stored();
  check('every entry and second came across', after.length === before.length && sum(after) === sum(before), [before.length, sum(before), after.length, sum(after)]);
  await click('Classroom', 'link');
  await says('a new account has no imported lessons', 'Connect an agent');
  await addOwnLesson();
  await says('a ledger backup does not transfer classroom progress', '1 / 24');

  part('A teacher sends a lesson while Classroom is open');
  await click('Pause lesson');
  await says('the learner is back at their own lesson', 'On this device');
  const italian = lessonSchema.parse(JSON.parse(readFileSync('examples/verbi.json', 'utf8')));
  // Keep the throwaway key inside the page, off disk and out of the trace.
  const delivery = await browser<boolean>(`return await p.evaluate(async (lesson) => {
    const headers = { 'Content-Type': 'application/json' };
    const key = await fetch('/api/classroom/keys', { method: 'POST', headers,
      body: JSON.stringify({ name: 'Tutor', reports: true, goals: false, approvalRequired: false }) });
    if (!key.ok) return false;
    const { token } = await key.json();
    const send = (method, suffix, body) => fetch('/api/agent/lessons/' + lesson.id + suffix, {
      credentials: 'omit', method, headers: { ...headers, Authorization: 'Bearer ' + token }, body: JSON.stringify(body),
    });
    const saved = await send('PUT', '', { lesson, revision: 0 });
    if (!saved.ok) return false;
    const shelf = await fetch('/api/classroom/lessons');
    if (!shelf.ok || (await shelf.json()).length !== 0) return false;
    const { revision } = await saved.json();
    const sent = await send('POST', '/publish', { revision, reviewed: true, position: 1, startDay: null });
    if (!sent.ok) return false;
    window.teacherResults = async (selector = '') => {
      const result = await fetch('/api/agent/reports' + selector, {
        credentials: 'omit', headers: { Authorization: 'Bearer ' + token },
      });
      if (!result.ok) throw new Error('Could not read the assigned lesson history.');
      return result.json();
    };
    if ((await window.teacherResults()).length) return false;
    document.dispatchEvent(new Event('visibilitychange'));
    return true;
  }, ${quoted(italian)});`);
  check('a draft stays private until the agent publishes it', delivery);
  await says('the published lesson arrives without learner review or a reload', italian.title);
  check('the teacher’s delivery comes first and leaves local work in place', await browser<boolean>(`return await p.evaluate(() => {
    const books = Array.from(document.querySelectorAll('.book h2'), e => e.textContent);
    return books.length === 2 && books[0] === ${quoted(italian.title)};
  });`));
  await fits('Teacher delivery');
  await shot('13-teacher-delivery');

  part('Finishing a lesson');
  await click('Start');
  await says('an unlisted language needs a choice before timing starts', 'Which language are you practising?');
  await fits('Choosing the lesson language');
  await click('Add Italian');
  await click('Next');
  await says('the next question opens', '2 / 4');
  await click('Next');
  await click('A pencil and notebook', 'radio');
  await click('Check');
  await says('the learner gets feedback before trying again', 'Riprova');
  await browser(`await p.waitForFunction(async () => (await window.teacherResults())[0]?.attempts.length === 3);`);
  check('the connected teacher sees the mistake before the learner leaves the question', await browser<boolean>(`return await p.evaluate(async () => {
    const [report] = await window.teacherResults();
    const miss = report.attempts[2];
    return report.current === 'pick' && miss.result === 'wrong' && miss.choice === 'write' && !!miss.day && miss.at > 0;
  });`));
  await click('An open book', 'radio');
  await click('Check');
  await says('the picture matches', 'Bravo!');
  await click('Next');
  await fill('Answer', 'scrivere');
  await click('Check');
  await says('the final answer matches', 'Esatto!');
  await click('Next');
  await says('the notebook shows all four steps', '4 / 4');
  const finishedLedger = await stored();
  const finishedLesson = finishedLedger.filter((row) => row.title === italian.title);
  check('the assigned lesson counts in Italian, not the last language used', finishedLesson.length === 1 &&
    finishedLesson[0].languages[0].id === 'it' && finishedLesson[0].activity === 'lesson' &&
    finishedLesson[0].tags.includes('classroom') && counted(finishedLesson[0]));
  await browser(`await p.waitForFunction(async () => (await window.teacherResults())[0]?.finished);`);
  check('all attempts and the measured time reach the teacher without sending a report', await browser<boolean>(`return await p.evaluate(async (seconds) => {
    const reports = await window.teacherResults();
    const times = await window.teacherResults('?id=_time');
    delete window.teacherResults;
    const report = reports[0];
    return reports.length === 1 && report.lesson === 'verbi' && report.completed === 4 &&
      report.attempts.map(a => a.result).join() === 'seen,seen,wrong,correct,correct' &&
      report.attempts[3].choice === 'read' && !document.body.innerText.includes('Share report') &&
      times.some(t => t.lesson === 'verbi' && t.version === 1 && t.seconds === seconds && t.language === 'it');
  }, ${entrySeconds(finishedLesson[0], Date.now())});`));
  await click('Back to classroom');
  await says('the finished lesson leaves the queue', 'Finished lessons');
  await size(320, 700);
  await fits('Finished lessons on a small phone');
  await shot('13-finished-lessons');
  await browser('await p.reload();');
  await says('finished lessons are still available after a reload', 'Finished lessons');
  check('only the unfinished lesson has a practice card', await browser<boolean>(`return await p.evaluate(() =>
    document.querySelectorAll('.book').length === 1 && document.querySelector('.book small')?.textContent.includes('On this device'));`));
  await browser(`await p.locator('.finished-lessons button').click();`);
  await says('opening a finished lesson shows the saved results instead of restarting it', '4 / 4');
  check('reopening the finished notebook adds no time', quoted(await stored()) === quoted(finishedLedger));

  part('Leaving');
  await go('/settings');
  await click('Delete account');
  await click('Delete everything');
  await browser(`await p.getByLabel('Test sign-in').waitFor();`);
  await signIn('Mio');
  await browser(`await p.getByRole('button', { name: 'Listen, Japanese', exact: true }).waitFor();`);
  check('deleting one learner leaves the other alone', (await stored()).length === before.length);
  const thrown = await browser<{ started: boolean; errors: string[] }>(`
    const { data } = await browse('errors', '--uncaught');
    return { started: data.started, errors: data.errors.slice(0, 3).map((error) => error.text.slice(0, 200)) };`);
  check('the page never threw an error', !thrown.started && thrown.errors.length === 0, thrown);
};

let failed = false;
try {
  await day();
} catch (error) {
  failed = true;
  console.error(`\nStopped: ${(error as Error).message}`);
  await shot('stopped').catch(() => undefined);
  console.error((await text().catch(() => '')).slice(0, 800));
} finally {
  // Leave nothing of this in the person's browser. Never use Ardia's `cookies clear` here: it empties the whole browser, not this site.
  await browser(`await p.evaluate(async () => { await fetch('/api/session', { method: 'DELETE' }); for (const worker of await navigator.serviceWorker.getRegistrations()) await worker.unregister(); for (const name of await caches.keys()) await caches.delete(name); localStorage.clear(); sessionStorage.clear(); });`).catch(() => undefined);
  await go('/healthz').then(() => browser(`await p.evaluate(() => { indexedDB.deleteDatabase('ledger-classroom'); });`)).catch(() => undefined);
  await browser('await closeTabs();').catch(() => undefined);
  await run('ardia', ['browse', '--session', session, 'close']).catch(() => undefined);
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${failed ? 'Run stopped early. ' : ''}${checks - problems.length} of ${checks} checks passed. Screenshots are in ${evidence}.`);
if (problems.length > 0) console.log(`Failed:\n- ${problems.join('\n- ')}`);
process.exit(failed || problems.length > 0 ? 1 : 0);
