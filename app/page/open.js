// Waits for the site, then goes to it. After signing in to the computer, the network is often a few seconds behind.
const { invoke } = window.__TAURI_INTERNALS__;
const say = document.getElementById('say');
const retry = document.getElementById('retry');
const attempt = async () => {
  if (await invoke('reachable')) {
    location.replace((await invoke('site')) + (new URLSearchParams(location.search).get('to') ?? '/'));
    return;
  }
  say.textContent = "Can't reach Lingua Ledger.";
  retry.hidden = false;
};
retry.addEventListener('click', () => void attempt());
setInterval(() => void attempt(), 5000);
void attempt();
