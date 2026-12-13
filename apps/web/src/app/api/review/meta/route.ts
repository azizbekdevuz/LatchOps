import { publicActors, usingDemoActors } from '@/lib/review/actors';
import { actorOf, handle } from '@/lib/review/http';
import { localReviewModelUrl, runtimeReviewProvider } from '@/lib/review/runtime-explanation';
import { REVIEW_SCENARIOS } from '@/lib/review/scenarios';
import { listReviews } from '@/lib/review/review-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function modelStatus(model: string): Promise<{ reachable: boolean; modelPresent: boolean }> {
  try {
    const response = await fetch(`${localReviewModelUrl()}/api/tags`, { signal: AbortSignal.timeout(1500), redirect: 'error' });
    if (!response.ok) return { reachable: false, modelPresent: false };
    const json = (await response.json()) as { models?: Array<{ name: string }> };
    return { reachable: true, modelPresent: (json.models ?? []).some((m) => m.name === model) };
  } catch {
    return { reachable: false, modelPresent: false };
  }
}

export async function GET(request: Request) {
  return handle(request, async () => {
    const provider = runtimeReviewProvider();
    const demo = usingDemoActors();
    const actor = actorOf(request);
    const [reviews, status] = await Promise.all([demo || actor ? listReviews() : [],
      provider.local ? modelStatus(provider.model) : { reachable: false, modelPresent: false, configured: provider.configured }]);
    return {
      actors: publicActors(),
      demoActors: demo,
      actor,
      provider: { id: provider.id, model: provider.model, local: provider.local, ...status },
      scenarios: REVIEW_SCENARIOS.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description,
        category: s.category,
        selectedAlternativeId: s.selectedAlternativeId,
        expectedVerdict: s.expected.verdict,
      })),
      reviews: reviews.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        source: r.source,
        requestedBy: r.requestedBy,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  });
}
