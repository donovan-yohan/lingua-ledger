const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ledgerDesktop', {
  openMini: () => ipcRenderer.send('open-mini'),
  showMain: () => ipcRenderer.send('show-main'),
  openBrowser: (url) => ipcRenderer.send('open-browser', String(url)),
});
