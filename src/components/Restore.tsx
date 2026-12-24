import { useRef, useState } from 'react';
import type { BackupPreview } from '../../shared/settings.ts';
import { api, backupUrl } from '../lib/api';

/** A long history over a slow connection. */
const UPLOAD_PATIENCE = 10 * 60_000;
import { duration } from '../lib/format';
import { useSmoothState } from '../lib/motion';
import { Button, Dialog } from './controls';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Choose a file, see what is in it, and only then replace anything. */
export const Restore = ({ hasData, onRestored }: { hasData: boolean; onRestored: () => void }) => {
  const picker = useRef<HTMLInputElement>(null);
  const [found, setFound] = useSmoothState<{ file: unknown; preview: BackupPreview } | null>(null);
  const [error, setError] = useSmoothState('');
  const [busy, setBusy] = useState(false);

  const attempt = async (run: () => Promise<void>): Promise<void> => {
    setBusy(true);
    if (error) setError('');
    try {
      await run();
    } catch (problem) {
      setError(problem instanceof SyntaxError ? 'This is not a Lingua Ledger backup.' : (problem as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const choose = (chosen: File | undefined) =>
    chosen &&
    attempt(async () => {
      const file: unknown = JSON.parse(await chosen.text());
      setFound({ file, preview: await api<BackupPreview>('/api/backup/preview', 'POST', { file, zone }, UPLOAD_PATIENCE) });
    });
  const restore = () =>
    attempt(async () => {
      await api('/api/backup/restore', 'POST', { file: found?.file, zone }, UPLOAD_PATIENCE);
      setFound(null);
      onRestored();
    });

  return (
    <>
      <input
        ref={picker} type="file" accept="application/json,.json" hidden aria-label="Backup file"
        onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ''; }}
      />
      <Button disabled={busy} onClick={() => picker.current?.click()}>Restore a backup</Button>
      {error && !found && <p role="alert">{error}</p>}
      {found && (
        <Dialog title="Restore this backup?" onClose={() => setFound(null)}>
          <p>
            {found.preview.entries} entries, {duration(found.preview.minutes * 60)}
            {found.preview.firstDay && `, ${found.preview.firstDay} to ${found.preview.lastDay}`}.
            {' '}{found.preview.languages.join(', ')}.
          </p>
          {found.preview.archived.length > 0 && (
            <p>Your {found.preview.archived.join(', ')} have no screen in this version. They stay in your backups.</p>
          )}
          {hasData && <p><b>This replaces everything you have here now.</b> <a href={backupUrl()} download>Download it first</a></p>}
          {error && <p role="alert">{error}</p>}
          <footer className="spread">
            <Button onClick={() => setFound(null)}>Cancel</Button>
            <Button look="primary" disabled={busy} onClick={() => void restore()}>Restore</Button>
          </footer>
        </Dialog>
      )}
    </>
  );
};
