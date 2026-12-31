import { expect, it } from 'vitest';
import { mergeSettings, type Settings } from '../../shared/settings.ts';
import { classroomTags, lessonLanguage, prepareClassroom, suggestedLanguage } from '../../src/lib/classroomTime';
import { newLanguage } from '../../src/lib/languageCatalog';

const chinese = newLanguage('zh', 'Chinese', '中文', 0);
const mandarin = newLanguage('cmn', 'Mandarin', '普通话', 1);
const cantonese = newLanguage('yue', 'Cantonese', '粤语', 2);
const japanese = newLanguage('ja', 'Japanese', '日本語', 3);
const settings: Settings = { languages: [mandarin, japanese], theme: 'auto', weekStartsOn: 1, goals: [], pinnedGoal: null };

it('resolves the lesson rather than the last timer, and asks when Chinese is ambiguous', () => {
  expect(lessonLanguage([japanese, mandarin], 'zh-CN')).toBe(mandarin);
  expect(lessonLanguage([cantonese, mandarin, chinese], 'zh-Hant')).toBe(chinese);
  expect(lessonLanguage([mandarin, cantonese], 'zh-CN')).toBeUndefined();
  expect(lessonLanguage([cantonese], 'zh')).toBeUndefined();
  expect(lessonLanguage([cantonese, mandarin], 'yue-HK')).toBe(cantonese);
  expect(lessonLanguage([chinese, mandarin], 'cmn')).toBe(mandarin);
  expect(lessonLanguage([mandarin], 'ja')).toBeUndefined();
  const disabled = { ...japanese, active: false };
  expect(lessonLanguage([disabled], 'ja-JP')).toBeUndefined();
  expect(suggestedLanguage([disabled], 'ja-JP')).toBe(disabled);
  const italian = suggestedLanguage(settings.languages, 'it-IT');
  expect(italian).toMatchObject({ name: 'Italian', id: 'it' });
  expect(prepareClassroom(settings, italian).languages.map((language) => language.id)).toEqual(['cmn', 'ja', 'it']);
});

it('uses one language-scoped Classroom tag and keeps learner edits across offline merges', () => {
  const ready = prepareClassroom(settings, mandarin);
  expect(prepareClassroom(ready, mandarin)).toBe(ready);
  expect(ready.languages[1]).toBe(japanese);
  expect(classroomTags(ready.languages[0], false)).toEqual(['classroom']);
  const tag = { id: 'my-own', name: 'ClassRoom' };
  const owner = { ...mandarin, tags: [...mandarin.tags, tag] };
  const base = { ...settings, languages: [owner] };
  const used = prepareClassroom(base, owner);
  expect(used.languages[0].tags).toEqual(owner.tags);
  const renamed = owner.tags.map((one) => one === tag ? { ...one, name: 'School' } : one);
  const merged = mergeSettings(base, used, { ...base, languages: [{ ...owner, tags: renamed }] });
  const final = prepareClassroom(merged, owner).languages[0];
  expect(final.tags).toEqual(renamed);
  expect(classroomTags(final, true)).toEqual(['my-own', 'review', 'vocab']);
  const hidden = { ...final, tags: final.tags.map((one) => ({ ...one, removed: one.id !== 'vocab' })) };
  const removed = prepareClassroom({ ...base, languages: [hidden] }, owner).languages[0];
  expect(removed).toBe(hidden);
  expect(classroomTags(removed, true)).toEqual(['vocab']);
  expect(classroomTags(removed, false)).toEqual([]);
});
