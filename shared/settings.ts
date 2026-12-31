import type { Goal } from './goals.ts';

export interface Tag {
  id: string;
  name: string;
  /** Deleted. No longer offered, but practice that already has it keeps it. */
  removed?: boolean;
}

export interface Language {
  /** Lowercase language code, such as "ja", or a custom one. */
  id: string;
  name: string;
  nativeName: string;
  color: string;
  active: boolean;
  /** What the learner can mark practice with in this language, in the order shown. */
  tags: Tag[];
  /** Keeps a pre-existing Classroom tag attached even after the learner renames it. */
  classroomTag?: string;
}

export interface Settings {
  languages: Language[];
  /** Auto follows the hour: day from 7 am, warm night from 6 pm. */
  theme: 'light' | 'dark' | 'auto';
  weekStartsOn: 0 | 1;
  goals: Goal[];
  /** The goal kept in view on Today. */
  pinnedGoal: string | null;
}

export interface BackupPreview {
  entries: number;
  drafts: number;
  minutes: number;
  languages: string[];
  firstDay: string | null;
  lastDay: string | null;
  /** Parts of an old file this version keeps but does not show. */
  archived: string[];
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** Whichever side changed it. If both did, the change made here. */
const newer = <Value>(base: Value | undefined, mine: Value, theirs: Value): Value => (same(base, mine) ? theirs : mine);
const mergeList = <Item extends { id: string }>(
  base: readonly Item[], mine: readonly Item[], theirs: readonly Item[], merge: (base: Item | undefined, mine: Item, theirs: Item) => Item,
): Item[] => {
  const find = (items: readonly Item[], id: string) => items.find((item) => item.id === id);
  return [
    ...theirs.map((item) => {
      const own = find(mine, item.id);
      return own ? merge(find(base, item.id), own, item) : item;
    }),
    // Not there: new here, or taken away there. Only something changed here outlives being taken away.
    ...mine.filter((item) => !find(theirs, item.id) && !same(find(base, item.id), item)),
  ];
};

/** Settings changed on two devices at once. `base` is what both began from. */
export const mergeSettings = (base: Settings | null, mine: Settings, theirs: Settings | null): Settings => {
  if (!theirs) return mine;
  // Both were a first setup, and theirs arrived first.
  if (!base) return theirs;
  const languages = mergeList(base.languages, mine.languages, theirs.languages, (old, own, other) => ({
    id: other.id,
    name: newer(old?.name, own.name, other.name),
    nativeName: newer(old?.nativeName, own.nativeName, other.nativeName),
    color: newer(old?.color, own.color, other.color),
    active: newer(old?.active, own.active, other.active),
    classroomTag: newer(old?.classroomTag, own.classroomTag, other.classroomTag),
    tags: mergeList(old?.tags ?? [], own.tags, other.tags, (oldTag, ownTag, otherTag) => {
      const removed = newer(oldTag?.removed, ownTag.removed, otherTag.removed);
      return { id: otherTag.id, name: newer(oldTag?.name, ownTag.name, otherTag.name), ...(removed ? { removed } : {}) };
    }),
  }));
  // Deleted here, and not changed there since.
  const deleted = base.goals.filter((goal) => !mine.goals.some(({ id }) => id === goal.id));
  const goals = mergeList(base.goals, mine.goals, theirs.goals.filter((goal) => !deleted.some((old) => same(old, goal))), newer);
  const pinned = newer(base.pinnedGoal, mine.pinnedGoal, theirs.pinnedGoal);
  return {
    // Each side may have turned off the other's last language.
    languages: languages.some((language) => language.active) ? languages : theirs.languages,
    theme: newer(base.theme, mine.theme, theirs.theme),
    weekStartsOn: newer(base.weekStartsOn, mine.weekStartsOn, theirs.weekStartsOn),
    goals,
    // One side may have deleted the goal the other pinned.
    pinnedGoal: goals.some(({ id }) => id === pinned) ? pinned : null,
  };
};

const CHINESE = ['Hanzi', 'Vocab', 'Tones', 'Grammar', 'Review'];
const RECOMMENDED: Record<string, string[]> = {
  ja: ['Kanji', 'Vocab', 'Pitch accent', 'Conjugations', 'Review'],
  cmn: CHINESE,
  yue: CHINESE,
};
/** A starting set, the learner's to change. The same tag has the same id in every language. */
export const recommendedTags = (languageId: string): Tag[] =>
  (RECOMMENDED[languageId] ?? ['Vocab', 'Grammar', 'Pronunciation', 'Review']).map((name) => ({ id: name.toLowerCase(), name }));

/** Settings saved before tags existed get the recommended ones. Those from before goals have none. */
export const upToDate = (settings: Settings): Settings => ({
  ...settings,
  goals: settings.goals ?? [],
  pinnedGoal: settings.pinnedGoal ?? null,
  languages: settings.languages.map((language) => ({ ...language, tags: language.tags ?? recommendedTags(language.id) })),
});

/** The tag with this name, however it is capitalized. One in use comes before a deleted one. */
export const tagNamed = (tags: readonly Tag[], name: string): Tag | undefined => {
  const same = tags.filter((tag) => tag.name.toLowerCase() === name.trim().toLowerCase());
  return same.find((tag) => !tag.removed) ?? same[0];
};

const changeTags = (settings: Settings, languageIds: readonly string[], change: (tags: Tag[]) => Tag[]): Settings => ({
  ...settings,
  languages: settings.languages.map((language) =>
    languageIds.includes(language.id) ? { ...language, tags: change(language.tags) } : language),
});

/** Offer a tag in these languages. A deleted one with that name comes back, along with the practice that has it. */
export const addTag = (settings: Settings, languageIds: readonly string[], name: string, newId: string): Settings => {
  const elsewhere = tagNamed(settings.languages.flatMap((language) => language.tags), name)?.id ?? newId;
  return changeTags(settings, languageIds, (tags) => {
    const known = tagNamed(tags, name);
    if (known) return tags.map((tag) => (tag === known ? { id: tag.id, name: tag.name } : tag));
    return [...tags, { id: tags.some((tag) => tag.id === elsewhere) ? newId : elsewhere, name: name.trim() }];
  });
};

export const renameTag = (settings: Settings, languageId: string, id: string, name: string): Settings =>
  changeTags(settings, [languageId], (tags) => tags.map((tag) => (tag.id === id ? { ...tag, name: name.trim() } : tag)));

export const deleteTag = (settings: Settings, languageId: string, id: string): Settings =>
  changeTags(settings, [languageId], (tags) => tags.map((tag) => (tag.id === id ? { ...tag, removed: true } : tag)));

/** Save a goal, new or changed. The first one is pinned, since there is nothing else to show. */
export const putGoal = (settings: Settings, goal: Goal): Settings => {
  const known = settings.goals.some(({ id }) => id === goal.id);
  return {
    ...settings,
    goals: known ? settings.goals.map((other) => (other.id === goal.id ? goal : other)) : [...settings.goals, goal],
    pinnedGoal: settings.goals.length === 0 ? goal.id : settings.pinnedGoal,
  };
};

export const deleteGoal = (settings: Settings, id: string): Settings => ({
  ...settings,
  goals: settings.goals.filter((goal) => goal.id !== id),
  pinnedGoal: settings.pinnedGoal === id ? null : settings.pinnedGoal,
});
