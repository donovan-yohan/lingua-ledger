import {
  BarChart3,
  BookPlus,
  BookOpenText,
  Clock3,
  Compass,
  Languages,
  LibraryBig,
  LogOut,
  Mic2,
  Moon,
  NotebookPen,
  Search,
  Sparkles,
  Sun,
  Timer,
  UserRound,
  UsersRound,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import type { LedgerUser } from '../lib/auth';
import type { Language, LanguageId, Profile } from '../lib/types';

export type AppShellRoute =
  | 'today'
  | 'library'
  | 'discover'
  | 'collections'
  | 'journal'
  | 'community'
  | 'insights'
  | 'profile';

export type AppTheme = 'light' | 'dark';

export interface AppShellProps {
  currentRoute: AppShellRoute;
  user: LedgerUser;
  profile: Profile;
  languages: readonly Language[];
  selectedLanguage: 'all' | LanguageId;
  onLanguageChange: (language: 'all' | LanguageId) => void;
  mediaSearch: string;
  onMediaSearchChange: (query: string) => void;
  theme: AppTheme;
  onThemeToggle: () => void;
  onSignOut: () => void | Promise<void>;
  onNavigate: (route: AppShellRoute) => void;
  onQuickLog: () => void;
  onTimer: () => void;
  onVoiceLog: () => void;
  onAddMedia: () => void;
  onAddYouTube: () => void;
  children: ReactNode;
}

interface NavigationItem {
  id: AppShellRoute;
  label: string;
  icon: LucideIcon;
}

const navigation: readonly NavigationItem[] = [
  { id: 'today', label: 'Today', icon: Clock3 },
  { id: 'library', label: 'Library', icon: LibraryBig },
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'collections', label: 'Collections', icon: BookOpenText },
  { id: 'journal', label: 'Journal', icon: NotebookPen },
  { id: 'community', label: 'Community', icon: UsersRound },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
  { id: 'profile', label: 'Profile', icon: UserRound },
];

const initialsFor = (name: string): string => {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  return initials || 'LL';
};

const AppShell = ({
  currentRoute,
  user,
  profile,
  languages,
  selectedLanguage,
  onLanguageChange,
  mediaSearch,
  onMediaSearchChange,
  theme,
  onThemeToggle,
  onSignOut,
  onNavigate,
  onQuickLog,
  onTimer,
  onVoiceLog,
  onAddMedia,
  onAddYouTube,
  children,
}: AppShellProps) => {
  const activeLanguages = languages.filter((language) => language.active);
  const selected = selectedLanguage === 'all'
    ? undefined
    : activeLanguages.find((language) => language.id === selectedLanguage);
  const selectedValue = selected ? selected.id : 'all';
  const languageStyle = selected
    ? ({ '--language-color': selected.color } as CSSProperties)
    : undefined;
  const displayName = profile.displayName || user.name || 'Learner';
  const avatarUrl = profile.avatarUrl || user.avatarUrl;

  const renderNavigation = (className: string) => (
    <nav className={className} aria-label="Primary navigation">
      {navigation.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          className="app-nav-item"
          aria-current={currentRoute === id ? 'page' : undefined}
          onClick={() => onNavigate(id)}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );

  return (
    <div className="app-shell" data-theme={theme}>
      <a className="skip-link" href="#main-content">Skip to main content</a>

      <aside className="app-sidebar">
        <button
          type="button"
          className="brand-lockup app-brand"
          onClick={() => onNavigate('today')}
          aria-label="Lingua Ledger, go to Today"
        >
          <span className="brand-mark" aria-hidden="true"><Languages /></span>
          <span>
            <strong>Lingua Ledger</strong>
            <small>Every language. One living record.</small>
          </span>
        </button>

        {renderNavigation('app-navigation')}

        <div className="sidebar-note">
          <Sparkles aria-hidden="true" />
          <div>
            <strong>Keep the record honest.</strong>
            <p>One real session, thoughtfully shared across its languages.</p>
          </div>
        </div>
      </aside>

      <div className="app-workspace">
        <header className="app-topbar">
          <button
            type="button"
            className="mobile-brand-mark"
            onClick={() => onNavigate('today')}
            aria-label="Lingua Ledger, go to Today"
          >
            <Languages aria-hidden="true" />
          </button>

          <label className="global-search">
            <span className="sr-only">Search all media</span>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={mediaSearch}
              onChange={(event) => onMediaSearchChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') onNavigate('library');
              }}
              placeholder="Search your media…"
            />
            <kbd>Enter</kbd>
          </label>

          <label className="language-scope-control" style={languageStyle}>
            <span className="language-scope-dot" aria-hidden="true" />
            <span className="sr-only">Language scope</span>
            <select
              value={selectedValue}
              onChange={(event) => onLanguageChange(event.target.value as 'all' | LanguageId)}
              aria-label="Select language scope"
            >
              <option value="all">All languages</option>
              {activeLanguages.map((language) => (
                <option key={language.id} value={language.id}>
                  {language.name} · {language.level}
                </option>
              ))}
            </select>
          </label>

          <div className="topbar-actions">
            <button
              type="button"
              className="icon-button"
              onClick={onThemeToggle}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
            >
              {theme === 'light' ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
            </button>

            <div className="account-summary">
              <span className="account-avatar" aria-hidden="true">
                {avatarUrl ? <img src={avatarUrl} alt="" /> : initialsFor(displayName)}
              </span>
              <span className="account-copy">
                <strong>{displayName}</strong>
                <small>{user.isDemo ? 'Local demo' : user.email}</small>
              </span>
              {user.isDemo ? <span className="demo-badge">Demo</span> : null}
            </div>

            <button
              type="button"
              className="icon-button"
              onClick={() => void onSignOut()}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut aria-hidden="true" />
            </button>
          </div>
        </header>

        <section className="quick-action-bar" aria-label="Quick actions">
          <div>
            <strong>Capture the work while it is fresh.</strong>
            <span>{selected ? `Logging in ${selected.name}` : 'All languages are in scope'}</span>
          </div>
          <div
            className="quick-action-buttons"
            style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}
          >
            <button type="button" className="quick-action primary" onClick={onQuickLog}>
              <NotebookPen aria-hidden="true" />
              <span>Quick log</span>
            </button>
            <button type="button" className="quick-action" onClick={onTimer}>
              <Timer aria-hidden="true" />
              <span>Timer</span>
            </button>
            <button type="button" className="quick-action" onClick={onVoiceLog}>
              <Mic2 aria-hidden="true" />
              <span>Voice</span>
            </button>
            <button
              type="button"
              className="quick-action"
              onClick={onAddMedia}
              aria-label="Add media"
            >
              <BookPlus aria-hidden="true" />
              <span>Media</span>
            </button>
            <button type="button" className="quick-action youtube" onClick={onAddYouTube}>
              <Video aria-hidden="true" />
              <span>YouTube</span>
            </button>
          </div>
        </section>

        <main className="app-content" id="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>

      {renderNavigation('mobile-navigation')}
    </div>
  );
};

export default AppShell;
