const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

/** The site this app shows. LEDGER_URL wins, then the address baked in at build time. */
const configPath = join(__dirname, 'config.json');
const configured = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')).url : undefined;
const origin = new URL(process.env.LEDGER_URL ?? configured ?? 'http://localhost:8787').origin;

let main = null;
let mini = null;

const isOurs = (url) => URL.canParse(url) && new URL(url).origin === origin;
const openOutside = (url) => {
  if (URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol)) void shell.openExternal(url);
};

const createWindow = (path, options) => {
  const window = new BrowserWindow({
    backgroundColor: '#281e1b',
    autoHideMenuBar: true,
    ...options,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const { webContents } = window;
  // This window only ever shows Lingua Ledger. Everything else belongs in a browser.
  webContents.on('will-navigate', (event, url) => {
    if (isOurs(url)) return;
    event.preventDefault();
    openOutside(url);
  });
  webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  webContents.session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  webContents.on('did-fail-load', (_event, code, _description, url, isMainFrame) => {
    // -3 is a load we replaced ourselves.
    if (isMainFrame && code !== -3 && isOurs(url)) void window.loadFile('offline.html', { query: { retry: origin + path } });
  });
  void window.loadURL(origin + path);
  return window;
};

const showMain = () => {
  if (!main) {
    main = createWindow('/', { width: 1100, height: 820, minWidth: 380, minHeight: 480, title: 'Lingua Ledger' });
    main.on('closed', () => { main = null; });
    return;
  }
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
};

const openMini = () => {
  if (mini) {
    mini.show();
    return;
  }
  mini = createWindow('/mini', {
    width: 300, height: 168, useContentSize: true, minWidth: 260, minHeight: 190,
    alwaysOnTop: true, fullscreenable: false, maximizable: false, minimizable: false,
    title: 'Mini timer', ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
  });
  mini.setAlwaysOnTop(true, 'floating');
  mini.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mini.on('closed', () => { mini = null; });
};

const handle = (channel, action) =>
  ipcMain.on(channel, (event, value) => {
    if (isOurs(event.senderFrame?.url ?? '')) action(value);
  });
handle('open-mini', openMini);
handle('show-main', showMain);
handle('open-browser', (url) => { if (isOurs(url)) openOutside(url); });

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', showMain);
app.on('activate', showMain);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
void app.whenReady().then(showMain);

module.exports = { origin, windows: () => ({ main, mini }) };
