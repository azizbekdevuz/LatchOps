import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Header } from '@/components/Header';
import { getServerT } from '@/lib/i18n/server';
import { isReviewEnabled } from '@/lib/review/enabled';
import { ReviewRoom } from './review-room';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return { title: t('Recovery review') + ' · LatchOps' };
}

export default async function ReviewRoomPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isReviewEnabled()) notFound();
  const { id } = await params;
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen bg-bg-primary">
      <Header />
      <ReviewRoom id={id} />
    </main>
  );
}
