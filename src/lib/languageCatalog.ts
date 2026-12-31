import { recommendedTags, type Language } from '../../shared/settings.ts';

const COLORS = ['#c0564a', '#d99a3d', '#5b8a72', '#4f7ea8', '#a2659b', '#8a6b4a', '#7a8f3c', '#c97a5b'];
export const newLanguage = (id: string, name: string, nativeName: string, count: number): Language => ({
  id, name, nativeName, color: COLORS[count % COLORS.length], active: true, tags: recommendedTags(id),
});

export interface LanguageCatalogEntry {
  code: string;
  name: string;
  nativeName: string;
}

/** Common learning languages, with custom BCP-47 entry available for the rest. */
export const LANGUAGE_CATALOG: readonly LanguageCatalogEntry[] = [
  ['ar', 'Arabic', 'العربية'], ['hy', 'Armenian', 'Հայերեն'],
  ['bn', 'Bengali', 'বাংলা'], ['bg', 'Bulgarian', 'Български'],
  ['ca', 'Catalan', 'Català'], ['zh', 'Chinese', '中文'],
  ['cmn', 'Mandarin', '普通话'],
  ['hr', 'Croatian', 'Hrvatski'], ['cs', 'Czech', 'Čeština'],
  ['da', 'Danish', 'Dansk'], ['nl', 'Dutch', 'Nederlands'],
  ['en', 'English', 'English'], ['et', 'Estonian', 'Eesti'],
  ['fi', 'Finnish', 'Suomi'], ['fr', 'French', 'Français'],
  ['ka', 'Georgian', 'ქართული'], ['de', 'German', 'Deutsch'],
  ['el', 'Greek', 'Ελληνικά'], ['gu', 'Gujarati', 'ગુજરાતી'],
  ['he', 'Hebrew', 'עברית'], ['hi', 'Hindi', 'हिन्दी'],
  ['hu', 'Hungarian', 'Magyar'], ['is', 'Icelandic', 'Íslenska'],
  ['id', 'Indonesian', 'Bahasa Indonesia'], ['ga', 'Irish', 'Gaeilge'],
  ['it', 'Italian', 'Italiano'], ['ja', 'Japanese', '日本語'],
  ['kn', 'Kannada', 'ಕನ್ನಡ'], ['kk', 'Kazakh', 'Қазақ тілі'],
  ['ko', 'Korean', '한국어'], ['lv', 'Latvian', 'Latviešu'],
  ['lt', 'Lithuanian', 'Lietuvių'], ['ms', 'Malay', 'Bahasa Melayu'],
  ['ml', 'Malayalam', 'മലയാളം'], ['mr', 'Marathi', 'मराठी'],
  ['ne', 'Nepali', 'नेपाली'], ['no', 'Norwegian', 'Norsk'],
  ['fa', 'Persian', 'فارسی'], ['pl', 'Polish', 'Polski'],
  ['pt', 'Portuguese', 'Português'], ['pa', 'Punjabi', 'ਪੰਜਾਬੀ'],
  ['ro', 'Romanian', 'Română'], ['ru', 'Russian', 'Русский'],
  ['sr', 'Serbian', 'Српски'], ['sk', 'Slovak', 'Slovenčina'],
  ['sl', 'Slovenian', 'Slovenščina'], ['es', 'Spanish', 'Español'],
  ['sw', 'Swahili', 'Kiswahili'], ['sv', 'Swedish', 'Svenska'],
  ['ta', 'Tamil', 'தமிழ்'], ['te', 'Telugu', 'తెలుగు'],
  ['th', 'Thai', 'ไทย'], ['tr', 'Turkish', 'Türkçe'],
  ['uk', 'Ukrainian', 'Українська'], ['ur', 'Urdu', 'اردو'],
  ['uz', 'Uzbek', 'Oʻzbekcha'], ['vi', 'Vietnamese', 'Tiếng Việt'],
  ['cy', 'Welsh', 'Cymraeg'], ['yo', 'Yoruba', 'Yorùbá'],
].map(([code, name, nativeName]) => ({ code, name, nativeName }));
