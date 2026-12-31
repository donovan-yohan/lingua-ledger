import { useState } from 'react';
import type { Language } from '../../shared/settings.ts';
import { LANGUAGE_CATALOG, newLanguage } from '../lib/languageCatalog';
import { Button } from './controls';

const COMMON = ['ja', 'cmn', 'es', 'fr', 'ko', 'de', 'it', 'pt'];

/** Pick from the catalog, or add a language it does not know. */
export const LanguagePicker = ({ chosen, onAdd }: { chosen: Language[]; onAdd: (language: Language) => void }) => {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const available = LANGUAGE_CATALOG.filter(({ code }) => !chosen.some((language) => language.id === code));
  const matches = query
    ? available
        .filter(({ code, name, nativeName }) => code === query || `${name} ${nativeName}`.toLowerCase().includes(query))
        .slice(0, 8)
    : COMMON.flatMap((code) => available.find((language) => language.code === code) ?? []);
  const known = [...chosen, ...LANGUAGE_CATALOG].some((language) => language.name.toLowerCase() === query);
  const add = (id: string, name: string, nativeName: string): void => {
    onAdd(newLanguage(id, name, nativeName, chosen.length));
    setSearch('');
  };
  return (
    <div className="picker">
      <input type="search" aria-label="Find a language" placeholder="Find a language" value={search} maxLength={60} onChange={(event) => setSearch(event.target.value)} />
      <div className="chips">
        {matches.map(({ code, name, nativeName }) => (
          <Button key={code} look="soft" onClick={() => add(code, name, nativeName)}>{name}</Button>
        ))}
        {query && !known && (
          <Button icon="plus" look="soft" onClick={() => add(`x-${crypto.randomUUID().slice(0, 8)}`, search.trim(), '')}>
            Add “{search.trim()}”
          </Button>
        )}
      </div>
    </div>
  );
};
