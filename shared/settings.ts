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
}

export interface Settings {
  languages: Language[];
  /** Auto follows the hour: day from 7 am, warm night from 6 pm. */
  theme: 'light' | 'dark' | 'auto';
  weekStartsOn: 0 | 1;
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

const CHINESE = ['Hanzi', 'Vocab', 'Tones', 'Grammar', 'Review'];
const RECOMMENDED: Record<string, string[]> = {
  ja: ['Kanji', 'Vocab', 'Pitch accent', 'Conjugations', 'Review'],
  cmn: CHINESE,
  yue: CHINESE,
};
/** A starting set, the learner's to change. The same tag has the same id in every language. */
export const recommendedTags = (languageId: string): Tag[] =>
  (RECOMMENDED[languageId] ?? ['Vocab', 'Grammar', 'Pronunciation', 'Review']).map((name) => ({ id: name.toLowerCase(), name }));

/** Settings saved before tags existed get the recommended ones. */
export const withTags = (settings: Settings): Settings => ({
  ...settings,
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
