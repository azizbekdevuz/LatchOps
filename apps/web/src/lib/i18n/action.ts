'use server';

import { cookies } from 'next/headers';
import { LOCALE_COOKIE } from './locale';

export async function setUiLocale(locale: string) {
  if (locale !== 'en' && locale !== 'ko') return;

  // Updating cookies in a Server Action also invalidates prefetched Router Cache entries.
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    httpOnly: true,
  });
}
