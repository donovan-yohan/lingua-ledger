import { useState } from 'react';
import { travels } from '../lib/motion';
import { useAppUpdate, useSiteUpdate, type AppUpdate } from '../lib/updates';
import { Button, IconButton } from './controls';

const SAY: Record<AppUpdate['phase'], string> = {
  ready: 'There is a new version of the app.',
  installing: window.LedgerPhone ? 'Getting the update.' : 'Updating. The app will reopen by itself.',
  failed: 'The update did not finish.',
};

/** One update at a time. A new app opens the newest site anyway. */
export const UpdateNotice = () => {
  const app = useAppUpdate();
  const site = useSiteUpdate();
  const [later, setLater] = useState(false);
  if (later || !(app || site)) return null;
  return (
    <p className="sheet" style={travels('notice-update', 'notice')}>
      {app ? SAY[app.phase] : 'Lingua Ledger has an update.'}
      {app?.phase !== 'installing' && (
        <>
          <Button look="soft" onClick={() => (app ? app.install() : window.location.reload())}>
            {app?.phase === 'failed' ? 'Try again' : app ? 'Update' : 'Refresh'}
          </Button>
          <IconButton icon="close" name="Later" onClick={() => setLater(true)} />
        </>
      )}
    </p>
  );
};
