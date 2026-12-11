import { actorOf, handle, readJson } from '@/lib/review/http';
import { runtimeReviewProvider } from '@/lib/review/runtime-explanation';
import { grantConsent, revokeConsent, ReviewError } from '@/lib/review/service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(request, async () => {
    const { id } = await params;
    const body = await readJson(request);
    if (body.action === 'grant') {
      const provider = runtimeReviewProvider();
      await grantConsent(actorOf(request), id, provider.id, provider.local ? undefined : {
        provider: body.provider, model: body.model, evidenceHash: body.evidenceHash, snapshotId: body.snapshotId,
      });
      return { ok: true };
    }
    if (body.action === 'revoke') {
      await revokeConsent(actorOf(request), id);
      return { ok: true };
    }
    throw new ReviewError('action must be grant or revoke', 400);
  });
}
