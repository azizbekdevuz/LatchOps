import type { Metadata } from 'next';
import { Inter, Space_Grotesk, JetBrains_Mono } from 'next/font/google';
import { Providers } from '@/components/Providers';
import { requireConfiguredAuthUrl } from '@/lib/auth-origin';
import { getUiLocale } from '@/lib/i18n/server';
import { translator } from '@/lib/i18n/locale';
import { isReviewEnabled } from '@/lib/review/enabled';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const grotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-grotesk',
  display: 'swap',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains',
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const t = translator(await getUiLocale());
  return {
    metadataBase: requireConfiguredAuthUrl(),
    title: 'LatchOps · ' + t('Git recovery with evidence'),
    description: t('AI-assisted Git conflict review and recovery with cited evidence and human approval.'),
    openGraph: {
      title: 'LatchOps',
      description: t('Evidence-backed Git recovery'),
      images: [{ url: '/brand/latchops-lockup-on-dark.png', width: 1966, height: 738, alt: t('Evidence-backed Git recovery') }],
    },
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getUiLocale();
  const t = translator(locale);
  return (
    <html lang={locale} className={`${inter.variable} ${grotesk.variable} ${jetbrains.variable}`}>
      <body>
        <a className="skip-link" href="#main-content">{t('Skip to content')}</a>
        <Providers locale={locale} reviewEnabled={isReviewEnabled()}>{children}</Providers>
      </body>
    </html>
  );
}
