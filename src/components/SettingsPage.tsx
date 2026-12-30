import { Link } from 'react-router-dom';
import type { Learner } from '../lib/account';
import { api, backupUrl } from '../lib/api';
import { RELEASES } from '../lib/changelog';
import { useSmoothState } from '../lib/motion';
import { usePractice } from '../lib/practice';
import { AppSettings } from './apps';
import { Button, Dialog } from './controls';
import { LanguagePicker } from './LanguagePicker';
import { Restore } from './Restore';
import { TagList } from './tags';
import { Teachers } from './Teachers';

interface SettingsPageProps {
  user: Learner;
  onSignOut: () => Promise<void>;
  onDeleted: (id: string) => void;
  onReload: () => Promise<void>;
}

export const SettingsPage = ({ user, onSignOut, onReload, onDeleted }: SettingsPageProps) => {
  const { settings, view, syncNow, saveSettings: onSave } = usePractice();
  const [error, setError] = useSmoothState('');
  const [leaving, setLeaving] = useSmoothState(false);
  const run = (work: Promise<unknown>): void => {
    if (error) setError('');
    void work.catch((problem: Error) => setError(problem.message));
  };
  const active = settings.languages.filter((language) => language.active);
  const unsent = view.sync !== 'synced';

  return (
    <div className="page sheet settings">
      <h1>Settings</h1>
      {error && <p role="alert">{error}</p>}
      <section>
        <h2>Languages</h2>
        {settings.languages.map((language) => (
          <label className="check" key={language.id}>
            <input
              type="checkbox" checked={language.active} disabled={language.active && active.length === 1}
              onChange={() =>
                run(onSave((latest) => ({
                  ...latest,
                  languages: latest.languages.map((item) => (item.id === language.id ? { ...item, active: !language.active } : item)),
                })))
              }
            />
            {language.name} <small lang={language.id}>{language.nativeName}</small>
          </label>
        ))}
        <LanguagePicker
          chosen={settings.languages}
          onAdd={(language) => run(onSave((latest) => ({ ...latest, languages: [...latest.languages, language] })))}
        />
      </section>
      <section>
        <h2>Tags</h2>
        {active.map((language) => (
          <div key={language.id} className="tag-group">
            {active.length > 1 && <b>{language.name}</b>}
            <TagList language={language} onError={setError} />
          </div>
        ))}
      </section>
      {window.ledgerDesktop?.companion && <AppSettings companion={window.ledgerDesktop.companion} />}
      <section>
        <h2>Look</h2>
        <div className="tabs" role="group" aria-label="Theme">
          {([['auto', 'By the clock'], ['light', 'Day'], ['dark', 'Night']] as const).map(([theme, label]) => (
            <button key={theme} type="button" aria-pressed={settings.theme === theme} onClick={() => run(onSave((latest) => ({ ...latest, theme })))}>
              {label}
            </button>
          ))}
        </div>
        <div className="tabs" role="group" aria-label="Week starts on">
          {([[1, 'Monday first'], [0, 'Sunday first']] as const).map(([weekStartsOn, label]) => (
            <button key={label} type="button" aria-pressed={settings.weekStartsOn === weekStartsOn} onClick={() => run(onSave((latest) => ({ ...latest, weekStartsOn })))}>
              {label}
            </button>
          ))}
        </div>
      </section>
      <Teachers owner={user.id} />
      <section>
        <h2>Your devices</h2>
        <Link className="button soft" to="/download">Get the app</Link>
      </section>
      <section>
        <h2>What's new</h2>
        <p className="sub">Version {RELEASES[0].version}</p>
        <Link className="button soft" to="/whats-new">See what changed</Link>
      </section>
      <section>
        <h2>Your data</h2>
        <div className="line wrap">
          <a className="button soft" href={backupUrl()} download>Download a backup</a>
          <Restore hasData={view.entries.length > 0} onRestored={() => { syncNow(); run(onReload()); }} />
        </div>
      </section>
      <section>
        <h2>Account</h2>
        <p className="sub">{user.name} · {user.email}</p>
        {unsent && <p role="alert">Some practice has not reached the server yet. Reconnect before signing out.</p>}
        <div className="line wrap">
          <Button look="outline" disabled={unsent} onClick={() => run(onSignOut())}>Sign out</Button>
          <Button onClick={() => setLeaving(true)}>Delete account</Button>
        </div>
      </section>
      {leaving && (
        <Dialog title="Delete your account?" onClose={() => setLeaving(false)}>
          <p>This erases your ledger, lessons and teaching keys. <a href={backupUrl()} download>Back up your ledger</a>.</p>
          <p>{window.LedgerPhone
            ? 'Deleting your account also deletes your lesson progress in this app. You can’t back it up.'
            : 'Save your lessons and progress separately in Classroom.'}</p>
          <footer className="spread">
            <Button look="primary" onClick={() => setLeaving(false)}>Keep it</Button>
            <Button onClick={() => run(api<void>('/api/account', 'DELETE', undefined, undefined, user.id).then(async () => {
              onDeleted(user.id);
              await (await import('../lib/classroom')).eraseClassroom(user.id);
            }))}>Delete everything</Button>
          </footer>
        </Dialog>
      )}
    </div>
  );
};
