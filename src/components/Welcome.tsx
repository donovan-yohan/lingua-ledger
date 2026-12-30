import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Language, Settings } from '../../shared/settings.ts';
import type { Session } from '../lib/account';
import { api } from '../lib/api';
import { smoothly, useSmoothState } from '../lib/motion';
import { Icon, Scene, Spot } from './art';
import { Button } from './controls';
import { LanguagePicker } from './LanguagePicker';
import { Restore } from './Restore';

export const Front = ({ night, children }: { night: boolean; children: ReactNode }) => (
  <main className="focus">
    <section className="sheet">
      <Scene night={night} />
      <div className="face">{children}</div>
    </section>
  </main>
);

const PROBLEMS: Record<string, string> = {
  cancelled: 'Sign-in was cancelled.',
  expired: 'That sign-in took too long. Please try again.',
  failed: 'Google sign-in did not work. Please try again.',
  uninvited: 'That account is not on the guest list. Try the one you were invited with.',
  unavailable: 'Google sign-in is not set up on this server yet.',
};

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** Shown in both places so a learner can tell the request is their own. */
const matchCode = (challenge: string): string => challenge.replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase();

/** Ask the learner's own browser to vouch for this app window. */
const DesktopSignIn = ({ onSignedIn }: { onSignedIn: () => void }) => {
  const [pairing, setPairing] = useSmoothState<{ verifier: string; challenge: string } | null>(null);
  useEffect(() => {
    if (!pairing) return;
    const timer = window.setInterval(() => {
      void api<{ signedIn: boolean }>('/api/desktop/claim', 'POST', { verifier: pairing.verifier })
        .then(({ signedIn }) => { if (signedIn) onSignedIn(); })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [pairing, onSignedIn]);
  const begin = async (): Promise<void> => {
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const challenge = base64url(new Uint8Array(digest));
    setPairing({ verifier, challenge });
    window.ledgerDesktop?.openBrowser(`${window.location.origin}/desktop?challenge=${challenge}`);
  };
  return pairing ? (
    <p role="status">Finish in your browser. The code is <b>{matchCode(pairing.challenge)}</b>.</p>
  ) : (
    <Button look="primary" onClick={() => void begin()}>Sign in with your browser</Button>
  );
};

export const SignInPage = ({ night, session, onSignedIn }: { night: boolean; session: Session; onSignedIn: () => void }) => {
  const [name, setName] = useState('');
  const [error, setError] = useSmoothState(PROBLEMS[new URLSearchParams(window.location.search).get('signin') ?? ''] ?? '');
  const pretend = (event: FormEvent): void => {
    event.preventDefault();
    api('/api/session/dev', 'POST', { name }).then(onSignedIn, (problem: Error) => setError(problem.message));
  };
  const { google, dev } = session.signIn;
  return (
    <Front night={night}>
      <h1>Lingua Ledger</h1>
      <p className="sub">Track your language practice.</p>
      {error && <p role="alert">{error}</p>}
      {google && (window.ledgerDesktop ? (
        <DesktopSignIn onSignedIn={onSignedIn} />
      ) : (
        <a className="button primary" href="/auth/google">Continue with Google</a>
      ))}
      {dev && (
        <form onSubmit={pretend} className="pretend">
          <label>Test sign-in<input required maxLength={40} placeholder="Any name" value={name} onChange={(event) => setName(event.target.value)} /></label>
          <Button type="submit" look={google ? 'outline' : 'primary'}>Come in</Button>
        </form>
      )}
      {!google && !dev && <p role="alert">{PROBLEMS.unavailable}</p>}
      <Link className="button soft" to="/classroom"><Icon name="school" />Classroom</Link>
      {!window.ledgerDesktop && <Link className="button" to="/download">Get the app</Link>}
    </Front>
  );
};

export const SetupPage = ({ night, name, onDone, onRestored, onSignOut }: {
  night: boolean;
  name: string;
  onDone: (settings: Settings) => Promise<unknown>;
  onRestored: () => void;
  onSignOut: () => void;
}) => {
  const [languages, setLanguages] = useState<Language[]>([]);
  /** Works from the newest list, so two quick taps both count. */
  const choose = (change: (chosen: Language[]) => Language[]): void => smoothly(() => setLanguages(change));
  const [error, setError] = useSmoothState('');
  return (
    <Front night={night}>
      <h1>Hi, {name}</h1>
      <p>What are you learning?</p>
      {languages.length > 0 && (
        <ul className="chips" aria-label="Chosen languages">
          {languages.map((language) => (
            <li key={language.id}>
              <Button icon="close" look="outline" aria-label={`Remove ${language.name}`} onClick={() => choose((chosen) => chosen.filter((item) => item !== language))}>
                {language.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <LanguagePicker chosen={languages} onAdd={(language) => choose((chosen) => [...chosen.filter(({ id }) => id !== language.id), language])} />
      {error && <p role="alert">{error}</p>}
      <Button
        look="primary" disabled={languages.length === 0}
        onClick={() => onDone({ languages, theme: 'auto', weekStartsOn: 1, goals: [], pinnedGoal: null }).catch((problem: Error) => setError(problem.message))}
      >
        Start
      </Button>
      <div className="line wrap">
        <Restore hasData={false} onRestored={onRestored} />
        <Button onClick={onSignOut}>Sign out</Button>
      </div>
    </Front>
  );
};

export const ConnectDesktopPage = ({ night, name }: { night: boolean; name: string }) => {
  const challenge = new URLSearchParams(window.location.search).get('challenge') ?? '';
  const [state, setState] = useSmoothState<'ask' | 'done' | string>('ask');
  return (
    <Front night={night}>
      <Spot />
      {state === 'done' ? (
        <><h1>All set</h1><p>Go back to the app.</p></>
      ) : (
        <>
          <h1>Connect the app?</h1>
          <p>It will be signed in as {name}. Only connect if the app shows the code <b>{matchCode(challenge)}</b>.</p>
          {state !== 'ask' && <p role="alert">{state}</p>}
          <Button
            look="primary"
            onClick={() => api('/api/desktop/approve', 'POST', { challenge }).then(() => setState('done'), (problem: Error) => setState(problem.message))}
          >
            Connect
          </Button>
        </>
      )}
    </Front>
  );
};
