import type { PrismaClient } from '@prisma/review-client';
import { appendAudit } from './audit';

/** A live attempt older than this is treated as abandoned. Long Git runs stay inside the lease. */
export const EXECUTION_LEASE_MS = 15 * 60 * 1000;

export const UNCERTAIN_REASON =
  'previous attempt outcome is unknown; capture fresh evidence and approve a new review';

const OPEN_STATES = ['reserved', 'running'] as const;

export function abandonedAttemptAction(
  attempt: { state: string; commandsStarted: boolean; heartbeatAt: Date },
  now: Date,
  leaseMs: number,
): 'release' | 'uncertain' | null {
  if (attempt.state !== 'reserved' && attempt.state !== 'running') return null;
  if (now.getTime() - attempt.heartbeatAt.getTime() < leaseMs) return null;
  // `running` is written in the same commit as commandsStarted. Either signal means Git may have started.
  if (attempt.commandsStarted || attempt.state === 'running') return 'uncertain';
  return 'release';
}

/**
 * Close attempts whose worker disappeared. Commands are never replayed.
 * A pre-command reservation returns to its previous incident status.
 * Anything that might have touched Git becomes `uncertain` and needs a new review.
 */
export async function reconcileExecutionAttempts(
  db: PrismaClient,
  opts: { now?: Date; leaseMs?: number; actorId?: string } = {},
): Promise<{ released: number; uncertain: number }> {
  const now = opts.now ?? new Date();
  const leaseMs = opts.leaseMs ?? EXECUTION_LEASE_MS;
  const actorId = opts.actorId ?? 'system';
  const open = await db.executionAttempt.findMany({ where: { state: { in: [...OPEN_STATES] } } });
  let released = 0;
  let uncertain = 0;
  for (const attempt of open) {
    const action = abandonedAttemptAction(attempt, now, leaseMs);
    if (!action) continue;
    const applied = await db.$transaction(async (tx) => {
      if (action === 'release') {
        const { count } = await tx.executionAttempt.updateMany({
          where: { id: attempt.id, state: { in: [...OPEN_STATES] }, commandsStarted: false },
          data: { state: 'blocked', errorMessage: 'abandoned before any isolated command' },
        });
        if (count !== 1) return false;
        await tx.reviewIncident.updateMany({
          where: { id: attempt.incidentId, status: 'executing' },
          data: { status: attempt.previousStatus },
        });
        await appendAudit(tx, {
          incidentId: attempt.incidentId,
          actorId,
          action: 'execution.failed',
          payload: { attemptId: attempt.id, reason: 'abandoned before any isolated command' },
        });
        return true;
      }
      const { count } = await tx.executionAttempt.updateMany({
        where: { id: attempt.id, state: { in: [...OPEN_STATES] } },
        data: {
          state: 'uncertain',
          errorMessage: 'attempt ended without a saved result; commands were not rerun',
        },
      });
      if (count !== 1) return false;
      await tx.reviewIncident.updateMany({
        where: { id: attempt.incidentId, status: 'executing' },
        data: { status: 'uncertain' },
      });
      await appendAudit(tx, {
        incidentId: attempt.incidentId,
        actorId,
        action: 'execution.uncertain',
        payload: { attemptId: attempt.id, reason: UNCERTAIN_REASON },
      });
      return true;
    });
    if (!applied) continue;
    if (action === 'release') released += 1;
    else uncertain += 1;
  }
  return { released, uncertain };
}
