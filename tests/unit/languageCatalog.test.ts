import { expect, it } from 'vitest';
import * as catalog from '../../src/lib/languageCatalog';

const languages = Object.values(catalog).find(Array.isArray) as { code: string; name: string; nativeName: string }[];

it('lists each language once, by code and by name', () => {
  expect(languages.length).toBeGreaterThan(50);
  for (const key of ['code', 'name'] as const) {
    expect(new Set(languages.map((language) => language[key].toLowerCase())).size).toBe(languages.length);
  }
  expect(languages.find((language) => language.code === 'ja')?.nativeName).toBe('日本語');
  expect(languages.find((language) => language.code === 'cmn')?.name).toBe('Mandarin');
});
