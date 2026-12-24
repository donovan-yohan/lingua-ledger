import { createReadStream, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

/** One current installer for each system. Putting a new file in the folder replaces the old one. */
const INSTALLERS = { windows: 'Lingua-Ledger-Setup.exe', mac: 'Lingua-Ledger.dmg', android: 'Lingua-Ledger.apk' } as const;
/** What the updater fetches. The apps check these against their own key before installing anything. */
const UPDATES = ['latest.json', 'android.json', 'Lingua-Ledger.app.tar.gz'];
const TYPES: Record<string, string> = { json: 'application/json', apk: 'application/vnd.android.package-archive', dmg: 'application/x-apple-diskimage', gz: 'application/gzip' };

export const listInstallers = (folder: string | undefined) =>
  Object.entries(INSTALLERS).flatMap(([system, file]) => {
    const path = folder && join(folder, file);
    return path && existsSync(path) ? [{ system, file, bytes: statSync(path).size }] : [];
  });

export const readDownload = (folder: string | undefined, file: string): Response | null => {
  if (!folder || ![...Object.values(INSTALLERS), ...UPDATES].some((name) => name === file)) return null;
  const path = join(folder, file);
  if (!existsSync(path)) return null;
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
    headers: {
      'Content-Type': TYPES[file.split('.').at(-1)!] ?? 'application/octet-stream',
      'Content-Length': String(statSync(path).size),
      'Cache-Control': 'no-cache',
      ...(file.endsWith('.json') ? {} : { 'Content-Disposition': `attachment; filename="${file}"` }),
    },
  });
};
