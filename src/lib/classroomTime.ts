import { tagNamed, type Language, type Settings } from '../../shared/settings.ts';
import { LANGUAGE_CATALOG, newLanguage } from './languageCatalog';

// Keep the declared code: Intl canonicalizes Mandarin (cmn) to Chinese (zh).
export const languageCode = (locale: string) => locale.split('-')[0].toLowerCase();
export const lessonLanguage = (languages: Language[], locale: string) => {
  const active = languages.filter((language) => language.active);
  const code = languageCode(locale);
  const exact = active.find(({ id }) => id === locale.toLowerCase()) ?? active.find(({ id }) => id === code);
  if (exact) return exact;
  const matches = active.filter(({ id }) => languageCode(id) === code ||
    (code === 'zh' && (id === 'cmn' || id === 'yue')) || (code === 'cmn' && id === 'zh'));
  return matches.length === 1 && matches[0].id !== 'yue' ? matches[0] : undefined;
};

export const suggestedLanguage = (languages: Language[], locale: string) => {
  const code = languageCode(locale);
  const existing = languages.find(({ id }) => id === code);
  if (existing) return existing;
  const known = LANGUAGE_CATALOG.find((item) => item.code === code);
  const label = known?.name ?? new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  return newLanguage(code, label.slice(0, 60), known?.nativeName ?? '', languages.length);
};

/** Give Classroom its own tag once. A rename or deletion remains the learner's choice. */
export const prepareClassroom = (settings: Settings, chosen: Language): Settings => {
  const original = settings.languages.find(({ id }) => id === chosen.id);
  let language = original ?? chosen;
  if (!language.active) language = { ...language, active: true };
  if (!language.classroomTag && !language.tags.some((tag) => tag.id === 'classroom')) {
    const named = tagNamed(language.tags, 'Classroom');
    if (named) language = { ...language, classroomTag: named.id };
    else if (language.tags.length < 200) {
      language = { ...language, tags: [...language.tags, { id: 'classroom', name: 'Classroom' }] };
    }
  }
  if (original === language) return settings;
  const languages = original ? settings.languages.map((one) => one === original ? language : one) : [...settings.languages, language];
  return { ...settings, languages };
};

export const classroomTags = (language: Language, review: boolean) => {
  const ids = [language.classroomTag ?? 'classroom', ...(review ? ['review', 'vocab'] : [])];
  const tags = ids.flatMap((id) => {
    const found = language.tags.find((tag) => tag.id === id) ?? tagNamed(language.tags, id);
    return found && !found.removed ? [found.id] : [];
  });
  return [...new Set(tags)];
};

/** Entry IDs have room for a short edition key and a fresh UUID after the learner saves the day. */
export const exerciseKey = async (book: string) => {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(book));
  return Array.from(new Uint8Array(hash, 0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
};
