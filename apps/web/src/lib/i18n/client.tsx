'use client';

import { createContext, useContext, useMemo, useTransition, type ReactNode } from 'react';
import { localizeLabel, translator, type Locale } from './locale';
import { setUiLocale } from './action';

const LocaleContext = createContext<Locale>('ko');

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  return useContext(LocaleContext);
}

export function useT() {
  const locale = useLocale();
  return useMemo(() => translator(locale), [locale]);
}

export function useUiLabel() {
  const locale = useLocale();
  return useMemo(() => (value: string) => localizeLabel(locale, value), [locale]);
}

export function LanguageSwitch() {
  const locale = useLocale();
  const t = useT();
  const [isPending, startTransition] = useTransition();
  return (
    <select
      aria-label={t('Language')}
      value={locale}
      disabled={isPending}
      className="min-h-11 shrink-0 rounded-lg border border-border-color bg-bg-secondary px-2 text-sm text-text-primary"
      onChange={(event) => {
        const next = event.target.value;
        if ((next !== 'en' && next !== 'ko') || next === locale) return;
        startTransition(() => setUiLocale(next));
      }}
    >
      <option value="ko" lang="ko">한국어</option>
      <option value="en" lang="en">English</option>
    </select>
  );
}
