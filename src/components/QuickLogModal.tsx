import {
  type FormEvent,
  type MouseEvent,
  type ReactElement,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AlertCircle, CalendarDays, Clock3, Languages, Loader2, Mic, Save, X } from 'lucide-react';
import type {
  ActivityCategory,
  ActivityLog,
  AppState,
  LanguageId,
  MediaId,
  Visibility,
} from '../lib/types';
import { handleDialogKeyDown } from '../lib/dialog';

type QuickLogModalProps = {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onSave: (log: ActivityLog) => void;
};

type QuickLogErrorBag = Partial<
  Record<
    'action' | 'duration' | 'languages' | 'allocations' | 'date',
    string
  >
>;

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

const toLocalDateTimeValue = (): string => {
  const now = new Date();
  const pad = (value: number): string => value.toString().padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}`;
};

const parseDateInput = (value: string): string | null => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
};

const parsePositiveMinutes = (value: string): number | null => {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return Number(parsed.toFixed(3));
};

const round3 = (value: number): number => Number(value.toFixed(3));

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

const parseAllocationRows = (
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

const QuickLogModal = ({
  open,
  state,
  onClose,
  onSave,
}: QuickLogModalProps): ReactElement | null => {
  const dialogId = 'quick-log-modal-title';
  const dialogDescriptionId = 'quick-log-modal-description';
  const dateDescriptionId = 'quick-log-date-help';
  const activeLanguages = useMemo(
    () => state.languages.filter((language) => language.active),
    [state.languages],
  );
  const mediaOptions = useMemo(
    () => state.media.slice().sort((left, right) => left.title.localeCompare(right.title)),
    [state.media],
  );

  const [action, setAction] = useState('');
  const [category, setCategory] = useState<ActivityCategory>('reading');
  const [durationMinutesInput, setDurationMinutesInput] = useState('');
  const [languageIds, setLanguageIds] = useState<LanguageId[]>([]);
  const [mediaId, setMediaId] = useState<MediaId | ''>('');
  const [note, setNote] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('private');
  const [dateInput, setDateInput] = useState(toLocalDateTimeValue());
  const [allocations, setAllocations] = useState<AllocationInput>({});
  const [hasEditedAllocations, setHasEditedAllocations] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const actionInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const initialLanguages = activeLanguages.length > 0 ? [activeLanguages[0].id] : [];
    setAction('');
    setCategory('reading');
    setDurationMinutesInput('');
    setLanguageIds(initialLanguages);
    setMediaId('');
    setNote('');
    setVisibility('private');
    setDateInput(toLocalDateTimeValue());
    setAllocations({});
    setHasEditedAllocations(false);
    setIsSaving(false);

    const focusHandle = window.setTimeout(() => actionInputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(focusHandle);
    };
  }, [open, activeLanguages]);

  const totalMinutes = parsePositiveMinutes(durationMinutesInput);
  const allocationRows = useMemo(
    () => parseAllocationRows(languageIds, allocations),
    [allocations, languageIds],
  );
  const allocationTotal = useMemo(
    () => round3(allocationRows.reduce((sum, row) => sum + (row.minutes ?? 0), 0)),
    [allocationRows],
  );
  const allocationRemaining = useMemo(() => {
    if (totalMinutes === null) {
      return null;
    }
    return round3(totalMinutes - allocationTotal);
  }, [totalMinutes, allocationTotal]);
  const allocationIsExact = allocationRemaining !== null && Math.abs(allocationRemaining) <= TOLERANCE;
  const allocationHasInvalid = allocationRows.some((row) => row.minutes === null || row.minutes < 0);
  const allocationHasNonPositive = allocationRows.some(
    (row) => row.minutes !== null && row.minutes <= 0,
  );

  useEffect(() => {
    if (!open || hasEditedAllocations || totalMinutes === null || languageIds.length === 0) {
      return;
    }
    setAllocations(buildEqualAllocation(totalMinutes, languageIds));
  }, [open, hasEditedAllocations, totalMinutes, languageIds]);

  const errors = useMemo((): QuickLogErrorBag => {
    const next: QuickLogErrorBag = {};

    if (action.trim().length === 0) {
      next.action = 'Action is required.';
    }

    if (totalMinutes === null) {
      next.duration = 'Duration must be a positive number.';
    }

    if (languageIds.length === 0) {
      next.languages = 'Choose at least one language.';
    }

    if (allocationHasInvalid) {
      next.allocations = 'All allocation fields must be valid non-negative numbers.';
    } else if (allocationHasNonPositive) {
      next.allocations = 'Each selected language must receive a positive allocation.';
    } else if (!allocationIsExact) {
      next.allocations = `Allocation total must match duration (${totalMinutes ?? 0} minutes). Remaining: ${
        allocationRemaining?.toFixed(3) ?? '0.000'
      }.`;
    }

    if (parseDateInput(dateInput) === null) {
      next.date = 'Date and time must be valid.';
    }

    return next;
  }, [
    action,
    totalMinutes,
    languageIds.length,
    allocationHasInvalid,
    allocationHasNonPositive,
    allocationIsExact,
    allocationRemaining,
    dateInput,
  ]);

  const canSubmit = Object.keys(errors).length === 0;

  const onBackdrop = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  const onToggleLanguage = (languageId: LanguageId): void => {
    setLanguageIds((previous) =>
      previous.includes(languageId)
        ? previous.filter((value) => value !== languageId)
        : [...previous, languageId],
    );
    setHasEditedAllocations(false);
  };

  const onAllocationChange = (languageId: LanguageId, value: string): void => {
    setAllocations((previous) => ({
      ...previous,
      [languageId]: value,
    }));
    setHasEditedAllocations(true);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canSubmit || isSaving) {
      return;
    }
    const occurredAt = parseDateInput(dateInput);
    if (occurredAt === null) {
      return;
    }

    const allocationValues = allocationRows.filter(
      (entry): entry is { languageId: LanguageId; minutes: number } =>
        entry.minutes !== null && entry.minutes > 0,
    );

    setIsSaving(true);
    try {
      onSave({
        id: crypto.randomUUID(),
        profileId: state.currentProfileId,
        action: action.trim(),
        category,
        durationMinutes: totalMinutes ?? 0,
        languageAllocations: allocationValues.map((entry) => ({
          languageId: entry.languageId,
          minutes: round3(entry.minutes),
        })),
        occurredAt,
        source: 'manual',
        mediaId: mediaId || undefined,
        note: note.trim() || undefined,
        tags: [category],
        visibility,
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-3 backdrop-blur-sm sm:items-center"
      role="presentation"
      tabIndex={-1}
      onMouseDown={onBackdrop}
      onKeyDown={(event) => handleDialogKeyDown(event, onClose)}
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
          aria-label="Close quick log modal"
        >
          <X className="h-4 w-4" />
        </button>

        <header className="pr-8">
          <h2 id={dialogId} className="text-2xl font-semibold text-slate-900">
            Quick log
          </h2>
          <p id={dialogDescriptionId} className="mt-1 text-sm text-slate-600">
            Log one or more languages with explicit allocation totals.
          </p>
        </header>

        <form onSubmit={onSubmit} className="mt-4 space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">
                <Clock3 className="mr-1 inline h-3.5 w-3.5" />
                Action
              </span>
              <input
                ref={actionInputRef}
                value={action}
                onChange={(event) => setAction(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="What did you do?"
                aria-describedby={errors.action ? 'quick-log-action-error' : undefined}
              />
              {errors.action ? (
                <p id="quick-log-action-error" className="text-sm text-rose-600" role="alert">
                  {errors.action}
                </p>
              ) : null}
            </label>

            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">
                <AlertCircle className="mr-1 inline h-3.5 w-3.5" />
                Category
              </span>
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

          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Total minutes</span>
              <input
                type="number"
                min={0.001}
                step={0.001}
                value={durationMinutesInput}
                onChange={(event) => {
                  setDurationMinutesInput(event.target.value);
                  setHasEditedAllocations(false);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="e.g. 25"
                aria-describedby={errors.duration ? 'quick-log-duration-error' : undefined}
              />
              {errors.duration ? (
                <p id="quick-log-duration-error" className="text-sm text-rose-600" role="alert">
                  {errors.duration}
                </p>
              ) : null}
            </label>

            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">
                <CalendarDays className="mr-1 inline h-3.5 w-3.5" />
                Occurred at
              </span>
              <input
                type="datetime-local"
                value={dateInput}
                onChange={(event) => setDateInput(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                aria-describedby={`${dateDescriptionId} ${errors.date ? 'quick-log-date-error' : ''}`}
              />
              <p id={dateDescriptionId} className="text-xs text-slate-500">
                Stored as an ISO timestamp with timezone.
              </p>
              {errors.date ? (
                <p id="quick-log-date-error" className="text-sm text-rose-600" role="alert">
                  {errors.date}
                </p>
              ) : null}
            </label>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">
              <Languages className="mr-1 inline h-3.5 w-3.5" />
              Languages (active only)
            </legend>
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
            {errors.languages ? (
              <p className="mt-1 text-sm text-rose-600" role="alert">
                {errors.languages}
              </p>
            ) : null}
            <p className={`mt-2 text-xs ${allocationIsExact ? 'text-slate-500' : 'text-rose-600'}`}>
              {allocationRemaining === null
                ? 'Set total minutes to show remaining allocation.'
                : `Remaining: ${allocationRemaining.toFixed(3)} minutes`}
            </p>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">
              Language allocations (minutes)
            </legend>
            {languageIds.length === 0 ? (
              <p className="text-sm text-slate-500">Choose at least one language first.</p>
            ) : (
              <div className="space-y-2">
                {languageIds.map((languageId) => {
                  const language = state.languages.find((item) => item.id === languageId);
                  return (
                    <label key={languageId} className="flex items-center gap-3">
                      <span className="w-40 text-sm text-slate-700">
                        {language?.name ?? languageId}
                      </span>
                      <input
                        type="number"
                        min={0.001}
                        step={0.001}
                        value={allocations[languageId] ?? ''}
                        onChange={(event) => onAllocationChange(languageId, event.target.value)}
                        className="w-28 rounded-lg border border-slate-300 px-2 py-2"
                        aria-label={`Minutes for ${language?.name ?? languageId}`}
                      />
                    </label>
                  );
                })}
              </div>
            )}
            {errors.allocations ? (
              <p id="quick-log-allocation-error" className="mt-2 text-sm text-rose-600" role="alert">
                {errors.allocations}
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => {
                if (totalMinutes === null) {
                  return;
                }
                setAllocations(buildEqualAllocation(totalMinutes, languageIds));
                setHasEditedAllocations(false);
              }}
              className="mt-2 inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              disabled={totalMinutes === null || languageIds.length === 0}
            >
              <Mic className="h-4 w-4" />
              Even split
            </button>
          </fieldset>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Media</span>
              <select
                value={mediaId}
                onChange={(event) => setMediaId(event.target.value as MediaId | '')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                aria-label="Linked media"
              >
                <option value="">None</option>
                {mediaOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Visibility</span>
              <select
                value={visibility}
                onChange={(event) => setVisibility(event.target.value as Visibility)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                aria-label="Visibility"
              >
                {VISIBILITIES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="space-y-1">
            <span className="text-sm font-medium text-slate-700">Note</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
              placeholder="What did you cover and what was the outcome?"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit || isSaving}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-600 bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              aria-label="Save quick log"
            >
              <Save className="h-4 w-4" />
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving
                </>
              ) : (
                'Save'
              )}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};

export default QuickLogModal;
