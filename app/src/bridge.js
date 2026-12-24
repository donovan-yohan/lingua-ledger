// What the site can ask of this app. src/lib/desktop.ts describes the same thing from the other side.
(() => {
  const call = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);
  window.ledgerDesktop = {
    openMini: () => void call('open_mini'),
    showMain: () => void call('show_main'),
    openBrowser: (url) => void call('open_browser', { url: String(url) }),
    companion: __WATCHES__ ? {
      list: () => call('list_apps'),
      watch: (ids) => void call('watch_apps', { ids }),
      offer: () => void call('offer_mini'),
      hide: () => void call('hide_mini'),
      drag: () => void call('drag_mini'),
      startsWithSystem: () => call('starts_with_system'),
      startWithSystem: (on) => call('start_with_system', { on }),
    } : undefined,
  };
})();
