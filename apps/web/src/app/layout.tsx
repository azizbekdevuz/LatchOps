import type { Metadata } from 'next';
import { Inter, Space_Grotesk, JetBrains_Mono } from 'next/font/google';
import { Providers } from '@/components/Providers';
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

function metadataBaseFromAuth(): URL | undefined {
  const raw = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  if (!raw) return undefined;
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

export const metadata: Metadata = {
  metadataBase: metadataBaseFromAuth(),
  title: 'LatchOps — AI agent safety layer for Git & CI/CD resilience',
  description:
    'LatchOps detects dangerous repository states and produces deterministic recovery plans with explicit undo paths via git reflog.',
  openGraph: {
    title: 'LatchOps',
    description: 'Evidence-backed Git recovery.',
    images: [{ url: '/brand/latchops-lockup-on-dark.png', width: 1966, height: 738, alt: 'LatchOps. Evidence-backed Git recovery.' }],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${grotesk.variable} ${jetbrains.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
