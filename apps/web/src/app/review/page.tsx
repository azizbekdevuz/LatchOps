import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Header } from '@/components/Header';
import { getServerT } from '@/lib/i18n/server';
import { isReviewEnabled } from '@/lib/review/enabled';
import { ReviewHome } from './review-home';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return { title: t('Recovery review') + ' · LatchOps' };
}

export default function ReviewPage() {
  if (!isReviewEnabled()) notFound();
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen bg-bg-primary">
      <Header />
      <ReviewHome />
    </main>
  );
}
