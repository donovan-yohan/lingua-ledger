import { useEffect, useState, type FormEvent } from 'react';
import { ACTIVITIES, type Activity } from '../../shared/docket.ts';
import { useWatchedApps, type Offer, type WatchedApp } from '../lib/companion';
import type { CompanionBridge } from '../lib/desktop';
import { activityName } from '../lib/format';
import { useSmoothState } from '../lib/motion';
import { usePractice } from '../lib/practice';
import { Icon, Spot } from './art';
import { Button, Dialog } from './controls';

const LONGEST_TITLE = 200;
const when = (id: string): string => (id.startsWith('media:') ? 'when it plays something' : 'when you use it');

/** Asks once, in the small window. The title is whatever the app said, so it can be fixed first. */
export const StartOffer = ({ offer, onStart, onLater }: { offer: Offer; onStart: (title: string) => void; onLater: () => void }) => {
  const { settings } = usePractice();
  const [title, setTitle] = useState(offer.title.slice(0, LONGEST_TITLE));
  const { app } = offer;
  const language = settings.languages.find((one) => one.id === app.languageId);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    onStart(title.trim());
  };
  return (
    <form className="offer" aria-label="Start practice?" onSubmit={submit}>
      <div className="line">
        <Spot activity={app.activity} />
        <input aria-label="Title" lang={app.languageId} placeholder={app.name} value={title} maxLength={LONGEST_TITLE} onChange={(event) => setTitle(event.target.value)} />
      </div>
      <small>{language?.name} · {activityName(app.activity)}</small>
      <div className="spread">
        <Button onClick={onLater}>Not now</Button>
        <Button type="submit" icon="play" look="primary">Start</Button>
      </div>
    </form>
  );
};

const EditApp = ({ app, onSave, onRemove, onClose }: {
  app: WatchedApp; onSave: (app: WatchedApp) => void; onRemove?: () => void; onClose: () => void;
}) => {
  const { languages } = usePractice();
  const [languageId, setLanguageId] = useState(app.languageId);
  const [activity, setActivity] = useState(app.activity);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    onSave({ ...app, languageId, activity });
  };
  return (
    <Dialog title={app.name} onClose={onClose}>
      <form onSubmit={submit}>
        <label>Language
          <select value={languageId} onChange={(event) => setLanguageId(event.target.value)}>
            {languages.map((language) => <option key={language.id} value={language.id}>{language.name}</option>)}
          </select>
        </label>
        <label>Counts as
          <select value={activity} onChange={(event) => setActivity(event.target.value as Activity)}>
            {ACTIVITIES.map((one) => <option key={one} value={one}>{activityName(one)}</option>)}
          </select>
        </label>
        <footer className="spread">
          {onRemove ? <Button icon="trash" onClick={onRemove}>Remove</Button> : <Button onClick={onClose}>Cancel</Button>}
          <Button type="submit" look="primary">Done</Button>
        </footer>
      </form>
    </Dialog>
  );
};

const ChooseApp = ({ companion, taken, onChoose, onClose }: {
  companion: CompanionBridge; taken: string[]; onChoose: (app: { id: string; name: string }) => void; onClose: () => void;
}) => {
  const [found, setFound] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => {
    let here = true;
    const look = (): void => void companion.list().then((apps) => here && setFound(apps));
    look();
    const timer = window.setInterval(look, 2000);
    return () => {
      here = false;
      window.clearInterval(timer);
    };
  }, [companion]);
  const left = found?.filter((app) => !taken.includes(app.id)).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Dialog title="Add an app" onClose={onClose}>
      <p className="sub">Open the app, or play something in it, and it shows up here.</p>
      <div className="app-list">
        {left?.map((app) => (
          <button key={app.id} type="button" onClick={() => onChoose(app)}><b>{app.name}</b><small>{when(app.id)}</small></button>
        ))}
      </div>
    </Dialog>
  );
};

/** Which apps on this computer may offer to start the timer. */
export const AppSettings = ({ companion }: { companion: CompanionBridge }) => {
  const { languages, settings } = usePractice();
  const [apps, save] = useWatchedApps();
  const [choosing, setChoosing] = useSmoothState(false);
  const [editing, setEditing] = useSmoothState<WatchedApp | null>(null);
  const [starts, setStarts] = useState<boolean | null>(null);
  useEffect(() => void companion.startsWithSystem().then(setStarts), [companion]);
  const put = (app: WatchedApp): void => {
    save(apps.some((one) => one.id === app.id) ? apps.map((one) => (one.id === app.id ? app : one)) : [...apps, app]);
    setEditing(null);
  };
  return (
    <section>
      <h2>Apps on this computer</h2>
      <div className="tags" role="group" aria-label="Apps that can start practice">
        {apps.map((app) => (
          <button key={app.id} type="button" aria-label={`Edit app ${app.name}`} onClick={() => setEditing(app)}>
            {app.name} · {settings.languages.find((language) => language.id === app.languageId)?.name}<Icon name="edit" />
          </button>
        ))}
        <button type="button" className="new" onClick={() => setChoosing(true)}><Icon name="plus" />Add an app</button>
      </div>
      {starts !== null && (
        <label className="check">
          <input type="checkbox" checked={starts} onChange={() => void companion.startWithSystem(!starts).then(setStarts)} />
          Open when this computer starts
        </label>
      )}
      {choosing && (
        <ChooseApp
          companion={companion} taken={apps.map((app) => app.id)} onClose={() => setChoosing(false)}
          onChoose={(app) => {
            setChoosing(false);
            setEditing({ ...app, languageId: languages[0].id, activity: app.id.startsWith('media:') ? 'watching' : 'vocabulary' });
          }}
        />
      )}
      {editing && (
        <EditApp
          app={editing} onSave={put} onClose={() => setEditing(null)}
          onRemove={apps.some((one) => one.id === editing.id)
            ? () => { save(apps.filter((one) => one.id !== editing.id)); setEditing(null); }
            : undefined}
        />
      )}
    </section>
  );
};
