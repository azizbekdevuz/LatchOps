'use client';

import { SessionProvider } from 'next-auth/react';
import { createContext, useContext } from 'react';
import { LocaleProvider } from '@/lib/i18n/client';
import type { Locale } from '@/lib/i18n/locale';

const ReviewEnabledContext = createContext(true);
export const useReviewEnabled = () => useContext(ReviewEnabledContext);

export function Providers({ locale, reviewEnabled, children }: { locale: Locale; reviewEnabled: boolean; children: React.ReactNode }) {
  return (
    <LocaleProvider locale={locale}>
      <ReviewEnabledContext.Provider value={reviewEnabled}><SessionProvider>{children}</SessionProvider></ReviewEnabledContext.Provider>
    </LocaleProvider>
  );
}
