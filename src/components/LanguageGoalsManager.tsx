import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Gauge,
  Languages as LanguagesIcon,
  Palette,
  Plus,
  ShieldAlert,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActivityCategory,
  AppState,
  Goal,
  GoalCadence,
  GoalId,
  GoalMetric,
  Language,
  LanguageId,
  LanguageLevel,
  Visibility,
} from '../lib/types';
import { LANGUAGE_CATALOG } from '../lib/languageCatalog';

export interface LanguageGoalsManagerProps {
  state: AppState;
  onAddLanguage: (language: Language) => void;
  onUpdateLanguage: (
    languageId: LanguageId,
    patch: Partial<Language>,
  ) => void;
  onCreateGoal: (goal: Goal) => void;
  onDeleteGoal: (goalId: GoalId) => void;
}

interface LanguageDraft {
  name: string;
  nativeName: string;
  code: string;
  color: string;
  level: LanguageLevel;
  goalMinutes: string;
}

interface GoalDraft {
  title: string;
  description: string;
  metric: GoalMetric;
  cadence: GoalCadence;
  target: string;
  languageIds: LanguageId[];
  category: '' | ActivityCategory;
  startsOn: string;
  endsOn: string;
  visibility: Visibility;
}

const LANGUAGE_LEVELS: readonly LanguageLevel[] = [
  'Unspecified',
  'A0',
  'A1',
  'A2',
  'B1',
  'B2',
  'C1',
  'C2',
  'Native',
];

const GOAL_METRICS: readonly GoalMetric[] = [
  'minutes',
  'sessions',
  'media-units',
  'completed-media',
  'manual',
];

const GOAL_CADENCES: readonly GoalCadence[] = [
  'one-time',
  'daily',
  'weekly',
  'monthly',
];

const ACTIVITY_CATEGORIES: readonly ActivityCategory[] = [
  'reading',
  'listening',
  'watching',
  'speaking',
  'writing',
  'vocabulary',
  'grammar',
  'lesson',
  'flashcards',
  'pronunciation',
  'other',
];

const VISIBILITIES: readonly Visibility[] = ['private', 'followers', 'public'];
const LANGUAGE_CODE_PATTERN = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const labelize = (value: string): string =>
  value
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const dateKeyAfter = (dateKey: string, days: number): string => {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return dateKey;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const todayDateKey = (): string => new Date().toISOString().slice(0, 10);

const cadenceDays = (cadence: GoalCadence): number => {
  if (cadence === 'daily') return 0;
  if (cadence === 'weekly') return 6;
  if (cadence === 'monthly') return 29;
  return 30;
};

const initialLanguageDraft = (): LanguageDraft => ({
  name: '',
  nativeName: '',
  code: '',
  color: '#0f766e',
  level: 'Unspecified',
  goalMinutes: '120',
});

const uniqueEntityId = (
  prefix: 'lang' | 'goal',
  source: string,
  existingIds: ReadonlySet<string>,
): string => {
  const slug = source
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'item';
  const base = `${prefix}-${slug}`;
  let candidate = base;
  let suffix = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
};

const initialGoalDraft = (
  firstLanguageId: LanguageId | undefined,
): GoalDraft => {
  const startsOn = todayDateKey();
  return {
    title: '',
    description: '',
    metric: 'minutes',
    cadence: 'weekly',
    target: '120',
    languageIds: firstLanguageId ? [firstLanguageId] : [],
    category: '',
    startsOn,
    endsOn: dateKeyAfter(startsOn, 6),
    visibility: 'private',
  };
};

const LanguageGoalsManager = ({
  state,
  onAddLanguage,
  onUpdateLanguage,
  onCreateGoal,
  onDeleteGoal,
}: LanguageGoalsManagerProps) => {
  const idPrefix = useId();
  const activeLanguages = useMemo(
    () => state.languages.filter((language) => language.active),
    [state.languages],
  );
  const activeLanguageIds = useMemo(
    () => new Set(activeLanguages.map((language) => language.id)),
    [activeLanguages],
  );
  const currentGoals = useMemo(
    () =>
      state.goals.filter(
        (goal) =>
          goal.profileId === state.currentProfileId && goal.status === 'active',
      ),
    [state.currentProfileId, state.goals],
  );
  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );

  const [languageDraft, setLanguageDraft] = useState<LanguageDraft>(
    initialLanguageDraft,
  );
  const [languageSearch, setLanguageSearch] = useState('');
  const [languageError, setLanguageError] = useState('');
  const [languageStatus, setLanguageStatus] = useState('');
  const [languageTargetDrafts, setLanguageTargetDrafts] = useState<
    Record<LanguageId, string>
  >({});
  const [goalDraft, setGoalDraft] = useState<GoalDraft>(() =>
    initialGoalDraft(activeLanguages[0]?.id),
  );
  const [goalError, setGoalError] = useState('');
  const [goalStatus, setGoalStatus] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<GoalId | null>(null);

  const addLanguage = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const name = languageDraft.name.trim();
    const nativeName = languageDraft.nativeName.trim();
    const code = languageDraft.code.trim().toLowerCase();
    const goalMinutes = Number(languageDraft.goalMinutes);

    if (!name || !nativeName || !code) {
      setLanguageError('Name, native name, and language code are required.');
      return;
    }
    if (!LANGUAGE_CODE_PATTERN.test(code)) {
      setLanguageError('Use a valid BCP-47-style code, such as de or pt-BR.');
      return;
    }
    if (
      state.languages.some(
        (language) => language.code.toLowerCase() === code.toLowerCase(),
      )
    ) {
      setLanguageError(`Language code ${code} already exists.`);
      return;
    }
    if (
      state.languages.some(
        (language) => language.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      setLanguageError(`Language name ${name} already exists.`);
      return;
    }
    if (!Number.isFinite(goalMinutes) || goalMinutes <= 0) {
      setLanguageError('Weekly target must be a positive number of minutes.');
      return;
    }

    const existingIds = new Set(state.languages.map((language) => language.id));
    const language: Language = {
      id: uniqueEntityId('lang', code, existingIds),
      code,
      name,
      nativeName,
      flag: '',
      color: languageDraft.color,
      level: languageDraft.level,
      goalMinutes: Math.round(goalMinutes),
      active: true,
    };
    onAddLanguage(language);
    setLanguageDraft(initialLanguageDraft());
    setLanguageError('');
    setLanguageStatus(`${name} was added as an active language.`);
  };

  const availableCatalog = useMemo(() => {
    const existingCodes = new Set(state.languages.map((language) => language.code.toLowerCase()));
    const query = languageSearch.trim().toLocaleLowerCase();
    return LANGUAGE_CATALOG.filter((entry) => {
      if (existingCodes.has(entry.code.toLowerCase())) return false;
      if (!query) return true;
      return `${entry.name} ${entry.nativeName} ${entry.code}`.toLocaleLowerCase().includes(query);
    });
  }, [languageSearch, state.languages]);

  const chooseCatalogLanguage = (code: string): void => {
    const entry = LANGUAGE_CATALOG.find((candidate) => candidate.code === code);
    if (!entry) return;
    setLanguageDraft((current) => ({
      ...current,
      code: entry.code,
      name: entry.name,
      nativeName: entry.nativeName,
    }));
    setLanguageSearch(`${entry.name} — ${entry.nativeName}`);
    setLanguageError('');
  };

  const setLanguageActive = (language: Language, active: boolean): void => {
    if (!active && language.active && activeLanguages.length === 1) {
      setLanguageStatus('Keep at least one language active.');
      return;
    }
    onUpdateLanguage(language.id, { active });
    setLanguageStatus(`${language.name} is now ${active ? 'active' : 'paused'}.`);
  };

  const updateGoalCadence = (cadence: GoalCadence): void => {
    setGoalDraft((current) => ({
      ...current,
      cadence,
      endsOn: dateKeyAfter(current.startsOn, cadenceDays(cadence)),
    }));
  };

  const updateGoalStart = (startsOn: string): void => {
    setGoalDraft((current) => ({
      ...current,
      startsOn,
      endsOn:
        current.endsOn < startsOn
          ? dateKeyAfter(startsOn, cadenceDays(current.cadence))
          : current.endsOn,
    }));
  };

  const toggleGoalLanguage = (languageId: LanguageId): void => {
    setGoalDraft((current) => ({
      ...current,
      languageIds: current.languageIds.includes(languageId)
        ? current.languageIds.filter((id) => id !== languageId)
        : [...current.languageIds, languageId],
    }));
  };

  const createGoal = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const title = goalDraft.title.trim();
    const description = goalDraft.description.trim();
    const target = Number(goalDraft.target);
    const selectedLanguageIds = goalDraft.languageIds.filter((languageId) =>
      activeLanguageIds.has(languageId),
    );

    if (!title || !description) {
      setGoalError('Goal title and description are required.');
      return;
    }
    if (!Number.isFinite(target) || target <= 0) {
      setGoalError('Goal target must be a positive number.');
      return;
    }
    if (selectedLanguageIds.length === 0) {
      setGoalError('Choose at least one active language for this goal.');
      return;
    }
    if (
      !DATE_KEY_PATTERN.test(goalDraft.startsOn) ||
      !DATE_KEY_PATTERN.test(goalDraft.endsOn) ||
      !Number.isFinite(new Date(`${goalDraft.startsOn}T00:00:00.000Z`).getTime()) ||
      !Number.isFinite(new Date(`${goalDraft.endsOn}T00:00:00.000Z`).getTime())
    ) {
      setGoalError('Choose valid start and end dates.');
      return;
    }
    if (goalDraft.endsOn < goalDraft.startsOn) {
      setGoalError('Goal end date cannot be before its start date.');
      return;
    }

    const existingIds = new Set(state.goals.map((goal) => goal.id));
    const goal: Goal = {
      id: uniqueEntityId('goal', title, existingIds),
      profileId: state.currentProfileId,
      title,
      description,
      languageIds: selectedLanguageIds,
      metric: goalDraft.metric,
      target,
      manualProgress: goalDraft.metric === 'manual' ? 0 : undefined,
      cadence: goalDraft.cadence,
      category: goalDraft.category || undefined,
      startsAt: `${goalDraft.startsOn}T00:00:00.000Z`,
      endsAt: `${goalDraft.endsOn}T23:59:59.999Z`,
      status: 'active',
      visibility: goalDraft.visibility,
      participantProfileIds: [state.currentProfileId],
    };
    onCreateGoal(goal);
    setGoalDraft(initialGoalDraft(activeLanguages[0]?.id));
    setGoalError('');
    setGoalStatus(`${title} was created.`);
  };

  const deleteGoal = (goal: Goal): void => {
    onDeleteGoal(goal.id);
    setPendingDeleteId(null);
    setGoalStatus(`${goal.title} was deleted.`);
  };

  return (
    <div className="space-y-5" aria-label="Languages and goals manager">
      <section className="card" aria-labelledby={`${idPrefix}-languages-title`}>
        <div className="card-header">
          <div>
            <p className="eyebrow">
              <LanguagesIcon size={16} aria-hidden="true" /> Unlimited languages
            </p>
            <h2 id={`${idPrefix}-languages-title`}>Tracked languages</h2>
            <p>
              Every language keeps its own color, level, active status, and weekly
              minute target.
            </p>
          </div>
          <span className="chip">
            {activeLanguages.length} active · {state.languages.length} total
          </span>
        </div>

        {state.languages.length === 0 ? (
          <div className="empty-state compact-empty-state">
            <LanguagesIcon aria-hidden="true" />
            <h3>No languages yet</h3>
            <p>Choose your first language below. You can add as many as you study.</p>
          </div>
        ) : null}
        <div className="space-y-2">
          {state.languages.map((language) => {
            const cannotDeactivate = language.active && activeLanguages.length === 1;
            return (
              <article
                key={language.id}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3"
              >
                <div className="card-header">
                  <div className="flex items-center gap-3">
                    <span
                      className="language-dot"
                      style={{ backgroundColor: language.color }}
                      aria-hidden="true"
                    />
                    <div>
                      <h3>{language.name}</h3>
                      <p>
                        {language.nativeName} · {language.code}
                      </p>
                    </div>
                  </div>
                  <label className="choice-card">
                    <input
                      type="checkbox"
                      checked={language.active}
                      disabled={cannotDeactivate}
                      onChange={(event) =>
                        setLanguageActive(language, event.target.checked)
                      }
                      aria-label={`Active ${language.name}`}
                    />
                    <span>
                      <strong>{language.active ? 'Active' : 'Paused'}</strong>
                      <small>
                        {cannotDeactivate
                          ? 'At least one language must remain active.'
                          : 'Include this language in logging and goals.'}
                      </small>
                    </span>
                  </label>
                </div>

                <div className="form-grid">
                  <label>
                    <span>Level for {language.name}</span>
                    <select
                      value={language.level}
                      onChange={(event) =>
                        onUpdateLanguage(language.id, {
                          level: event.target.value as LanguageLevel,
                        })
                      }
                      aria-label={`Level for ${language.name}`}
                    >
                      {LANGUAGE_LEVELS.map((level) => (
                        <option key={level} value={level}>
                          {level}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Weekly target for {language.name}</span>
                    <span className="input-prefix-row">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={
                          languageTargetDrafts[language.id] ??
                          String(language.goalMinutes)
                        }
                        onChange={(event) => {
                          const rawValue = event.target.value;
                          setLanguageTargetDrafts((current) => ({
                            ...current,
                            [language.id]: rawValue,
                          }));
                          if (rawValue.trim() === '') return;

                          const value = Number(rawValue);
                          if (Number.isFinite(value) && value >= 0) {
                            onUpdateLanguage(language.id, {
                              goalMinutes: Math.round(value),
                            });
                          }
                        }}
                        onBlur={() =>
                          setLanguageTargetDrafts((current) => {
                            const next = { ...current };
                            delete next[language.id];
                            return next;
                          })
                        }
                        aria-label={`Weekly target for ${language.name}`}
                      />
                      <span>minutes</span>
                    </span>
                  </label>
                  <label>
                    <span>Color for {language.name}</span>
                    <span className="input-prefix-row">
                      <Palette size={17} aria-hidden="true" />
                      <input
                        type="color"
                        value={language.color}
                        onChange={(event) =>
                          onUpdateLanguage(language.id, { color: event.target.value })
                        }
                        aria-label={`Color for ${language.name}`}
                      />
                      <span>{language.color}</span>
                    </span>
                  </label>
                </div>
              </article>
            );
          })}
        </div>

        {languageStatus ? (
          <p className="field-help" role="status" aria-live="polite">
            {languageStatus}
          </p>
        ) : null}
      </section>

      <section className="card" aria-labelledby={`${idPrefix}-add-language-title`}>
        <div className="card-header">
          <div>
            <h2 id={`${idPrefix}-add-language-title`}>Add another language</h2>
            <p>Search the catalog or enter any language with a BCP-47-style code.</p>
          </div>
          <Plus aria-hidden="true" />
        </div>
        <form
          className="form-stack"
          onSubmit={addLanguage}
          aria-describedby={languageError ? `${idPrefix}-language-error` : undefined}
        >
          <label>
            <span>Find a language</span>
            <input
              type="search"
              value={languageSearch}
              placeholder="Search by name, native name, or code"
              onChange={(event) => setLanguageSearch(event.target.value)}
              aria-controls={`${idPrefix}-language-results`}
            />
          </label>
          {languageSearch.trim() ? (
            <div id={`${idPrefix}-language-results`} className="language-catalog-results" aria-label="Language search results">
              {availableCatalog.slice(0, 8).map((entry) => (
                <button
                  className="language-catalog-option"
                  key={entry.code}
                  type="button"
                  onClick={() => chooseCatalogLanguage(entry.code)}
                >
                  <strong>{entry.name}</strong>
                  <span>{entry.nativeName}</span>
                  <small>{entry.code}</small>
                </button>
              ))}
              {availableCatalog.length === 0 ? <p className="field-help">No unused catalog matches. Enter a custom language below.</p> : null}
            </div>
          ) : null}
          <div className="form-grid">
            <label>
              <span>Language name</span>
              <input
                value={languageDraft.name}
                onChange={(event) =>
                  setLanguageDraft((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                required
              />
            </label>
            <label>
              <span>Native name</span>
              <input
                value={languageDraft.nativeName}
                onChange={(event) =>
                  setLanguageDraft((current) => ({
                    ...current,
                    nativeName: event.target.value,
                  }))
                }
                required
              />
            </label>
            <label>
              <span>Language code</span>
              <input
                value={languageDraft.code}
                onChange={(event) =>
                  setLanguageDraft((current) => ({
                    ...current,
                    code: event.target.value,
                  }))
                }
                placeholder="e.g. de or pt-BR"
                required
              />
            </label>
            <label>
              <span>Language color</span>
              <input
                type="color"
                value={languageDraft.color}
                onChange={(event) =>
                  setLanguageDraft((current) => ({
                    ...current,
                    color: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              <span>Starting level</span>
              <select
                value={languageDraft.level}
                onChange={(event) =>
                  setLanguageDraft((current) => ({
                    ...current,
                    level: event.target.value as LanguageLevel,
                  }))
                }
              >
                {LANGUAGE_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Weekly target (minutes)</span>
              <input
                type="number"
                min={1}
                step={1}
                value={languageDraft.goalMinutes}
                onChange={(event) =>
                  setLanguageDraft((current) => ({
                    ...current,
                    goalMinutes: event.target.value,
                  }))
                }
                required
              />
            </label>
          </div>
          {languageError ? (
            <p id={`${idPrefix}-language-error`} className="form-error" role="alert">
              {languageError}
            </p>
          ) : null}
          <div className="form-actions">
            <button type="submit" className="button button-primary">
              <Plus size={17} aria-hidden="true" /> Add language
            </button>
          </div>
        </form>
      </section>

      <section className="card" aria-labelledby={`${idPrefix}-goals-title`}>
        <div className="card-header">
          <div>
            <p className="eyebrow">
              <Target size={16} aria-hidden="true" /> Shared or language-specific
            </p>
            <h2 id={`${idPrefix}-goals-title`}>Active goals</h2>
            <p>Create one target across one language or several at once.</p>
          </div>
          <span className="chip">{currentGoals.length} active</span>
        </div>

        {currentGoals.length === 0 ? (
          <div className="empty-state compact-empty-state">
            <Target aria-hidden="true" />
            <h3>No active goals</h3>
            <p>Create one below when a target would make the next step clearer.</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {currentGoals.map((goal) => (
              <li key={goal.id}>
                <article className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="card-header">
                    <div>
                      <p className="eyebrow">
                        {labelize(goal.metric)} · {labelize(goal.cadence)}
                      </p>
                      <h3>{goal.title}</h3>
                      <p>{goal.description}</p>
                    </div>
                    <strong>
                      {goal.target} {labelize(goal.metric)}
                    </strong>
                  </div>
                  <div className="chip-row" aria-label={`${goal.title} languages`}>
                    {goal.languageIds.map((languageId) => {
                      const language = languageById.get(languageId);
                      if (!language) return null;
                      return (
                        <span
                          key={language.id}
                          className="chip"
                          style={{
                            borderColor: language.color,
                            backgroundColor: `${language.color}14`,
                          }}
                        >
                          {language.name}
                        </span>
                      );
                    })}
                  </div>
                  <p className="field-help">
                    <CalendarDays size={15} aria-hidden="true" />{' '}
                    {goal.startsAt.slice(0, 10)} through {goal.endsAt.slice(0, 10)} ·{' '}
                    {goal.visibility}
                    {goal.category ? ` · ${labelize(goal.category)}` : ''}
                  </p>

                  {pendingDeleteId === goal.id ? (
                    <div
                      className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"
                      role="alert"
                    >
                      <div className="flex items-start gap-2">
                        <ShieldAlert aria-hidden="true" />
                        <p>
                          Delete “{goal.title}”? This removes the goal from this
                          workspace and cannot be undone.
                        </p>
                      </div>
                      <div className="button-row">
                        <button
                          type="button"
                          className="inline-flex items-center gap-2 rounded-lg border border-rose-600 px-3 py-2 text-sm text-rose-700"
                          onClick={() => deleteGoal(goal)}
                        >
                          <Trash2 size={16} aria-hidden="true" /> Confirm delete{' '}
                          {goal.title}
                        </button>
                        <button
                          type="button"
                          className="button button-quiet"
                          onClick={() => setPendingDeleteId(null)}
                        >
                          <X size={16} aria-hidden="true" /> Keep goal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="inline-flex items-center gap-2 rounded-lg border border-rose-600 px-3 py-2 text-sm text-rose-700"
                      onClick={() => setPendingDeleteId(goal.id)}
                      aria-label={`Delete ${goal.title}`}
                    >
                      <Trash2 size={16} aria-hidden="true" /> Delete goal
                    </button>
                  )}
                </article>
              </li>
            ))}
          </ul>
        )}

        {goalStatus ? (
          <p className="field-help" role="status" aria-live="polite">
            <CheckCircle2 size={15} aria-hidden="true" /> {goalStatus}
          </p>
        ) : null}
      </section>

      <section className="card" aria-labelledby={`${idPrefix}-create-goal-title`}>
        <div className="card-header">
          <div>
            <h2 id={`${idPrefix}-create-goal-title`}>Create a goal</h2>
            <p>Dates and language allocations stay explicit.</p>
          </div>
          <Gauge aria-hidden="true" />
        </div>
        <form
          className="form-stack"
          onSubmit={createGoal}
          aria-describedby={goalError ? `${idPrefix}-goal-error` : undefined}
        >
          <div className="form-grid">
            <label>
              <span>Goal title</span>
              <input
                value={goalDraft.title}
                onChange={(event) =>
                  setGoalDraft((current) => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
                required
              />
            </label>
            <label>
              <span>Goal target</span>
              <input
                type="number"
                min={0.001}
                step={0.001}
                value={goalDraft.target}
                onChange={(event) =>
                  setGoalDraft((current) => ({
                    ...current,
                    target: event.target.value,
                  }))
                }
                required
              />
            </label>
          </div>
          <label>
            <span>Goal description</span>
            <textarea
              value={goalDraft.description}
              onChange={(event) =>
                setGoalDraft((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
              rows={3}
              required
            />
          </label>
          <div className="form-grid">
            <label>
              <span>Goal metric</span>
              <select
                value={goalDraft.metric}
                onChange={(event) =>
                  setGoalDraft((current) => ({
                    ...current,
                    metric: event.target.value as GoalMetric,
                  }))
                }
              >
                {GOAL_METRICS.map((metric) => (
                  <option key={metric} value={metric}>
                    {labelize(metric)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Goal cadence</span>
              <select
                value={goalDraft.cadence}
                onChange={(event) =>
                  updateGoalCadence(event.target.value as GoalCadence)
                }
              >
                {GOAL_CADENCES.map((cadence) => (
                  <option key={cadence} value={cadence}>
                    {labelize(cadence)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Activity category (optional)</span>
              <select
                value={goalDraft.category}
                onChange={(event) =>
                  setGoalDraft((current) => ({
                    ...current,
                    category: event.target.value as '' | ActivityCategory,
                  }))
                }
              >
                <option value="">Any activity</option>
                {ACTIVITY_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {labelize(category)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Goal visibility</span>
              <select
                value={goalDraft.visibility}
                onChange={(event) =>
                  setGoalDraft((current) => ({
                    ...current,
                    visibility: event.target.value as Visibility,
                  }))
                }
              >
                {VISIBILITIES.map((visibility) => (
                  <option key={visibility} value={visibility}>
                    {labelize(visibility)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Start date</span>
              <input
                type="date"
                value={goalDraft.startsOn}
                onChange={(event) => updateGoalStart(event.target.value)}
                required
              />
            </label>
            <label>
              <span>End date</span>
              <input
                type="date"
                value={goalDraft.endsOn}
                onChange={(event) =>
                  setGoalDraft((current) => ({
                    ...current,
                    endsOn: event.target.value,
                  }))
                }
                required
              />
            </label>
          </div>

          <fieldset>
            <legend>Goal languages</legend>
            <div className="choice-grid">
              {activeLanguages.map((language) => (
                <label key={language.id} className="choice-card">
                  <input
                    type="checkbox"
                    checked={goalDraft.languageIds.includes(language.id)}
                    onChange={() => toggleGoalLanguage(language.id)}
                    aria-label={`Goal language ${language.name}`}
                  />
                  <span
                    className="language-dot"
                    style={{ backgroundColor: language.color }}
                    aria-hidden="true"
                  />
                  <span>
                    <strong>{language.name}</strong>
                    <small>{language.level}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {goalError ? (
            <p id={`${idPrefix}-goal-error`} className="form-error" role="alert">
              {goalError}
            </p>
          ) : null}
          <div className="form-actions">
            <button type="submit" className="button button-primary">
              <Plus size={17} aria-hidden="true" /> Create goal
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};

export default LanguageGoalsManager;
