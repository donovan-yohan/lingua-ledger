// Drives the real desktop app against a local server started with DEV_LOGIN=1.
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { app, shell } = require('electron');

const profile = mkdtempSync(join(tmpdir(), 'ledger-desktop-'));
app.setPath('userData', profile);
const opened = [];
shell.openExternal = async (url) => { opened.push(url); };
const { origin, windows } = require('./main.cjs');

const until = async (what, check) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = await Promise.resolve().then(check).catch(() => null);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${what}`);
};
const run = (window, code) => window.webContents.executeJavaScript(code, true);
const click = (window, name) =>
  until(`button ${name}`, () => run(window, `(() => {
    const target = [...document.querySelectorAll('button, a')].find((element) => !element.disabled &&
      (element.getAttribute('aria-label') || element.textContent).trim().startsWith(${JSON.stringify(name)}));
    target?.click();
    return Boolean(target);
  })()`));
const post = (window, path, body) =>
  run(window, `fetch(${JSON.stringify(path)}, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))} }).then((r) => r.status)`);
const running = (window) =>
  run(window, `fetch('/api/docket').then((r) => r.json()).then((d) => d.entries.filter((e) => e.intervals.some((i) => i.endedAt === null)).map((e) => e.activity).join())`);

const test = async () => {
  const main = await until('main window', () => windows().main);
  await until('the site', () => run(main, `document.querySelector('h1')?.textContent === 'Lingua Ledger'`));

  if (await run(main, `document.body.innerText.includes('Sign in with your browser')`)) {
    // Sign-in is approved from another session, as the learner's own browser would.
    await click(main, 'Sign in with your browser');
    const url = await until('browser hand-off', () => opened.shift());
    const challenge = new URL(url).searchParams.get('challenge');
    const login = await fetch(`${origin}/api/session/dev`, { method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ name: `desk-${Date.now()}` }) });
    const approved = await fetch(`${origin}/api/desktop/approve`, {
      method: 'POST', headers: { Origin: origin, Cookie: login.headers.get('set-cookie').split(';')[0] }, body: JSON.stringify({ challenge }),
    });
    assert.equal(approved.status, 204);
    console.log('ok  signed in through the browser');
  } else {
    assert.equal(await post(main, '/api/session/dev', { name: `desk-${Date.now()}` }), 204);
    main.reload();
  }

  await click(main, 'Japanese');
  await click(main, 'Start');
  await click(main, 'Read, Japanese');
  await click(main, 'Speak, Japanese');
  await until('speaking', async () => (await running(main)) === 'speaking');
  console.log('ok  full site works in the app window');

  await click(main, 'Mini timer');
  const mini = await until('mini timer', () => windows().mini);
  await until('mini content', () => run(mini, `document.body.innerText.includes('Pause')`));
  assert.equal(mini.isAlwaysOnTop(), true);
  assert.ok(await run(mini, 'document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth'), 'mini timer fits its window');
  main.minimize();
  await until('minimized', () => main.isMinimized());
  assert.equal(mini.isVisible(), true);
  await click(mini, 'Pause Speaking');
  await until('pause from mini', async () => (await running(main)) === '');
  await until('main catches up', () => run(main, `Boolean(document.querySelector('[aria-label="Resume Speaking"]'))`));
  console.log('ok  mini stays on top with the main window minimized, and shares its clock');

  await click(mini, 'Resume Speaking');
  mini.close();
  await until('mini closed', () => !windows().mini);
  assert.equal(await running(main), 'speaking');
  console.log('ok  closing the mini leaves the clock running');

  main.restore();
  await run(main, `window.location.assign('https://example.com/')`);
  await until('outside link', () => opened.includes('https://example.com/'));
  assert.ok(main.webContents.getURL().startsWith(origin));
  console.log('ok  other sites open in the browser, not here');
};

void app.whenReady().then(async () => {
  try {
    await test();
    console.log('Desktop smoke passed.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    rmSync(profile, { recursive: true, force: true });
    app.exit(process.exitCode ?? 0);
  }
});
