import type { RecoveryPlanV1, RepoSignalsV1 } from '@latchops/schema';
import { verifyAuditChain } from './audit';
import { reviewDb } from './db';
import { ReviewError } from './errors';
import { reconcileExecutionAttempts } from './lifecycle';
import { prepareRuntimeExplanation } from './runtime-explanation';
import { renderStructuredExplanation } from './structured-pipeline';
import type { EvidenceSnapshot, RedactionReport, ValidationReport } from './types';

export async function listReviews() {
  const db = await reviewDb();
  return db.reviewIncident.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
}

export async function getReview(incidentId: string) {
  const db = await reviewDb();
  await reconcileExecutionAttempts(db, { incidentId });
  const incident = await db.reviewIncident.findUnique({
    where: { id: incidentId },
    include: {
      snapshots: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] },
      consents: { orderBy: { grantedAt: 'desc' } },
      explanations: { orderBy: { createdAt: 'desc' } },
      decisions: { orderBy: { createdAt: 'desc' } },
      executions: { orderBy: { createdAt: 'desc' } },
      attempts: { orderBy: { createdAt: 'desc' } },
      audit: { orderBy: { seq: 'asc' } },
    },
  });
  if (!incident) throw new ReviewError('Incident not found', 404);
  const snapshot = incident.snapshots[0];
  const chain = await verifyAuditChain(db, incidentId);
  const evidence = JSON.parse(snapshot.evidenceJson) as EvidenceSnapshot;
  let evidenceInspection: string;
  try {
    const { context } = prepareRuntimeExplanation(incidentId + ':' + snapshot.evidenceHash, evidence, 'direct');
    evidenceInspection = renderStructuredExplanation(context, { status: 'rejected', schemaValid: false, reasons: [] });
  } catch {
    evidenceInspection = 'A safe structured view could not be prepared. Recapture locally before relying on this evidence.';
  }
  return {
    evidenceInspection,
    incident: {
      id: incident.id,
      title: incident.title,
      source: incident.source,
      scenarioId: incident.scenarioId,
      incidentType: incident.incidentType,
      requestedBy: incident.requestedBy,
      status: incident.status,
      createdAt: incident.createdAt.toISOString(),
    },
    snapshot: {
      id: snapshot.id,
      evidenceHash: snapshot.evidenceHash,
      planHash: snapshot.planHash,
      evidence,
      plan: JSON.parse(snapshot.planJson) as RecoveryPlanV1,
      signals: JSON.parse(snapshot.signalsJson) as RepoSignalsV1,
      redaction: JSON.parse(snapshot.redactionJson) as RedactionReport,
    },
    consents: incident.consents.map((c) => ({
      id: c.id,
      provider: c.provider,
      model: c.model,
      snapshotId: c.snapshotId,
      actorId: c.actorId,
      evidenceHash: c.evidenceHash,
      grantedAt: c.grantedAt.toISOString(),
      revokedAt: c.revokedAt?.toISOString() ?? null,
    })),
    explanations: incident.explanations.map((e) => ({
      id: e.id,
      mode: e.mode,
      provider: e.provider,
      model: e.model,
      status: e.status,
      output: e.outputJson ? JSON.parse(e.outputJson) : null,
      rawOutput: e.rawOutput,
      validation: JSON.parse(e.validationJson) as ValidationReport,
      contextIds: JSON.parse(e.retrievedIds) as string[],
      promptTokens: e.promptTokens,
      outputTokens: e.outputTokens,
      latencyMs: e.latencyMs,
      errorMessage: e.errorMessage,
      createdAt: e.createdAt.toISOString(),
    })),
    decisions: incident.decisions.map((d) => ({
      id: d.id,
      decision: d.decision,
      selectedAlternativeId: d.selectedAlternativeId,
      actorId: d.actorId,
      actorRole: d.actorRole,
      reason: d.reason,
      explanationId: d.explanationId,
      evidenceHash: d.evidenceHash,
      createdAt: d.createdAt.toISOString(),
      expiresAt: d.expiresAt.toISOString(),
    })),
    executions: incident.executions.map((x) => ({
      id: x.id,
      actorId: x.actorId,
      authorized: x.authorized,
      verdict: x.verdict,
      auth: JSON.parse(x.authJson),
      result: x.resultJson ? JSON.parse(x.resultJson) : null,
      createdAt: x.createdAt.toISOString(),
    })),
    attempts: incident.attempts.map((attempt) => ({
      id: attempt.id,
      state: attempt.state,
      commandsStarted: attempt.commandsStarted,
      errorMessage: attempt.errorMessage,
      executionId: attempt.executionId,
      createdAt: attempt.createdAt.toISOString(),
      updatedAt: attempt.updatedAt.toISOString(),
    })),
    audit: incident.audit.map((a) => ({
      seq: a.seq,
      at: a.at.toISOString(),
      actorId: a.actorId,
      action: a.action,
      payload: JSON.parse(a.payload),
      hash: a.hash,
      prevHash: a.prevHash,
    })),
    chain,
  };
}

export type ReviewDetail = Awaited<ReturnType<typeof getReview>>;
