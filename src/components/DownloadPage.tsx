import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { systemOf, useInstall, type System } from '../lib/installs';
import { Button } from './controls';
import { Front } from './Welcome';

interface Installer {
  system: System;
  file: string;
  bytes: number;
}

const NAMES: Record<System, string> = { windows: 'Windows', mac: 'Mac', android: 'Android', ios: 'iPhone and iPad' };
const HOME_SCREEN = 'In Chrome, open the menu and choose Add to home screen.';
const HOW: Record<System, string> = {
  windows: 'Windows will warn you about it. Choose More info, then Run anyway.',
  mac: 'The Mac blocks it the first time. Open System Settings, then Privacy & Security, and choose Open Anyway.',
  android: 'Open the file when it finishes. Your phone will ask to allow installs from this browser, and may offer to scan the app. Say yes to both.',
  ios: 'In Safari, tap Share, then Add to Home Screen.',
};

const Get = ({ system, installer, main }: { system: System; installer?: Installer; main: boolean }) => {
  const install = useInstall();
  const look = main ? 'primary' : 'outline';
  return (
    <>
      {installer && (
        <a className={`button ${look}`} href={`/download/${installer.file}`} download>
          {main ? `Download for ${NAMES[system]}` : 'Download'}
        </a>
      )}
      {main && install && !installer && <Button look={look} onClick={install}>Add to home screen</Button>}
      <p className="sub">{system === 'android' && !installer ? HOME_SCREEN : HOW[system]}</p>
    </>
  );
};

export const DownloadPage = ({ night }: { night: boolean }) => {
  const [installers, setInstallers] = useState<Installer[] | null>(null);
  useEffect(() => {
    api<Installer[]>('/api/downloads').then(setInstallers, () => setInstallers([]));
  }, []);
  const here = systemOf(navigator);
  const find = (system: System) => installers?.find((installer) => installer.system === system);
  // A phone adds the site itself. A computer needs an installer, and this server may not have one.
  const ready = (Object.keys(NAMES) as System[]).filter((system) => system === 'android' || system === 'ios' || find(system));
  const others = ready.filter((system) => system !== here);
  return (
    <Front night={night}>
      <h1>Get the app</h1>
      {installers && here && ready.includes(here) && <Get system={here} installer={find(here)} main />}
      {installers && (
        <ul className="systems" aria-label="Other devices">
          {others.map((system) => (
            <li key={system}><h2>{NAMES[system]}</h2><Get system={system} installer={find(system)} main={false} /></li>
          ))}
        </ul>
      )}
      <Link className="button" to="/">Back to Lingua Ledger</Link>
    </Front>
  );
};
