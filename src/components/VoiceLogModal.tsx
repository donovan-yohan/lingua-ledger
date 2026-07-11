import {
  type FormEvent,
  type MouseEvent,
  type ReactElement,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AlertCircle, BrainCog, Mic, MicOff, Save, Volume2, X } from 'lucide-react';
import type {
  ActivityCategory,
  ActivityLog,
  AppState,
  LanguageId,
  MediaId,
  Visibility,
} from '../lib/types';
import { handleDialogKeyDown } from '../lib/dialog';

type VoiceLogModalProps = {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onSave: (log: ActivityLog) => void;
};

type VoiceErrorBag = Partial<
  Record<'transcript' | 'action' | 'duration' | 'languages' | 'allocations' | 'date', string>
>;

type ParsedTranscript = {
  action: string;
  category: ActivityCategory;
  languageIds: LanguageId[];
  durationMinutes: number | null;
  note: string;
};

type AllocationInput = Record<LanguageId, string>;

type SpeechRecognitionResultItem = {
  transcript?: string;
};

type SpeechRecognitionResult = {
  [index: number]: SpeechRecognitionResultItem;
  length: number;
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: {
    [index: number]: SpeechRecognitionResult;
    length: number;
  };
};

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

type ReviewDraft = {
  action: string;
  category: ActivityCategory;
  dateInput: string;
  durationMinutesInput: string;
  languageIds: LanguageId[];
  mediaId: MediaId | '';
  visibility: Visibility;
  note: string;
  allocations: AllocationInput;
};

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
};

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
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

const round3 = (value: number): number => Number(value.toFixed(3));

const parsePositiveMinutes = (value: string): number | null => {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return round3(parsed);
};

const normalizeText = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const extractDurationMinutes = (text: string): number | null => {
  const normalized = normalizeText(text);
  if (!normalized) {
    return null;
  }

  let total = 0;
  let found = false;

  for (const match of normalized.matchAll(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/g)) {
    const parsed = Number.parseFloat(match[1] ?? '0');
    if (Number.isFinite(parsed)) {
      total += parsed * 60;
      found = true;
    }
  }

  for (const match of normalized.matchAll(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|min)\b/g)) {
    const parsed = Number.parseFloat(match[1] ?? '0');
    if (Number.isFinite(parsed)) {
      total += parsed;
      found = true;
    }
  }

  const colonMatch = normalized.match(/\b(\d{1,3})\s*:\s*(\d{1,2})\b/);
  if (colonMatch) {
    const hours = Number.parseInt(colonMatch[1] ?? '0', 10);
    const mins = Number.parseInt(colonMatch[2] ?? '0', 10);
    if (Number.isFinite(hours) && Number.isFinite(mins)) {
      total += hours * 60 + mins;
      found = true;
    }
  }

  if (!found) {
    return null;
  }

  return round3(total);
};

const parseCategory = (text: string): ActivityCategory => {
  const normalized = normalizeText(text);
  const mapping: Array<{ category: ActivityCategory; terms: string[] }> = [
    {
      category: 'reading',
      terms: ['read', 'reading', 'book', 'novel', 'article', 'text', 'textbook'],
    },
    {
      category: 'listening',
      terms: ['listen', 'listening', 'podcast', 'audio', 'music'],
    },
    {
      category: 'watching',
      terms: ['watch', 'watching', 'video', 'episode', 'film', 'anime'],
    },
    {
      category: 'speaking',
      terms: ['speak', 'speaking', 'conversation', 'talk', 'discussion'],
    },
    {
      category: 'writing',
      terms: ['write', 'writing', 'journal', 'essay', 'notes'],
    },
    {
      category: 'vocabulary',
      terms: ['vocabulary', 'vocab', 'word', 'phrase', 'phrases'],
    },
    {
      category: 'grammar',
      terms: ['grammar', 'conjugation', 'declension', 'syntax'],
    },
    {
      category: 'lesson',
      terms: ['lesson', 'homework', 'exercise', 'course'],
    },
    {
      category: 'flashcards',
      terms: ['flashcard', 'anki', 'spaced repetition'],
    },
    {
      category: 'pronunciation',
      terms: ['pronounce', 'pronunciation', 'accent'],
    },
  ];

  for (const entry of mapping) {
    if (entry.terms.some((term) => normalized.includes(term))) {
      return entry.category;
    }
  }

  return 'other';
};

const parseLanguageIds = (
  text: string,
  languageIds: LanguageId[],
  languageById: Map<LanguageId, { name: string; nativeName: string; code: string }>,
): LanguageId[] => {
  const normalized = normalizeText(text);
  const detected = new Set<LanguageId>();

  for (const languageId of languageIds) {
    const names = languageById.get(languageId);
    if (!names) {
      continue;
    }
    const candidates = [names.name, names.nativeName, names.code];
    for (const candidate of candidates) {
      const normalizedCandidate = normalizeText(candidate);
      if (normalizedCandidate.length > 0 && normalized.includes(normalizedCandidate)) {
        detected.add(languageId);
      }
    }
  }

  return Array.from(detected);
};

const parseTranscript = (
  text: string,
  activeLanguageIds: LanguageId[],
  languageById: Map<LanguageId, { name: string; nativeName: string; code: string }>,
): ParsedTranscript => {
  return {
    action: text.trim().length > 0 ? text.trim().slice(0, 1).toUpperCase() + text.trim().slice(1) : '',
    category: parseCategory(text),
    languageIds: parseLanguageIds(text, activeLanguageIds, languageById),
    durationMinutes: extractDurationMinutes(text),
    note: text.trim(),
  };
};

const buildEqualAllocation = (totalMinutes: number, languageIds: LanguageId[]): AllocationInput => {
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
    const text = allocations[languageId]?.trim() ?? '';
    if (text.length === 0) {
      return { languageId, minutes: null };
    }
    const parsed = Number.parseFloat(text);
    return {
      languageId,
      minutes: Number.isFinite(parsed) ? parsed : null,
    };
  });

const hasAllocationForAll = (
  languageIds: LanguageId[],
  allocations: AllocationInput,
): boolean => languageIds.every((languageId) => languageId in allocations);

const getSpeechRecognitionCtor = (): SpeechRecognitionCtor | null => {
  const value = window as unknown as SpeechWindow;
  return value.SpeechRecognition ?? value.webkitSpeechRecognition ?? null;
};

const getSpeechTranscript = (event: SpeechRecognitionEventLike): string => {
  const values: string[] = [];
  for (let index = event.resultIndex; index < event.results.length; index += 1) {
    const transcript = event.results[index]?.[0]?.transcript?.trim() ?? '';
    if (transcript.length > 0) {
      values.push(transcript);
    }
  }
  return values.join(' ').trim();
};

const VoiceLogModal = ({
  open,
  state,
  onClose,
  onSave,
}: VoiceLogModalProps): ReactElement | null => {
  const dialogId = 'voice-log-modal-title';
  const dialogDescriptionId = 'voice-log-modal-description';
  const transcriptId = 'voice-log-transcript';

  const activeLanguages = useMemo(
    () => state.languages.filter((language) => language.active),
    [state.languages],
  );
  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language] as const)),
    [state.languages],
  );
  const mediaOptions = useMemo(
    () => state.media.slice().sort((left, right) => left.title.localeCompare(right.title)),
    [state.media],
  );

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [transcript, setTranscript] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [transcriptError, setTranscriptError] = useState('');
  const [transcriptSummary, setTranscriptSummary] = useState('No transcript parsed yet.');
  const [draft, setDraft] = useState<ReviewDraft>({
    action: '',
    category: 'other',
    dateInput: toLocalDateTimeValue(),
    durationMinutesInput: '',
    languageIds: [],
    mediaId: '',
    visibility: 'private',
    note: '',
    allocations: {},
  });
  const [allocationEdited, setAllocationEdited] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [reviewError, setReviewError] = useState('');

  useEffect(() => {
    if (!open) {
      return;
    }

    const ctor = getSpeechRecognitionCtor();
    if (!ctor) {
      setTranscriptError('Speech recognition is unavailable in this browser. You can still type manually.');
    } else {
      setTranscriptError('');
    }

    setTranscript('');
    setIsAnalyzing(false);
    setIsRecording(false);
    setTranscriptSummary('No transcript parsed yet.');
    setReviewError('');
    setAllocationEdited(false);
    const defaultLanguageIds =
      activeLanguages.length > 0 ? [activeLanguages[0].id] : [];

    setDraft({
      action: '',
      category: 'other',
      dateInput: toLocalDateTimeValue(),
      durationMinutesInput: '',
      languageIds: defaultLanguageIds,
      mediaId: '',
      visibility: 'private',
      note: '',
      allocations: {},
    });

    const focusHandle = window.setTimeout(() => textareaRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(focusHandle);
      recognitionRef.current?.stop();
      recognitionRef.current = null;
    };
  }, [open, activeLanguages]);

  const parsedSuggestion = useMemo(
    () =>
      parseTranscript(
        transcript,
        activeLanguages.map((language) => language.id),
        languageById,
      ),
    [transcript, activeLanguages, languageById],
  );

  const allocationRows = useMemo(
    () => parseAllocationRows(draft.languageIds, draft.allocations),
    [draft.languageIds, draft.allocations],
  );
  const allocationTotal = useMemo(
    () => round3(allocationRows.reduce((sum, row) => sum + (row.minutes ?? 0), 0)),
    [allocationRows],
  );
  const draftDuration = parsePositiveMinutes(draft.durationMinutesInput);
  const allocationRemaining = useMemo(() => {
    if (draftDuration === null) {
      return null;
    }
    return round3(draftDuration - allocationTotal);
  }, [draftDuration, allocationTotal]);
  const allocationIsExact = allocationRemaining !== null && Math.abs(allocationRemaining) <= TOLERANCE;
  const allocationHasInvalid = allocationRows.some((row) => row.minutes === null || row.minutes < 0);
  const allocationHasNonPositive = allocationRows.some((row) => row.minutes !== null && row.minutes <= 0);

  useEffect(() => {
    if (
      !isAnalyzing &&
      draft.durationMinutesInput.length > 0 &&
      draft.languageIds.length > 0 &&
      !allocationEdited
    ) {
      const totalMinutes = parsePositiveMinutes(draft.durationMinutesInput);
      if (totalMinutes !== null) {
        setDraft((previous) => ({
          ...previous,
          allocations: buildEqualAllocation(totalMinutes, previous.languageIds),
        }));
      }
    }
  }, [draft.durationMinutesInput, draft.languageIds, allocationEdited, isAnalyzing]);

  const errors = useMemo((): VoiceErrorBag => {
    const next: VoiceErrorBag = {};

    if (!transcript.trim()) {
      next.transcript = 'Add a transcript or record your voice first.';
    }
    if (draft.action.trim().length === 0) {
      next.action = 'Action is required.';
    }
    if (draftDuration === null) {
      next.duration = 'Estimated duration is required and must be positive.';
    }
    if (draft.languageIds.length === 0) {
      next.languages = 'Select at least one language.';
    }

    if (allocationHasInvalid) {
      next.allocations = 'Allocation values must be valid non-negative numbers.';
    } else if (allocationHasNonPositive) {
      next.allocations = 'Each selected language needs a positive allocation.';
    } else if (!allocationIsExact) {
      next.allocations = `Allocation total must match duration (${draftDuration ?? 0} minutes).`;
    }

    if (parseDateInput(draft.dateInput) === null) {
      next.date = 'Date and time is not valid.';
    }

    return next;
  }, [
    transcript,
    draft.action,
    draft.languageIds.length,
    allocationHasInvalid,
    allocationHasNonPositive,
    allocationIsExact,
    draftDuration,
    draft.dateInput,
  ]);

  const canSubmit = Object.keys(errors).length === 0;

  const startRecording = (): void => {
    const ctor = getSpeechRecognitionCtor();
    if (!ctor) {
      setTranscriptError('Speech recognition is unavailable in this browser.');
      return;
    }
    setTranscriptError('');
    const recognition = new ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onresult = (event): void => {
      const next = getSpeechTranscript(event);
      if (!next) {
        return;
      }
      setTranscript((previous) => `${previous} ${next}`.trim());
      setTranscriptSummary('Live transcript updated.');
      setReviewError('');
    };
    recognition.onerror = (event): void => {
      setTranscriptError(event.error ? `Speech error: ${event.error}` : 'Speech recognition error.');
      setIsRecording(false);
    };
    recognition.onend = (): void => {
      setIsRecording(false);
    };

    recognition.start();
    recognitionRef.current = recognition;
    setIsRecording(true);
  };

  const stopRecording = (): void => {
    const recognition = recognitionRef.current;
    if (!recognition) {
      setIsRecording(false);
      return;
    }
    recognition.stop();
    recognitionRef.current = null;
    setIsRecording(false);
  };

  const applyParsedSuggestion = (): void => {
    setIsAnalyzing(true);
    try {
      const next = parsedSuggestion;
      setDraft((previous) => {
        const languageIds =
          next.languageIds.length > 0 ? next.languageIds : previous.languageIds;
        const durationMinutes =
          next.durationMinutes === null ? previous.durationMinutesInput : String(next.durationMinutes);
        return {
          ...previous,
          action: next.action || previous.action,
          category: next.category,
          durationMinutesInput: durationMinutes,
          languageIds,
          note: next.note || previous.note,
          allocations:
            next.durationMinutes === null || languageIds.length === 0
              ? previous.allocations
              : buildEqualAllocation(next.durationMinutes, languageIds),
        };
      });
      setAllocationEdited(false);
      setTranscriptSummary('Transcript parsed and prefilled. You can still edit everything.');
      setReviewError('');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const onAllocationChange = (languageId: LanguageId, value: string): void => {
    setDraft((previous) => ({
      ...previous,
      allocations: {
        ...previous.allocations,
        [languageId]: value,
      },
    }));
    setAllocationEdited(true);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canSubmit || isSaving) {
      return;
    }

    const rows = allocationRows.filter(
      (entry): entry is { languageId: LanguageId; minutes: number } =>
        entry.minutes !== null && entry.minutes > 0,
    );

    const totalMinutes = parsePositiveMinutes(draft.durationMinutesInput);
    if (totalMinutes === null) {
      setReviewError('Estimated minutes are required.');
      return;
    }
    const allocated = rows.reduce((sum, row) => sum + row.minutes, 0);
    if (Math.abs(totalMinutes - allocated) > TOLERANCE) {
      setReviewError('Allocation total must match duration.');
      return;
    }

    setIsSaving(true);
    try {
      const occurredAt = parseDateInput(draft.dateInput);
      if (occurredAt === null) {
        setReviewError('Date and time is not valid.');
        return;
      }
      onSave({
        id: crypto.randomUUID(),
        profileId: state.currentProfileId,
        action: draft.action,
        category: draft.category,
        durationMinutes: totalMinutes,
        languageAllocations: rows.map((entry) => ({ languageId: entry.languageId, minutes: round3(entry.minutes) })),
        occurredAt,
        source: 'ai',
        mediaId: draft.mediaId || undefined,
        note: draft.note.trim() || undefined,
        tags: [draft.category],
        visibility: draft.visibility,
      });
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
          aria-label="Close voice log modal"
        >
          <X className="h-4 w-4" />
        </button>

        <header className="pr-8">
          <h2 id={dialogId} className="text-2xl font-semibold text-slate-900">
            Voice-assisted log
          </h2>
          <p id={dialogDescriptionId} className="mt-1 text-sm text-slate-600">
            Voice parsing is deterministic and local only. The future AI seam is a server-side parsing
            workflow with confidence scoring.
          </p>
        </header>

        <form onSubmit={onSubmit} className="mt-4 space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">
              <Volume2 className="mr-1 inline h-3.5 w-3.5" />
              Transcript
            </legend>
            <label className="space-y-1 block">
              <textarea
                id={transcriptId}
                ref={textareaRef}
                value={transcript}
                onChange={(event) => {
                  setTranscript(event.target.value);
                  setReviewError('');
                }}
                rows={4}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="Say something like: 'I practiced speaking Spanish for 30 minutes and listened to English for 15 minutes.'"
                aria-describedby={errors.transcript ? 'voice-transcript-error' : undefined}
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (isRecording) {
                      stopRecording();
                    } else {
                      startRecording();
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-indigo-600 px-3 py-2 text-sm font-medium text-indigo-700"
                >
                  {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  {isRecording ? 'Stop recording' : 'Start recording'}
                </button>
                <button
                  type="button"
                  onClick={applyParsedSuggestion}
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
                >
                  {isAnalyzing ? (
                    <BrainCog className="h-4 w-4 animate-spin" />
                  ) : (
                    <BrainCog className="h-4 w-4" />
                  )}
                  Parse transcript
                </button>
              </div>
              <p className="text-xs text-slate-600">{transcriptSummary}</p>
              {transcriptError ? (
                <p className="text-sm text-rose-600" role="alert">
                  {transcriptError}
                </p>
              ) : null}
              {errors.transcript ? (
                <p id="voice-transcript-error" className="text-sm text-rose-600" role="alert">
                  {errors.transcript}
                </p>
              ) : null}
            </label>
          </fieldset>

          <label className="space-y-1">
            <span className="text-sm font-medium text-slate-700">Action</span>
            <input
              value={draft.action}
              onChange={(event) => setDraft((previous) => ({ ...previous, action: event.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
              placeholder="What did you do?"
              aria-describedby={errors.action ? 'voice-action-error' : undefined}
            />
            {errors.action ? (
              <p id="voice-action-error" className="text-sm text-rose-600" role="alert">
                {errors.action}
              </p>
            ) : null}
          </label>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Category</span>
              <select
                value={draft.category}
                onChange={(event) =>
                  setDraft((previous) => ({
                    ...previous,
                    category: event.target.value as ActivityCategory,
                  }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {CATEGORIES.map((categoryOption) => (
                  <option key={categoryOption} value={categoryOption}>
                    {categoryOption}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Duration (minutes)</span>
              <input
                type="number"
                min={0.001}
                step={0.001}
                value={draft.durationMinutesInput}
                onChange={(event) => {
                  setAllocationEdited(false);
                  setDraft((previous) => ({ ...previous, durationMinutesInput: event.target.value }));
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                aria-describedby={errors.duration ? 'voice-duration-error' : undefined}
              />
              <p className="text-xs text-slate-500">
                Parsed from phrases like "30 minutes", "1.5 hours", or "1:20".
              </p>
              {errors.duration ? (
                <p id="voice-duration-error" className="text-sm text-rose-600" role="alert">
                  {errors.duration}
                </p>
              ) : null}
            </label>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">Parsed intent</legend>
            <p className="rounded-md border border-slate-200 bg-slate-50 p-2 text-sm text-slate-700">
              {parsedSuggestion.action ? `Detected: ${parsedSuggestion.category}` : 'No parse yet.'}
            </p>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">Languages</legend>
            <div className="flex flex-wrap gap-2">
              {activeLanguages.map((language) => {
                const checked = draft.languageIds.includes(language.id);
                return (
                  <label
                    key={language.id}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setDraft((previous) => {
                          const nextLanguageIds = previous.languageIds.includes(language.id)
                            ? previous.languageIds.filter((item) => item !== language.id)
                            : [...previous.languageIds, language.id];
                          return {
                            ...previous,
                            languageIds: nextLanguageIds,
                            allocations: hasAllocationForAll(nextLanguageIds, previous.allocations)
                              ? previous.allocations
                              : {},
                          };
                        })
                      }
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
          </fieldset>

          <label className="space-y-1">
            <span className="text-sm font-medium text-slate-700">Datetime</span>
            <input
              type="datetime-local"
              value={draft.dateInput}
              onChange={(event) =>
                setDraft((previous) => ({ ...previous, dateInput: event.target.value }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
              aria-describedby={errors.date ? 'voice-date-error' : undefined}
            />
            {errors.date ? (
              <p id="voice-date-error" className="text-sm text-rose-600" role="alert">
                {errors.date}
              </p>
            ) : null}
          </label>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Visibility</span>
              <select
                value={draft.visibility}
                onChange={(event) =>
                  setDraft((previous) => ({
                    ...previous,
                    visibility: event.target.value as Visibility,
                  }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {VISIBILITIES.map((visibilityOption) => (
                  <option key={visibilityOption} value={visibilityOption}>
                    {visibilityOption}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Media</span>
              <select
                value={draft.mediaId}
                onChange={(event) =>
                  setDraft((previous) => ({ ...previous, mediaId: event.target.value as MediaId | '' }))
                }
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
            {draft.languageIds.length === 0 ? (
              <p className="text-sm text-slate-500">Choose at least one language first.</p>
            ) : (
              <div className="space-y-2">
                {allocationRows.map((entry) => {
                  const language = state.languages.find((item) => item.id === entry.languageId);
                  return (
                    <label key={entry.languageId} className="flex items-center gap-3">
                      <span className="w-40 text-sm text-slate-700">
                        {language?.name ?? entry.languageId}
                      </span>
                      <input
                        type="number"
                        min={0.001}
                        step={0.001}
                        value={draft.allocations[entry.languageId] ?? ''}
                        onChange={(event) => onAllocationChange(entry.languageId, event.target.value)}
                        className="w-32 rounded-lg border border-slate-300 px-2 py-2"
                      />
                    </label>
                  );
                })}
              </div>
            )}
            <p className={`mt-1 text-sm ${allocationIsExact ? 'text-slate-600' : 'text-rose-600'}`}>
              Remaining: {allocationRemaining?.toFixed(3) ?? '0.000'}
            </p>
            {errors.allocations ? (
              <p className="mt-1 text-sm text-rose-600" role="alert">
                {errors.allocations}
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => {
                const parsed = parsePositiveMinutes(draft.durationMinutesInput);
                if (parsed === null) {
                  return;
                }
                setDraft((previous) => ({
                  ...previous,
                  allocations: buildEqualAllocation(parsed, previous.languageIds),
                }));
                setAllocationEdited(false);
              }}
              className="mt-2 inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              disabled={allocationRows.length === 0 || parsePositiveMinutes(draft.durationMinutesInput) === null}
            >
              <AlertCircle className="h-4 w-4" />
              Even split
            </button>
          </fieldset>

          <label className="space-y-1">
            <span className="text-sm font-medium text-slate-700">Note</span>
            <textarea
              value={draft.note}
              onChange={(event) => setDraft((previous) => ({ ...previous, note: event.target.value }))}
              rows={3}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
              placeholder={parsedSuggestion.note || 'What did you do and why?'}
            />
          </label>

          {(errors.allocations || reviewError) ? (
            <p className="text-sm text-rose-600" role="alert">
              {errors.allocations || reviewError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="submit"
              disabled={!canSubmit || isSaving}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-600 bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {isSaving ? 'Saving...' : 'Save voice log'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};

export default VoiceLogModal;
