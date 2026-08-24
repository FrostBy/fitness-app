import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import ru from './locales/ru.json';

export const LANGUAGES = ['en', 'ru'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Each language is named in itself — a switch is useless in a language you cannot read. */
export const LANGUAGE_LABELS: Record<Language, string> = {
  en: 'English',
  ru: 'Русский',
};

const KEY = 'lang';

function isLanguage(value: string | null): value is Language {
  return LANGUAGES.includes(value as Language);
}

/** Stored choice first, then the browser's preference, then English. */
function initialLanguage(): Language {
  const stored = localStorage.getItem(KEY);
  if (isLanguage(stored)) return stored;
  const browser = navigator.language.split('-')[0];
  return isLanguage(browser) ? browser : 'en';
}

const language = initialLanguage();
document.documentElement.lang = language;

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ru: { translation: ru },
  },
  lng: language,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

/**
 * Switch the UI language. Also updates <html lang> — exercise names and
 * instructions come from the API per language, so the choice has to persist.
 */
export function setLanguage(next: Language): void {
  localStorage.setItem(KEY, next);
  document.documentElement.lang = next;
  void i18n.changeLanguage(next);
}

export default i18n;
