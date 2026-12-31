import { useEffect, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCompanion } from '../lib/companion';
import { leaveMini } from '../lib/desktop';
import { activityName, entryName, languageNames } from '../lib/format';
import { entryTravels } from '../lib/motion';
import { usePhoneTimer } from '../lib/phone';
import { usePractice } from '../lib/practice';
import { useSiteUpdate } from '../lib/updates';
import { StartOffer } from './apps';
import { Spot } from './art';
import { Clock, IconButton, Transport } from './controls';

/** The desktop window has no title bar, so anywhere that is not a control moves it. */
const drag = (event: MouseEvent): void => {
  if (event.button === 0 && !(event.target as Element).closest('button, input, select, a')) window.ledgerDesktop?.dragMini();
};

/** The desktop app's small window: the timer, or an app asking to start it. */
export const FloatingTimer = () => {
  const { offer, accept, decline } = useCompanion();
  usePhoneTimer({ accept, decline });
  const outdated = useSiteUpdate();
  // Nothing here is lost by reloading, except a question waiting for an answer.
  useEffect(() => {
    if (outdated && !offer) window.location.reload();
  }, [outdated, offer]);
  if (!offer) return <MiniTimer floating />;
  return (
    <main className="mini floating" onMouseDown={drag}>
      <StartOffer key={`${offer.app.id} ${offer.title}`} offer={offer} onStart={accept} onLater={decline} />
    </main>
  );
};

/** The small timer: docked in a corner of other pages, or alone in its own window. */
export const MiniTimer = ({ floating = false, hidePaused = false }: { floating?: boolean; hidePaused?: boolean }) => {
  const { current, running, open, today, settings, resume } = usePractice();
  const navigate = useNavigate();
  if (hidePaused && !running) return null;
  const back = (): void => (floating ? leaveMini() : void navigate('/'));
  const hide = floating && window.ledgerDesktop && <IconButton icon="close" name="Hide" onClick={() => window.ledgerDesktop?.hideMini()} />;
  if (!current) {
    return floating ? (
      <main className="mini floating" onMouseDown={drag}>
        <div className="line">
          <p className="sub name">Nothing on the go.</p>
          <IconButton icon="open" name="Open Lingua Ledger" onClick={back} />
          {hide}
        </div>
      </main>
    ) : null;
  }
  const choices = open.filter((entry) => entry.day === today || entry.id === current.id);
  const Shell = floating ? 'main' : 'aside';
  return (
    <Shell className={`mini ${floating ? 'floating' : 'docked sheet'}`} aria-label="Mini timer" style={entryTravels(current)} onMouseDown={floating ? drag : undefined}>
      <div className="line">
        <Spot activity={current.activity} />
        {choices.length > 1 ? (
          <select
            aria-label="Switch to" lang={current.languages[0].id} value={current.id}
            onChange={(event) => {
              const next = choices.find((entry) => entry.id === event.target.value);
              if (next) resume(next);
            }}
          >
            {choices.map((entry) => <option key={entry.id} lang={entry.languages[0].id} value={entry.id}>{entryName(entry)}</option>)}
          </select>
        ) : <b className="name" lang={current.languages[0].id}>{entryName(current)}</b>}
        <IconButton icon={floating ? 'open' : 'back'} name={floating ? 'Open Lingua Ledger' : 'Back to practice'} onClick={back} />
        {hide}
      </div>
      <small>{languageNames(current, settings)} · {activityName(current.activity)}</small>
      <div className="spread">
        <Clock entry={current} />
        <Transport entry={current} big />
      </div>
    </Shell>
  );
};
