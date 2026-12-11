import { ko } from './messages';

export const LOCALE_COOKIE = 'latchops_locale';
export type Locale = 'ko' | 'en';
export type Message = keyof typeof ko;
export type Translate = (message: Message) => string;

export function readLocale(value: string | undefined): Locale {
  return value === 'en' ? 'en' : 'ko';
}

export function translator(locale: Locale): Translate {
  return (message) => locale === 'ko' ? ko[message] : message;
}

/** Translate known application labels while preserving repository and account data. */
export function localizeLabel(locale: Locale, label: string): string {
  return locale === 'ko' && Object.hasOwn(ko, label) ? ko[label as Message] : label;
}
