import { cookies } from 'next/headers';
import { LOCALE_COOKIE, readLocale, translator } from './locale';

export async function getUiLocale() {
  return readLocale((await cookies()).get(LOCALE_COOKIE)?.value);
}

export async function getServerT() {
  return translator(await getUiLocale());
}
