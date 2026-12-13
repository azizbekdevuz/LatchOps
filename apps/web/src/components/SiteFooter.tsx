import Link from 'next/link';
import { BrandLogo } from './BrandLogo';
import type { Translate } from '@/lib/i18n/locale';

export function SiteFooter({ t }: { t: Translate }) {
  return (
    <footer className="border-t border-border-color">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-5 px-6 py-8 sm:flex-row">
        <div className="flex flex-col items-center gap-2 sm:items-start">
          <BrandLogo className="h-7 w-auto" />
          <p className="font-mono text-xs text-text-muted">{t('Evidence-backed Git recovery')}</p>
        </div>
        <nav aria-label={t('Site policies')} className="flex flex-wrap justify-center gap-x-6">
          <Link className="inline-flex min-h-11 items-center text-sm" href="/privacy">{t('Privacy policy')}</Link>
          <Link className="inline-flex min-h-11 items-center text-sm" href="/terms">{t('Terms of use')}</Link>
        </nav>
      </div>
    </footer>
  );
}
