import {
  type FormEvent,
  type MouseEvent,
  type ReactElement,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Loader2, Pause, Play, RotateCcw, Save, Timer as TimerIcon, X } from 'lucide-react';
import type {
  ActiveTimer,
  ActivityCategory,
  ActivityLog,
  AppState,
  LanguageId,
  MediaId,
  Visibility,
} from '../lib/types';
import { handleDialogKeyDown } from '../lib/dialog';

type TimerModalProps = {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onSetTimer: (timer: ActiveTimer | undefined) => void;
  onSave: (log: ActivityLog) => void;
};

type TimerErrorBag = Partial<
  Record<'action' | 'languages' | 'duration' | 'allocations' | 'save', string>
>;

type ReviewMode = 'running' | 'review';
type AllocationInput = Record<LanguageId, string>;

const CATEGORIES: ActivityCategory[] = [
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

const VISIBILITIES: Visibility[] = ['public', 'followers', 'private'];
const PRECISION = 1000;
const TOLERANCE = 0.001;
const TIMER_RUNNING_KEY = 'lingua-ledger:active-timer-running';

const toLocalDateTimeValue = (): string => {
  const now = new Date();
  const pad = (value: number): string => value.toString().padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}`;
};

const parseDateInput = (value: string): string | null => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

const round3 = (value: number): number => Number(value.toFixed(3));

const parsePositiveMinutes = (value: string): number | null => {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return Number(parsed.toFixed(3));
};

const buildEqualAllocation = (
  totalMinutes: number,
  languageIds: LanguageId[],
): AllocationInput => {
  const scaledTotal = Math.round(totalMinutes * PRECISION);
  if (!Number.isFinite(scaledTotal) || scaledTotal <= 0 || languageIds.length === 0) {
    return {};
  }
  const base = Math.floor(scaledTotal / languageIds.length);
  const remainder = scaledTotal % languageIds.length;
  const next: AllocationInput = {};
  languageIds.forEach((languageId, index) => {
    const value = (base + (index < remainder ? 1 : 0)) / PRECISION;
    next[languageId] = round3(value).toString();
  });
  return next;
};

const getAllocationRows = (
  languageIds: LanguageId[],
  allocations: AllocationInput,
): { languageId: LanguageId; minutes: number | null }[] =>
  languageIds.map((languageId) => {
    const raw = allocations[languageId]?.trim() ?? '';
    if (raw.length === 0) {
      return { languageId, minutes: null };
    }
    const parsed = Number.parseFloat(raw);
    return {
      languageId,
      minutes: Number.isFinite(parsed) ? parsed : null,
    };
  });

const formatDuration = (seconds: number): string => {
  const rounded = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(rounded / 60);
  const remaining = rounded % 60;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(
    2,
    '0',
  )}:${String(remaining).padStart(2, '0')}`;
};

const computeElapsedSeconds = (
  timer: ActiveTimer | undefined,
  isRunning: boolean,
  nowMs: number,
): number => {
  if (!timer) {
    return 0;
  }
  const base = Number(timer.accumulatedSeconds ?? 0);
  if (!isRunning) {
    return base;
  }
  const startedAtMs = Date.parse(timer.startedAt);
  if (!Number.isFinite(startedAtMs)) {
    return base;
  }
  return Math.max(0, base + (nowMs - startedAtMs) / 1000);
};

const runningStorageKey = (timerId: string | undefined): string =>
  `${TIMER_RUNNING_KEY}:${timerId ?? 'none'}`;

const readTimerRunning = (timerId: string | undefined): boolean => {
  if (!timerId) {
    return false;
  }
  try {
    return localStorage.getItem(runningStorageKey(timerId)) === '1';
  } catch {
    return false;
  }
};

const writeTimerRunning = (timerId: string | undefined, running: boolean): void => {
  if (!timerId) {
    return;
  }
  try {
    if (running) {
      localStorage.setItem(runningStorageKey(timerId), '1');
    } else {
      localStorage.removeItem(runningStorageKey(timerId));
    }
  } catch {
    return;
  }
};

const clearTimerRunningState = (): void => {
  const keyPrefix = `${TIMER_RUNNING_KEY}:`;
  try {
    Object.keys(localStorage).forEach((key) => {
      if (key.startsWith(keyPrefix)) {
        localStorage.removeItem(key);
      }
    });
  } catch {
    return;
  }
};

const TimerModal = ({
  open,
  state,
  onClose,
  onSetTimer,
  onSave,
}: TimerModalProps): ReactElement | null => {
  const dialogId = 'timer-modal-title';
  const dialogDescriptionId = 'timer-modal-description';
  const activeLanguages = useMemo(
    () => state.languages.filter((language) => language.active),
    [state.languages],
  );
  const mediaOptions = useMemo(
    () => state.media.slice().sort((left, right) => left.title.localeCompare(right.title)),
    [state.media],
  );

  const [mode, setMode] = useState<ReviewMode>('running');
  const [isRunning, setIsRunning] = useState(false);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [action, setAction] = useState('');
  const [category, setCategory] = useState<ActivityCategory>('reading');
  const [languageIds, setLanguageIds] = useState<LanguageId[]>([]);
  const [mediaId, setMediaId] = useState<MediaId | ''>('');
  const [dateInput, setDateInput] = useState(toLocalDateTimeValue());
  const [visibility, setVisibility] = useState<Visibility>('private');
  const [note, setNote] = useState('');
  const [allocationInputs, setAllocationInputs] = useState<AllocationInput>({});
  const [hasEditedAllocations, setHasEditedAllocations] = useState(false);
  const [durationMinutesInput, setDurationMinutesInput] = useState('');
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const actionInputRef = useRef<HTMLInputElement | null>(null);
  const initializedTimerKeyRef = useRef<string | null>(null);

  const timer = state.activeTimer;
  const elapsedSeconds = computeElapsedSeconds(timer, isRunning, tickNow);
  const elapsedLabel = formatDuration(elapsedSeconds);

  useEffect(() => {
    if (!open) {
      initializedTimerKeyRef.current = null;
      return;
    }

    const timerKey = timer?.id ?? 'new-timer';
    if (initializedTimerKeyRef.current === timerKey) return;
    initializedTimerKeyRef.current = timerKey;

    if (timer) {
      setAction(timer.action);
      setCategory(timer.category);
      setMediaId((timer.mediaId as MediaId | '') ?? '');
      setLanguageIds(timer.languageIds);
      setMode('running');
      setDateInput(toLocalDateTimeValue());
      setVisibility('private');
      setNote('');
      setAllocationInputs({});
      setDurationMinutesInput('');
      setHasEditedAllocations(false);
      setSaveError('');
      setIsRunning(readTimerRunning(timer.id));
      setTickNow(Date.now());
    } else {
      setAction('');
      setCategory('reading');
      setLanguageIds(activeLanguages.length > 0 ? [activeLanguages[0].id] : []);
      setMediaId('');
      setMode('running');
      setDateInput(toLocalDateTimeValue());
      setVisibility('private');
      setNote('');
      setAllocationInputs({});
      setDurationMinutesInput('');
      setHasEditedAllocations(false);
      setSaveError('');
      setIsRunning(false);
      clearTimerRunningState();
    }

    const focusHandle = window.setTimeout(() => actionInputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(focusHandle);
    };
  }, [open, activeLanguages, timer]);

  useEffect(() => {
    if (!open || mode !== 'running' || !isRunning || !timer) {
      return;
    }
    const tickHandle = window.setInterval(() => setTickNow(Date.now()), 250);
    return () => window.clearInterval(tickHandle);
  }, [open, mode, isRunning, timer]);

  useEffect(() => {
    if (mode !== 'review' || hasEditedAllocations) {
      return;
    }
    if (durationMinutesInput.length === 0 || languageIds.length === 0) {
      return;
    }
    const durationMinutes = parsePositiveMinutes(durationMinutesInput);
    if (durationMinutes === null) {
      return;
    }
    setAllocationInputs(buildEqualAllocation(durationMinutes, languageIds));
  }, [mode, hasEditedAllocations, durationMinutesInput, languageIds]);

  const allocationRows = useMemo(() => {
    return getAllocationRows(languageIds, allocationInputs);
  }, [languageIds, allocationInputs]);
  const allocationTotal = useMemo(
    () => round3(allocationRows.reduce((sum, row) => sum + (row.minutes ?? 0), 0)),
    [allocationRows],
  );
  const reviewedDuration = parsePositiveMinutes(durationMinutesInput);
  const allocationRemaining = useMemo(() => {
    if (reviewedDuration === null) {
      return null;
    }
    return round3(reviewedDuration - allocationTotal);
  }, [reviewedDuration, allocationTotal]);
  const allocationIsExact = allocationRemaining !== null && Math.abs(allocationRemaining) <= TOLERANCE;
  const allocationHasInvalid = allocationRows.some((row) => row.minutes === null || row.minutes < 0);
  const allocationHasNonPositive = allocationRows.some(
    (row) => row.minutes !== null && row.minutes <= 0,
  );

  const validation = useMemo((): TimerErrorBag => {
    const next: TimerErrorBag = {};

    if (action.trim().length === 0) {
      next.action = 'Action is required.';
    }
    if (languageIds.length === 0) {
      next.languages = 'Choose at least one language.';
    }

    if (mode === 'review') {
      if (reviewedDuration === null) {
        next.duration = 'Duration must be at least one minute.';
      } else if (reviewedDuration < 1) {
        next.duration = 'Duration must be at least one minute.';
      }

      if (allocationHasInvalid) {
        next.allocations = 'All allocation fields must be valid numbers.';
      } else if (allocationHasNonPositive) {
        next.allocations = 'Each selected language must receive a positive allocation.';
      } else if (!allocationIsExact) {
        next.allocations = `Allocation must exactly match reviewed duration (${reviewedDuration ?? 0} min). Remaining ${allocationRemaining?.toFixed(
          3,
        )} minute(s).`;
      }
    }

    if (saveError.length > 0) {
      next.save = saveError;
    }

    return next;
  }, [
    action,
    languageIds.length,
    mode,
    reviewedDuration,
    allocationHasInvalid,
    allocationHasNonPositive,
    allocationIsExact,
    allocationRemaining,
    saveError,
  ]);

  const canStart = action.trim().length > 0 && languageIds.length > 0;
  const canReviewSave =
    mode === 'review' &&
    Object.keys(validation).filter((key) => key !== 'save').length === 0 &&
    !isSaving;

  const startTimer = (): void => {
    if (!canStart) {
      return;
    }
    const nextTimer = {
      id: crypto.randomUUID(),
      startedAt: new Date().toISOString(),
      accumulatedSeconds: 0,
      action,
      category,
      languageIds,
      mediaId: mediaId || undefined,
    };
    onSetTimer(nextTimer);
    clearTimerRunningState();
    writeTimerRunning(nextTimer.id, true);
    setIsRunning(true);
    setSaveError('');
    setTickNow(Date.now());
  };

  const pauseTimer = (): void => {
    if (!timer) {
      return;
    }
    const elapsed = computeElapsedSeconds(timer, isRunning, Date.now());
    onSetTimer({
      ...timer,
      action,
      category,
      languageIds,
      mediaId: mediaId || undefined,
      accumulatedSeconds: round3(elapsed),
      startedAt: new Date().toISOString(),
    });
    setIsRunning(false);
    writeTimerRunning(timer.id, false);
  };

  const resumeTimer = (): void => {
    if (!timer) {
      return;
    }
    onSetTimer({
      ...timer,
      action,
      category,
      languageIds,
      mediaId: mediaId || undefined,
      startedAt: new Date().toISOString(),
    });
    setIsRunning(true);
    writeTimerRunning(timer.id, true);
  };

  const cancelTimer = (): void => {
    onSetTimer(undefined);
    clearTimerRunningState();
    setIsRunning(false);
    setMode('running');
    setSaveError('');
    setAllocationInputs({});
    setDurationMinutesInput('');
    setHasEditedAllocations(false);
  };

  const finishTimer = (): void => {
    if (!timer) {
      setSaveError('No active timer to finish.');
      return;
    }

    const elapsed = computeElapsedSeconds(timer, isRunning, Date.now());
    const elapsedMinutes = round3(elapsed / 60);
    if (elapsedMinutes < 1) {
      setSaveError('Timer must be at least 1 minute to finish.');
      return;
    }

    onSetTimer({
      ...timer,
      action,
      category,
      languageIds,
      mediaId: mediaId || undefined,
      accumulatedSeconds: round3(elapsed),
      startedAt: new Date().toISOString(),
    });

    setDurationMinutesInput(elapsedMinutes.toString());
    setAllocationInputs(buildEqualAllocation(elapsedMinutes, languageIds));
    setHasEditedAllocations(false);
    setMode('review');
    setSaveError('');
    setIsRunning(false);
    writeTimerRunning(timer.id, false);
  };

  const submitReview = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canReviewSave || !timer) {
      return;
    }
    const parsedMinutes = parsePositiveMinutes(durationMinutesInput);
    if (parsedMinutes === null || parsedMinutes < 1) {
      setSaveError('Duration must be at least one minute.');
      return;
    }
    const occurredAt = parseDateInput(dateInput);
    if (occurredAt === null) {
      setSaveError('Date and time must be valid.');
      return;
    }

    const rows = allocationRows.filter(
      (row): row is { languageId: LanguageId; minutes: number } =>
        row.minutes !== null && row.minutes > 0,
    );
    const allocationSum = rows.reduce((sum, row) => sum + row.minutes, 0);
    if (Math.abs(parsedMinutes - allocationSum) > TOLERANCE) {
      setSaveError('Allocation must exactly match the reviewed duration.');
      return;
    }

    setIsSaving(true);
    try {
      onSave({
        id: crypto.randomUUID(),
        profileId: state.currentProfileId,
        action,
        category,
        durationMinutes: round3(parsedMinutes),
        languageAllocations: rows.map((entry) => ({ languageId: entry.languageId, minutes: round3(entry.minutes) })),
        occurredAt,
        source: 'timer',
        mediaId: mediaId || undefined,
        note: note.trim() || undefined,
        tags: [category],
        visibility,
      });
      onSetTimer(undefined);
      clearTimerRunningState();
      setMode('running');
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const onBackdrop = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  const onToggleLanguage = (languageId: LanguageId): void => {
    setLanguageIds((previous) =>
      previous.includes(languageId)
        ? previous.filter((item) => item !== languageId)
        : [...previous, languageId],
    );
    setHasEditedAllocations(false);
  };

  const onAllocationChange = (languageId: LanguageId, text: string): void => {
    setAllocationInputs((previous) => ({
      ...previous,
      [languageId]: text,
    }));
    setHasEditedAllocations(true);
  };

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-3 backdrop-blur-sm sm:items-center"
      role="presentation"
      onMouseDown={onBackdrop}
      onKeyDown={(event) => handleDialogKeyDown(event, onClose)}
      tabIndex={-1}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogId}
        aria-describedby={dialogDescriptionId}
        className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full border border-slate-200 p-1 text-slate-500 hover:bg-slate-100"
          aria-label="Close timer modal"
        >
          <X className="h-4 w-4" />
        </button>

        <header className="pr-8">
          <h2 id={dialogId} className="text-2xl font-semibold text-slate-900">
            Timer
          </h2>
          <p id={dialogDescriptionId} className="mt-1 text-sm text-slate-600">
            Run a timer, pause/resume safely, and review allocations before saving.
          </p>
        </header>

        {mode === 'running' ? (
          <section className="mt-4 space-y-4">
            <article className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-sm text-slate-700">Elapsed</p>
              <p className="text-2xl font-semibold text-slate-900">{elapsedLabel}</p>
            </article>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1">
                <span className="text-sm font-medium text-slate-700">Action</span>
                <input
                  ref={actionInputRef}
                  value={action}
                  onChange={(event) => setAction(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  placeholder="What are you doing?"
                  aria-describedby={validation.action ? 'timer-action-error' : undefined}
                />
                {validation.action ? (
                  <p id="timer-action-error" className="text-sm text-rose-600" role="alert">
                    {validation.action}
                  </p>
                ) : null}
              </label>

              <label className="space-y-1">
                <span className="text-sm font-medium text-slate-700">Category</span>
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value as ActivityCategory)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {CATEGORIES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-700">Languages</legend>
              <div className="flex flex-wrap gap-2">
                {activeLanguages.map((language) => {
                  const checked = languageIds.includes(language.id);
                  return (
                    <label
                      key={language.id}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggleLanguage(language.id)}
                        aria-label={`Language ${language.name}`}
                      />
                      <span
                        className="rounded-full px-2 py-0.5 text-xs font-medium text-white"
                        style={{ backgroundColor: language.color }}
                      >
                        {language.name}
                      </span>
                    </label>
                  );
                })}
              </div>
              {validation.languages ? (
                <p className="mt-1 text-sm text-rose-600" role="alert">
                  {validation.languages}
                </p>
              ) : null}
            </fieldset>

            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Media (optional)</span>
              <select
                value={mediaId}
                onChange={(event) => setMediaId(event.target.value as MediaId | '')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="">None</option>
                {mediaOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>

            {validation.save ? (
              <p className="text-sm text-rose-600" role="alert">
                {validation.save}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {!timer ? (
                <button
                  type="button"
                  onClick={startTimer}
                  disabled={!canStart}
                  className="inline-flex items-center gap-2 rounded-lg border border-indigo-600 bg-indigo-600 px-3 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <TimerIcon className="h-4 w-4" />
                  Start
                </button>
              ) : isRunning ? (
                <>
                  <button
                    type="button"
                    onClick={pauseTimer}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm"
                  >
                    <Pause className="h-4 w-4" />
                    Pause
                  </button>
                  <button
                    type="button"
                    onClick={finishTimer}
                    className="inline-flex items-center gap-2 rounded-lg border border-emerald-700 px-3 py-2 text-sm"
                  >
                    <Save className="h-4 w-4" />
                    Finish &amp; review
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={resumeTimer}
                    className="inline-flex items-center gap-2 rounded-lg border border-indigo-600 bg-indigo-600 px-3 py-2 text-sm font-medium text-white"
                  >
                    <Play className="h-4 w-4" />
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={finishTimer}
                    className="inline-flex items-center gap-2 rounded-lg border border-emerald-700 px-3 py-2 text-sm"
                  >
                    <Save className="h-4 w-4" />
                    Finish &amp; review
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={cancelTimer}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-600 px-3 py-2 text-sm text-rose-700"
              >
                <RotateCcw className="h-4 w-4" />
                Cancel
              </button>
            </div>
          </section>
        ) : null}

        {mode === 'review' ? (
          <form onSubmit={submitReview} className="mt-4 space-y-4">
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              Timer finished. Confirm action, duration, and allocation split before saving.
            </p>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1">
                <span className="text-sm font-medium text-slate-700">Action</span>
                <input
                  value={action}
                  onChange={(event) => setAction(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  aria-describedby={validation.action ? 'timer-review-action-error' : undefined}
                />
                {validation.action ? (
                  <p id="timer-review-action-error" className="text-sm text-rose-600" role="alert">
                    {validation.action}
                  </p>
                ) : null}
              </label>

              <label className="space-y-1">
                <span className="text-sm font-medium text-slate-700">Reviewed minutes</span>
                <input
                  type="number"
                  min={1}
                  step={0.001}
                  value={durationMinutesInput}
                  onChange={(event) => {
                    setDurationMinutesInput(event.target.value);
                    setHasEditedAllocations(false);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  aria-describedby={validation.duration ? 'timer-review-duration-error' : undefined}
                />
                {validation.duration ? (
                  <p id="timer-review-duration-error" className="text-sm text-rose-600" role="alert">
                    {validation.duration}
                  </p>
                ) : null}
              </label>
            </div>

            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Datetime</span>
              <input
                type="datetime-local"
                value={dateInput}
                onChange={(event) => setDateInput(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1">
                <span className="text-sm font-medium text-slate-700">Visibility</span>
                <select
                  value={visibility}
                  onChange={(event) => setVisibility(event.target.value as Visibility)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {VISIBILITIES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-sm font-medium text-slate-700">Media</span>
                <select
                  value={mediaId}
                  onChange={(event) => setMediaId(event.target.value as MediaId | '')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="">None</option>
                  {mediaOptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-700">
                Language allocations (minutes)
              </legend>
              <div className="space-y-2">
                {allocationRows.map((row) => {
                  const language = state.languages.find((item) => item.id === row.languageId);
                  return (
                    <label key={row.languageId} className="flex items-center gap-3">
                      <span className="w-40 text-sm text-slate-700">
                        {language?.name ?? row.languageId}
                      </span>
                      <input
                        type="number"
                        min={0.001}
                        step={0.001}
                        value={allocationInputs[row.languageId] ?? ''}
                        onChange={(event) =>
                          onAllocationChange(row.languageId, event.target.value)
                        }
                        className="w-32 rounded-lg border border-slate-300 px-2 py-2"
                      />
                    </label>
                  );
                })}
              </div>
              <div className="mt-2 text-sm">
                <p className={allocationIsExact ? 'text-slate-600' : 'text-rose-600'}>
                  Remaining: {allocationRemaining?.toFixed(3) ?? '0.000'}
                </p>
              </div>
              {validation.allocations ? (
                <p className="mt-1 text-sm text-rose-600" role="alert">
                  {validation.allocations}
                </p>
              ) : null}
            </fieldset>

            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Note (optional)</span>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={3}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="What improved and what remains?"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setMode('running');
                  setSaveError('');
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                <RotateCcw className="h-4 w-4" />
                Back to timer
              </button>
              <button
                type="submit"
                disabled={!canReviewSave}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-700 bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Loader2 className="h-4 w-4" />
                {isSaving ? 'Saving...' : 'Save session'}
              </button>
            </div>
            {validation.save ? (
              <p className="text-sm text-rose-600" role="alert">
                {validation.save}
              </p>
            ) : null}
          </form>
        ) : null}
      </section>
    </div>
  );
};

export default TimerModal;
