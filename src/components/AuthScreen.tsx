import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Languages,
  LibraryBig,
  LoaderCircle,
  LogIn,
  ShieldCheck,
  Video,
} from 'lucide-react';

export interface AuthScreenProps {
  configured: boolean;
  loading: boolean;
  error?: string | null;
  onGoogleSignIn: () => void | Promise<void>;
  onEnterDemo: () => void | Promise<void>;
}

const AuthScreen = ({
  configured,
  loading,
  error,
  onGoogleSignIn,
  onEnterDemo,
}: AuthScreenProps) => (
  <main className="auth-screen">
    <a className="skip-link" href="#auth-actions">
      Skip to sign-in options
    </a>

    <section className="auth-story" aria-labelledby="auth-title">
      <div className="brand-lockup auth-brand">
        <span className="brand-mark" aria-hidden="true">
          <Languages />
        </span>
        <span>
          <strong>Lingua Ledger</strong>
          <small>Every language. One living record.</small>
        </span>
      </div>

      <div className="auth-copy">
        <p className="eyebrow">Language learning, brought together</p>
        <h1 id="auth-title">See the full shape of how you learn.</h1>
        <p>
          Track study sessions, books, podcasts, conversations, and YouTube
          videos across every language—without turning your life into a
          spreadsheet.
        </p>
      </div>

      <ul className="auth-benefits" aria-label="Lingua Ledger highlights">
        <li>
          <span aria-hidden="true"><BarChart3 /></span>
          <div>
            <strong>Progress with context</strong>
            <p>Goals, streaks, and trends that preserve multilingual sessions.</p>
          </div>
        </li>
        <li>
          <span aria-hidden="true"><LibraryBig /></span>
          <div>
            <strong>One living library</strong>
            <p>Books, courses, audio, film, and community recommendations.</p>
          </div>
        </li>
        <li>
          <span aria-hidden="true"><Video /></span>
          <div>
            <strong>YouTube belongs here too</strong>
            <p>Paste a link, keep your place, and credit the time you watched.</p>
          </div>
        </li>
      </ul>

      <p className="auth-trust">
        <ShieldCheck aria-hidden="true" />
        Your live account is isolated with Supabase row-level security.
      </p>
    </section>

    <section className="auth-panel" aria-labelledby="auth-panel-title">
      <div className="auth-panel-inner" id="auth-actions">
        <span className="auth-panel-icon" aria-hidden="true">
          <BookOpenCheck />
        </span>
        <p className="eyebrow">Welcome to your ledger</p>
        <h2 id="auth-panel-title">Start with an account or explore first.</h2>
        <p className="auth-panel-intro">
          Google sign-in keeps your record synced. Demo mode is local to this
          browser and is ready immediately.
        </p>

        {loading ? (
          <div className="auth-status" role="status" aria-live="polite">
            <LoaderCircle className="animate-spin" aria-hidden="true" />
            Checking your session…
          </div>
        ) : null}

        {error ? (
          <div className="auth-error" role="alert">
            <strong>We could not finish that request.</strong>
            <span>{error}</span>
          </div>
        ) : null}

        {!configured ? (
          <div className="auth-config-note" role="note">
            <strong>Google sign-in is not configured on this build.</strong>
            <span>Use the clearly labelled local demo below; no account is created.</span>
          </div>
        ) : null}

        <div className="auth-actions">
          <button
            className="auth-google-button"
            type="button"
            disabled={!configured || loading}
            onClick={() => void onGoogleSignIn()}
          >
            {loading ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <LogIn aria-hidden="true" />}
            <span>{configured ? 'Continue with Google' : 'Google sign-in unavailable'}</span>
            <ArrowRight aria-hidden="true" />
          </button>

          <button
            className="auth-demo-button"
            type="button"
            disabled={loading}
            onClick={() => void onEnterDemo()}
          >
            Explore the local demo
            <ArrowRight aria-hidden="true" />
          </button>
        </div>

        <p className="auth-fine-print">
          Demo data stays on this device. Google mode uses your private hosted
          record and can be signed out at any time.
        </p>
      </div>
    </section>
  </main>
);

export default AuthScreen;
