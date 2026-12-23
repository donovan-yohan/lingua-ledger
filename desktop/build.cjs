// Bake the site address in, then package. Usage: LEDGER_URL=https://... npm run dist -- --mac --win
const { spawnSync } = require('node:child_process');
const { rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const { LEDGER_URL } = process.env;
if (!LEDGER_URL) throw new Error('Set LEDGER_URL to the site this app should open.');
const config = join(__dirname, 'config.json');
writeFileSync(config, JSON.stringify({ url: new URL(LEDGER_URL).origin }));
try {
  const { status } = spawnSync(
    process.execPath,
    [require.resolve('electron-builder/cli.js'), '--publish', 'never', ...process.argv.slice(2)],
    { cwd: __dirname, stdio: 'inherit' },
  );
  process.exitCode = status ?? 1;
} finally {
  rmSync(config, { force: true });
}
