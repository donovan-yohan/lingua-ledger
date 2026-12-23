export interface Language {
  /** Lowercase language code, such as "ja", or a custom one. */
  id: string;
  name: string;
  nativeName: string;
  color: string;
  active: boolean;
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
