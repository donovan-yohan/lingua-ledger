import { expect, it } from 'vitest';
import { addTag, deleteTag, mergeSettings, recommendedTags, renameTag, type Settings } from '../../shared/settings.ts';
import { tagNames } from '../../src/lib/format.ts';

const language = (id: string) => ({ id, name: id, nativeName: '', color: '#c0564a', active: true, tags: recommendedTags(id) });
const start: Settings = { theme: 'auto', weekStartsOn: 1, goals: [], pinnedGoal: null, languages: [language('ja'), language('cmn')] };
const names = (settings: Settings) =>
  settings.languages.map((item) => item.tags.filter((tag) => !tag.removed).map((tag) => tag.name).join(', '));
const shown = (settings: Settings, tags: string[], ...ids: string[]) =>
  tagNames({ tags, languages: ids.map((id) => ({ id, weight: 1 })) }, settings);

it('adds, renames and deletes in one language without touching the other', () => {
  const added = addTag(start, ['ja'], ' Textbook ', 'new');
  expect(names(added)).toEqual(['Kanji, Vocab, Pitch accent, Conjugations, Review, Textbook', 'Hanzi, Vocab, Tones, Grammar, Review']);
  const changed = deleteTag(renameTag(added, 'ja', 'review', 'Anki'), 'ja', 'conjugations');
  expect(names(changed)).toEqual(['Kanji, Vocab, Pitch accent, Anki, Textbook', 'Hanzi, Vocab, Tones, Grammar, Review']);
  expect([shown(changed, ['review', 'new'], 'ja'), shown(changed, ['review'], 'cmn')]).toEqual(['Anki, Textbook', 'Review']);
});

it('keeps a deleted tag on practice that has it, and brings it back when added again', () => {
  const gone = deleteTag(start, 'ja', 'kanji');
  expect(names(gone)[0]).not.toContain('Kanji');
  expect(shown(gone, ['kanji'], 'ja')).toBe('Kanji');
  expect(addTag(gone, ['ja'], 'kanji', 'new')).toEqual({
    ...start, languages: [{ ...start.languages[0], tags: start.languages[0].tags }, start.languages[1]],
  });
});

it('gives one name one id across languages, unless that id already means something else', () => {
  const both = addTag(start, ['ja', 'cmn'], 'Textbook', 'new');
  expect(shown(both, ['new'], 'ja', 'cmn')).toBe('Textbook');
  expect(addTag(start, ['cmn'], 'Kanji', 'new').languages[1].tags.at(-1)).toEqual({ id: 'kanji', name: 'Kanji' });
  const renamed = addTag(renameTag(start, 'ja', 'review', 'Anki'), ['ja'], 'Review', 'new');
  expect(shown(renamed, ['review', 'new'], 'ja')).toBe('Anki, Review');
});

it('says nothing about a tag this device has not heard of yet', () => {
  expect(shown(start, ['unknown', 'vocab'], 'ja')).toBe('Vocab');
});

it('keeps both sides when two devices change settings apart', () => {
  const mine = { ...deleteTag(addTag(start, ['ja'], 'Textbook', 'mine'), 'ja', 'vocab'), theme: 'dark' as const };
  const theirs = { ...renameTag(addTag(start, ['ja'], 'Anki', 'theirs'), 'ja', 'review', 'Again'), weekStartsOn: 0 as const };
  const merged = mergeSettings(start, mine, theirs);
  expect(names(merged)[0]).toBe('Kanji, Pitch accent, Conjugations, Again, Anki, Textbook');
  expect([merged.theme, merged.weekStartsOn]).toEqual(['dark', 0]);
  expect(mergeSettings(start, start, theirs)).toEqual(theirs);
  expect(mergeSettings(start, mine, start)).toEqual(mine);
});

it('never merges into having no language, or brings back one taken away', () => {
  const without = (id: string): Settings => ({ ...start, languages: start.languages.map((item) => ({ ...item, active: item.id !== id })) });
  expect(mergeSettings(start, without('ja'), without('cmn')).languages.some((item) => item.active)).toBe(true);
  const fewer = { ...start, languages: start.languages.slice(0, 1) };
  expect(mergeSettings(start, { ...start, theme: 'dark' }, fewer).languages.map((item) => item.id)).toEqual(['ja']);
});
