import type { PrismaClient } from '@prisma/review-client';
import { appendAudit } from './audit';

/** How often the owning process refreshes a running attempt. */
export const HEARTBEAT_INTERVAL_MS = 10_000;
/**
 * Missed-heartbeat window. A live owner refreshes inside this window, so a long Git run is not abandoned
 * merely because it started a long time ago.
 */
export const EXECUTION_LEASE_MS = 45_000;
/** Hard stop. A process that keeps heartbeating past this bound is still closed as uncertain. */
export const MAX_EXECUTION_MS = 10 * 60 * 1000;
/** Maintenance sweeps are bounded. Opening one review does not scan every incident. */
export const SWEEP_BATCH_LIMIT = 20;

export const UNCERTAIN_REASON =
  'previous attempt outcome is unknown; capture fresh evidence and approve a new review';

const OPEN_STATES = ['reserved', 'running'] as const;

export function abandonedAttemptAction(
  attempt: { state: string; commandsStarted: boolean; heartbeatAt: Date; commandMarkedAt?: Date | null },
  now: Date,
  leaseMs: number,
  maxExecutionMs: number = MAX_EXECUTION_MS,
): 'release' | 'uncertain' | null {
  if (attempt.state !== 'reserved' && attempt.state !== 'running') return null;
  const mayHaveRun = attempt.commandsStarted || attempt.state === 'running';
  if (mayHaveRun && attempt.commandMarkedAt && now.getTime() - attempt.commandMarkedAt.getTime() >= maxExecutionMs) {
    return 'uncertain';
  }
  if (now.getTime() - attempt.heartbeatAt.getTime() < leaseMs) return null;
  if (mayHaveRun) return 'uncertain';
  return 'release';
}

type AttemptTx = Pick<PrismaClient, 'executionAttempt' | 'executionRecord' | 'reviewIncident' | 'reviewAuditEvent'>;

export interface TerminalExecutionWrite {
  id: string;
  incidentId: string;
  decisionId: string | null;
  actorId: string;
  authorized: boolean;
  authJson: string;
  verdict: string;
  resultJson: string | null;
}

/**
 * Move an open attempt and its incident together. The execution row is inserted only after the attempt
 * compare-and-set wins. A lost race commits nothing.
 */
export async function persistTerminalAttempt(
  tx: AttemptTx,
  input: {
    attemptId: string;
    incidentId: string;
    fromStates: Array<(typeof OPEN_STATES)[number]>;
    /** When set, the compare-and-set also requires this commandsStarted value. */
    commandsStarted?: boolean;
    /** Fences the write to the worker that was allowed to run Git. */
    ownerToken?: string;
    /** Re-check that the heartbeat is still at or before this instant. */
    heartbeatNotAfter?: Date;
    /** Re-check that the command flag is still at or before this instant. */
    commandMarkedNotAfter?: Date;
    attemptState: string;
    incidentStatus: string;
    actorId: string;
    auditAction: string;
    auditPayload: unknown;
    decisionId?: string | null;
    executionId?: string | null;
    errorMessage?: string | null;
    execution?: TerminalExecutionWrite | null;
  },
): Promise<'settled' | 'lost'> {
  const stale: Array<{ heartbeatAt: { lte: Date } } | { commandMarkedAt: { lte: Date } }> = [];
  if (input.heartbeatNotAfter) stale.push({ heartbeatAt: { lte: input.heartbeatNotAfter } });
  if (input.commandMarkedNotAfter) stale.push({ commandMarkedAt: { lte: input.commandMarkedNotAfter } });
  const attempt = await tx.executionAttempt.updateMany({
    where: {
      id: input.attemptId,
      state: { in: input.fromStates },
      ...(input.commandsStarted !== undefined ? { commandsStarted: input.commandsStarted } : {}),
      ...(input.ownerToken ? { ownerToken: input.ownerToken } : {}),
      ...(stale.length === 1 ? stale[0] : stale.length > 1 ? { OR: stale } : {}),
    },
    data: {
      state: input.attemptState,
      decisionId: input.decisionId ?? null,
      executionId: input.executionId ?? null,
      errorMessage: input.errorMessage ?? null,
    },
  });
  if (attempt.count !== 1) return 'lost';
  if (input.execution) await tx.executionRecord.create({ data: input.execution });
  const incident = await tx.reviewIncident.updateMany({
    where: { id: input.incidentId, status: 'executing' },
    data: { status: input.incidentStatus },
  });
  if (incident.count !== 1) throw new Error('incident was not in executing');
  await appendAudit(tx, {
    incidentId: input.incidentId,
    actorId: input.actorId,
    action: input.auditAction,
    payload: input.auditPayload,
  });
  return 'settled';
}

/** Returns true only when this owner still holds a running attempt. */
export async function renewAttemptHeartbeat(
  db: PrismaClient,
  attemptId: string,
  ownerToken: string,
  now: Date = new Date(),
): Promise<boolean> {
  const { count } = await db.executionAttempt.updateMany({
    where: { id: attemptId, ownerToken, state: 'running' },
    data: { heartbeatAt: now },
  });
  return count === 1;
}

/**
 * Close attempts whose owner stopped heartbeating, or that exceeded the hard bound.
 * Pass `incidentId` for a review page. Omit it to sweep at most `limit` oldest open attempts.
 * Git is never invoked here.
 */
export async function reconcileExecutionAttempts(
  db: PrismaClient,
  opts: {
    now?: Date;
    leaseMs?: number;
    maxExecutionMs?: number;
    actorId?: string;
    incidentId?: string;
    limit?: number;
    /** Test seam. Runs after the stale read and before the terminal compare-and-set. */
    beforeTerminalWrite?: (attemptId: string) => Promise<void>;
  } = {},
): Promise<{ released: number; uncertain: number }> {
  const now = opts.now ?? new Date();
  const leaseMs = opts.leaseMs ?? EXECUTION_LEASE_MS;
  const maxExecutionMs = opts.maxExecutionMs ?? MAX_EXECUTION_MS;
  const actorId = opts.actorId ?? 'system';
  const open = await db.executionAttempt.findMany({
    where: {
      state: { in: [...OPEN_STATES] },
      ...(opts.incidentId ? { incidentId: opts.incidentId } : {}),
    },
    orderBy: { heartbeatAt: 'asc' },
    ...(opts.incidentId ? {} : { take: opts.limit ?? SWEEP_BATCH_LIMIT }),
  });
  let released = 0;
  let uncertain = 0;
  for (const attempt of open) {
    const action = abandonedAttemptAction(attempt, now, leaseMs, maxExecutionMs);
    if (!action) continue;
    if (opts.beforeTerminalWrite) await opts.beforeTerminalWrite(attempt.id);
    const heartbeatNotAfter = new Date(now.getTime() - leaseMs);
    const commandMarkedNotAfter = new Date(now.getTime() - maxExecutionMs);
    const applied = await db.$transaction(async (tx) => {
      if (action === 'release') {
        return persistTerminalAttempt(tx, {
          attemptId: attempt.id,
          incidentId: attempt.incidentId,
          fromStates: [...OPEN_STATES],
          commandsStarted: false,
          heartbeatNotAfter,
          attemptState: 'blocked',
          incidentStatus: attempt.previousStatus,
          actorId,
          auditAction: 'execution.failed',
          auditPayload: { attemptId: attempt.id, reason: 'abandoned before any isolated command' },
          errorMessage: 'abandoned before any isolated command',
        });
      }
      return persistTerminalAttempt(tx, {
        attemptId: attempt.id,
        incidentId: attempt.incidentId,
        fromStates: [...OPEN_STATES],
        heartbeatNotAfter,
        commandMarkedNotAfter,
        attemptState: 'uncertain',
        incidentStatus: 'uncertain',
        actorId,
        auditAction: 'execution.uncertain',
        auditPayload: { attemptId: attempt.id, reason: UNCERTAIN_REASON },
        errorMessage: 'attempt ended without a saved result; commands were not rerun',
      });
    });
    if (applied !== 'settled') continue;
    if (action === 'release') released += 1;
    else uncertain += 1;
  }
  return { released, uncertain };
}
