/**
 * Canonical incident payload for the incident room UI.
 * Prefers RecoveryPlanRecord + Incident; falls back to legacy Analysis JSON.
 */

import { VerificationResultV1Schema, type VerificationResultV1 } from '@latchops/schema';
import prisma from '@/lib/prisma';
import { analyzeSnapshot, parseSnapshot, safeParsePlan, safeParseSignals } from './pipeline';
import type { RecoveryPlanV1, RepoSignalsV1 } from '@latchops/schema';
import { clipEvidenceSide } from '@/lib/review/evidence';
import { detectSecrets, redactText } from '@/lib/review/redact';

export interface IncidentConflictFile {
  id: string;
  path: string;
  hunks: Array<{
    id: string;
    index: number;
    baseText: string;
    oursText: string;
    theirsText: string;
  }>;
}

export interface IncidentPayload {
  id: string;
  title: string | null;
  status: string;
  createdAt: string;
  incidentType: RepoSignalsV1['state'];
  risk: RecoveryPlanV1['risk'] | null;
  reasons: string[];
  summary: string | null;
  branch: { name: string | null; oid: string | null; isDetached: boolean };
  signals: RepoSignalsV1 | null;
  plan: RecoveryPlanV1 | null;
  conflicts: IncidentConflictFile[];
  verification: VerificationResultV1 | null;
  traces: Array<{
    id: string;
    stage: string;
    outputJson: unknown;
    durationMs: number | null;
    success: boolean;
    createdAt: string;
  }>;
  legacyGitSessionId?: string | null;
  organizationId?: string;
}

export async function loadIncidentPayload(incidentId: string): Promise<IncidentPayload | null> {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    include: {
      snapshots: { orderBy: { createdAt: 'desc' }, take: 1 },
      recoveryPlans: {
        where: { isCurrent: true },
        take: 1,
        include: { sourceSnapshot: { select: { snapshotJson: true } } },
      },
      traces: { orderBy: { createdAt: 'asc' } },
      analyses: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: {
          conflictFiles: { include: { hunks: { orderBy: { index: 'asc' } } } },
        },
      },
      verificationRuns: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
  });
  if (!incident) return null;

  const snapshotRecord = incident.snapshots[0];
  const currentPlan = incident.recoveryPlans[0];
  const analysis = incident.analyses[0];

  let signals = currentPlan ? safeParseSignals(currentPlan.signalsJson) : analysis ? safeParseSignals(analysis.signalsJson) : null;
  let plan = currentPlan ? safeParsePlan(currentPlan.planJson) : analysis ? safeParsePlan(analysis.planJson) : null;

  const latestSnapshot = !signals || !plan ? snapshotSafeParse(snapshotRecord?.snapshotJson) : null;
  if (latestSnapshot) {
    const computed = analyzeSnapshot(latestSnapshot);
    signals = signals ?? computed.signals;
    plan = plan ?? computed.plan;
  }

  const storedFiles = analysis?.conflictFiles ?? [];
  const conflictSnapshot = storedFiles.length ? null : snapshotSafeParse(currentPlan?.sourceSnapshot.snapshotJson
    ?? (snapshotRecord?.kind === 'capture' ? snapshotRecord.snapshotJson : undefined));
  const conflicts: IncidentConflictFile[] = storedFiles.length
    ? storedFiles.map((file) => ({
      id: file.id,
      path: safeExcerpt(file.path),
      hunks: file.hunks.map((hunk) => ({
        id: hunk.id,
        index: hunk.index,
        baseText: safeExcerpt(hunk.baseText),
        oursText: safeExcerpt(hunk.oursText),
        theirsText: safeExcerpt(hunk.theirsText),
      })),
    }))
    : (conflictSnapshot?.unmergedFiles ?? []).map((file, fileIndex) => ({
      id: `capture-${fileIndex}`,
      path: safeExcerpt(file.path),
      hunks: file.conflictBlocks.map((block, index) => ({
        id: `capture-${fileIndex}-${index}`,
        index,
        // The legacy field stores surrounding context. The capture has no base blob.
        baseText: safeExcerpt(block.context),
        oursText: safeExcerpt(block.oursContent),
        theirsText: safeExcerpt(block.theirsContent),
      })),
    }));

  return {
    id: incident.id,
    title: incident.title,
    status: incident.status,
    createdAt: incident.createdAt.toISOString(),
    incidentType: signals?.state ?? (incident.incidentType as RepoSignalsV1['state']) ?? 'unknown',
    risk: plan?.risk ?? (incident.risk as RecoveryPlanV1['risk'] | null) ?? null,
    reasons: signals?.reasons ?? [],
    summary: plan?.summary ?? incident.summary ?? analysis?.summary ?? null,
    branch: {
      name: signals?.branch.name ?? null,
      oid: signals?.branch.oid ?? null,
      isDetached: signals?.branch.isDetached ?? false,
    },
    signals,
    plan,
    conflicts,
    verification: latestVerification(incident),
    traces: incident.traces.map((t) => ({
      id: t.id,
      stage: t.stage,
      outputJson: t.outputJson,
      durationMs: t.durationMs,
      success: t.success,
      createdAt: t.createdAt.toISOString(),
    })),
    legacyGitSessionId: incident.legacyGitSessionId,
    organizationId: incident.organizationId,
  };
}

function safeExcerpt(value: string): string {
  const { text } = redactText(value);
  return detectSecrets(text).length ? '[REDACTED]' : clipEvidenceSide(text).text;
}

function latestVerification(incident: {
  verificationRuns: Array<{ resultJson: unknown }>;
  traces: Array<{ stage: string; outputJson: unknown; createdAt: Date }>;
}): VerificationResultV1 | null {
  for (const run of incident.verificationRuns) {
    const parsed = VerificationResultV1Schema.safeParse(run.resultJson);
    if (parsed.success) return parsed.data;
  }
  const verifyTraces = incident.traces
    .filter((t) => t.stage === 'verification_completed')
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  for (const t of verifyTraces) {
    const parsed = VerificationResultV1Schema.safeParse(t.outputJson);
    if (parsed.success) return parsed.data;
  }
  return null;
}

function snapshotSafeParse(json: unknown) {
  try {
    return parseSnapshot(json);
  } catch {
    return null;
  }
}
