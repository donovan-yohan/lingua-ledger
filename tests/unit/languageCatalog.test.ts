import { describe, expect, it } from 'vitest';

import { LANGUAGE_CATALOG } from '../../src/lib/languageCatalog';

const migrationModules = import.meta.glob('../../supabase/migrations/*.sql', {
  eager: true,
  import: 'default',
  query: '?raw',
}) as Record<string, string>;

const seededLanguageCodes = (): Set<string> => {
  const sql = Object.entries(migrationModules)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, contents]) => contents)
    .join('\n');

  return new Set(
    [...sql.matchAll(/\('([a-z]{2,8}(?:-[a-z0-9]{1,8})*)',\s*'[^']+',\s*'[^']+',\s*'[^']*'\)/g)]
      .map((match) => match[1]),
  );
};

describe('language catalog contract', () => {
  it('has unique codes and every frontend option is seeded for hosted accounts', () => {
    const frontendCodes = LANGUAGE_CATALOG.map((language) => language.code);
    const hostedCodes = seededLanguageCodes();

    expect(new Set(frontendCodes).size).toBe(frontendCodes.length);
    expect(frontendCodes.filter((code) => !hostedCodes.has(code))).toEqual([]);
  });

  it('keeps generic Chinese distinct from the Mandarin-specific hosted entry', () => {
    const hostedCodes = seededLanguageCodes();

    expect(LANGUAGE_CATALOG).toContainEqual({
      code: 'zh',
      name: 'Chinese',
      nativeName: '中文',
    });
    expect(hostedCodes.has('zh')).toBe(true);
    expect(hostedCodes.has('cmn')).toBe(true);
  });
});
