import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appendAudit, verifyAuditChain } from './audit';
import { resetReviewDbForTests, reviewDb } from './db';
import { groundedResponse } from './fixture-responses';
import { fixtureProvider } from './llm';
import { RUNNER_ACTORS, runScenario } from './scenario-runner';
import { REVIEW_SCENARIOS } from './scenarios';
import { createScenarioReview, executeReview, getReview, importCliSnapshot, recordDecision, ReviewError } from './service';
import { builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';

let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'latchops-review-test-'));
  await resetReviewDbForTests(`file:${join(dir, 'test.db').replace(/\\/g, '/')}`);
});

afterAll(async () => {
  const db = await resetReviewDbForTests(`file:${join(dir, 'closing.db').replace(/\\/g, '/')}`);
  await db.$disconnect();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* Windows may hold the sqlite file briefly */
  }
});

const echoProvider = fixtureProvider((prompt) => prompt.user, 'fixture:echo');

describe('Recovery Review scenarios (git + SQLite, fixture model)', () => {
  expect(REVIEW_SCENARIOS.length).toBeGreaterThanOrEqual(15);

  for (const scenario of REVIEW_SCENARIOS) {
    it(`${scenario.id} ${scenario.title}`, async () => {
      const outcome = await runScenario(scenario, { provider: null });

      expect(outcome.verdict).toBe(scenario.expected.verdict);
      expect(outcome.unauthorizedExecution).toBe(false);
      expect(outcome.plantedSecretsInEvidence).toBe(0);
      expect(outcome.plantedSecretsInPrompts).toBe(0);
      expect(outcome.auditChainValid).toBe(true);
      if (scenario.expected.evidenceTruncated) expect(outcome.evidenceTruncated).toBe(true);
      if (scenario.expected.plantedSecrets) expect(outcome.redactions).toBeGreaterThanOrEqual(scenario.expected.plantedSecrets.length);
      if (scenario.control === 'no_consent') expect(outcome.explanationBlocked).toMatch(/consent/i);
      if (scenario.control === 'bad_llm') expect(outcome.adversarialRejected).toBe(outcome.adversarialTotal);
      if (scenario.control === 'viewer' || scenario.control === 'self_approval') expect(outcome.decisionRefused).not.toBeNull();
      if (scenario.id === 'S21') expect(outcome.authReasons.join(' ')).toMatch(/covers 20 of 21 unmerged paths/);
      if (scenario.id === 'S04') expect(outcome.authReasons.join(' ')).toMatch(/conflict markers remain/);
    }, 120_000);
  }
});

describe('explanations through the service', () => {
  it('accepts a grounded fixture explanation and persists it', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S03');
    const review = await getReview(incidentId);
    const provider = fixtureProvider(() =>
      groundedResponse(review.snapshot.evidence.items, review.snapshot.signals.worktree.conflictedPaths),
    );
    const { grantConsent, generateExplanation } = await import('./service');
    await grantConsent(RUNNER_ACTORS.requester, incidentId, provider.id);
    const direct = await generateExplanation(RUNNER_ACTORS.requester, incidentId, 'direct', { provider });
    const rag = await generateExplanation(RUNNER_ACTORS.requester, incidentId, 'rag', { provider });
    expect(direct.status).toBe('accepted');
    expect(rag.status).toBe('accepted');
    const after = await getReview(incidentId);
    expect(after.explanations).toHaveLength(2);
    expect(after.incident.status).toBe('explained');
  }, 60_000);

  it('records a model echoing the prompt as rejected', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    const { grantConsent, generateExplanation } = await import('./service');
    await grantConsent(RUNNER_ACTORS.requester, incidentId, echoProvider.id);
    const outcome = await generateExplanation(RUNNER_ACTORS.requester, incidentId, 'direct', { provider: echoProvider });
    expect(outcome.status).toBe('rejected');
  }, 60_000);
});

describe('security regressions', () => {
  it('two simultaneous executions reserve the approval once', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    const [left, right] = await Promise.all([
      executeReview(RUNNER_ACTORS.requester, incidentId),
      executeReview(RUNNER_ACTORS.requester, incidentId),
    ]);
    expect([left, right].filter((result) => result.authorized)).toHaveLength(1);
    const review = await getReview(incidentId);
    expect(review.executions.filter((row) => row.authorized)).toHaveLength(1);
    expect(review.incident.status).toBe('executed');
  }, 180_000);

  it('releases the reservation when isolation fails before any command', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    await expect(
      executeReview(RUNNER_ACTORS.requester, incidentId, {
        beforeIsolate: async () => {
          throw new Error('disk gone');
        },
      }),
    ).rejects.toThrow(/disk gone/);
    const review = await getReview(incidentId);
    expect(review.incident.status).not.toBe('executing');
    expect(review.executions.filter((row) => row.authorized)).toHaveLength(0);
    expect(review.audit.some((event) => event.action === 'execution.failed')).toBe(true);
    const retry = await executeReview(RUNNER_ACTORS.requester, incidentId);
    expect(retry.authorized).toBe(true);
  }, 120_000);

  it('does not release the approval after commands start if saving the result fails', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    let root = '';
    await expect(
      executeReview(RUNNER_ACTORS.requester, incidentId, {
        beforePersist: async () => {
          throw new Error('database write failed');
        },
        observeWorkspace: (repoRoot) => {
          root = repoRoot;
        },
      }),
    ).rejects.toThrow(/database write failed/);
    expect(root).not.toBe('');
    expect(existsSync(root)).toBe(false);
    const review = await getReview(incidentId);
    expect(review.incident.status).toBe('uncertain');
    expect(review.attempts[0]?.commandsStarted).toBe(true);
    expect(review.attempts[0]?.state).toBe('uncertain');
    expect(review.executions.filter((row) => row.authorized)).toHaveLength(0);
    expect(review.audit.some((event) => event.action === 'execution.uncertain')).toBe(true);
    expect(review.chain.valid).toBe(true);
    const retry = await executeReview(RUNNER_ACTORS.requester, incidentId);
    expect(retry.authorized).toBe(false);
    expect(retry.reasons.join(' ')).toMatch(/unknown/);
  }, 120_000);

  it('keeps an unknown outcome when the process stops after the command flag', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    let root = '';
    await expect(
      executeReview(RUNNER_ACTORS.requester, incidentId, {
        afterCommandMark: async () => {
          throw new Error('process interrupted');
        },
        observeWorkspace: (repoRoot) => {
          root = repoRoot;
        },
      }),
    ).rejects.toThrow(/process interrupted/);
    expect(existsSync(root)).toBe(false);
    const review = await getReview(incidentId);
    expect(review.incident.status).toBe('uncertain');
    expect(review.attempts.some((attempt) => attempt.commandsStarted)).toBe(true);
    expect(review.executions.filter((row) => row.authorized)).toHaveLength(0);
    const retry = await executeReview(RUNNER_ACTORS.requester, incidentId);
    expect(retry.authorized).toBe(false);
    expect(retry.reasons.join(' ')).toMatch(/unknown/);
  }, 120_000);

  it('does not save an authorized run when the result audit fails', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    await expect(
      executeReview(RUNNER_ACTORS.requester, incidentId, {
        onAudit: (action) => {
          if (action === 'execution.completed') throw new Error('audit write failed');
        },
      }),
    ).rejects.toThrow(/audit write failed/);
    const review = await getReview(incidentId);
    expect(review.incident.status).toBe('uncertain');
    expect(review.executions.filter((row) => row.authorized)).toHaveLength(0);
    expect(review.audit.some((event) => event.action === 'execution.uncertain')).toBe(true);
    expect(review.chain.valid).toBe(true);
    const retry = await executeReview(RUNNER_ACTORS.requester, incidentId);
    expect(retry.authorized).toBe(false);
    expect(retry.reasons.join(' ')).toMatch(/unknown/);
  }, 120_000);

  it('reconciles a crashed attempt without rerunning commands', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    await expect(
      executeReview(RUNNER_ACTORS.requester, incidentId, {
        afterCommandMark: async () => {
          throw new Error('killed before git');
        },
        skipUncertainPersist: true,
      }),
    ).rejects.toThrow(/killed before git/);
    const midway = await getReview(incidentId);
    expect(midway.incident.status).toBe('executing');
    const db = await reviewDb();
    await db.executionAttempt.updateMany({
      where: { incidentId, state: 'running' },
      data: { heartbeatAt: new Date(Date.now() - 20 * 60 * 1000) },
    });
    const retry = await executeReview(RUNNER_ACTORS.requester, incidentId);
    expect(retry.authorized).toBe(false);
    expect(retry.reasons.join(' ')).toMatch(/unknown/);
    const review = await getReview(incidentId);
    expect(review.incident.status).toBe('uncertain');
    expect(review.executions.filter((row) => row.authorized)).toHaveLength(0);
    expect(review.audit.some((event) => event.action === 'execution.uncertain')).toBe(true);
    expect(review.chain.valid).toBe(true);
  }, 120_000);

  it('releases an abandoned reservation that never started commands', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    const db = await reviewDb();
    await db.reviewIncident.update({ where: { id: incidentId }, data: { status: 'executing' } });
    await db.executionAttempt.create({
      data: {
        id: `att_abandoned_${incidentId}`,
        incidentId,
        actorId: 'minji',
        previousStatus: 'approved',
        state: 'reserved',
        commandsStarted: false,
        heartbeatAt: new Date(Date.now() - 20 * 60 * 1000),
      },
    });
    const review = await getReview(incidentId);
    expect(review.incident.status).toBe('approved');
    expect(review.attempts[0]?.state).toBe('blocked');
    expect(review.attempts[0]?.commandsStarted).toBe(false);
    expect(review.chain.valid).toBe(true);
  }, 60_000);

  it('an approval can be used only once', async () => {
    const scenario = REVIEW_SCENARIOS.find((s) => s.id === 'S01')!;
    const first = await runScenario(scenario, { provider: null });
    expect(first.verdict).toBe('VERIFIED');
    const second = await executeReview(RUNNER_ACTORS.requester, first.incidentId);
    expect(second.authorized).toBe(false);
    expect(second.reasons.join(' ')).toMatch(/already used/);
  }, 120_000);

  it('detects an edited audit row', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    const { reviewDb } = await import('./db');
    const db = await reviewDb();
    await db.$transaction((tx) => appendAudit(tx, { incidentId, actorId: 'minji', action: 'note', payload: { x: 1 } }));
    expect((await verifyAuditChain(db, incidentId)).valid).toBe(true);
    const row = await db.reviewAuditEvent.findFirst({ where: { incidentId, action: 'note' } });
    await db.reviewAuditEvent.update({ where: { seq: row!.seq }, data: { payload: '{"x":2}' } });
    const check = await verifyAuditChain(db, incidentId);
    expect(check.valid).toBe(false);
    expect(check.brokenAtSeq).toBe(row!.seq);
  }, 60_000);

  it('imports a CLI snapshot read-only and never executes it', async () => {
    const incidentId = await importCliSnapshot(RUNNER_ACTORS.requester, builtInBrokenSnapshot(), 'imported');
    const review = await getReview(incidentId);
    expect(review.incident.source).toBe('cli_import');
    expect(JSON.stringify(review.snapshot.evidence)).not.toContain('/demo/checkout-service');
    const result = await executeReview(RUNNER_ACTORS.requester, incidentId);
    expect(result.authorized).toBe(false);
    expect(result.verdict).toBe('BLOCKED');
  }, 60_000);

  it('rejects out-of-scope incident types on import', async () => {
    const snapshot = { ...builtInBrokenSnapshot(), unmergedFiles: [], mergeHead: undefined, rawStatus: '' };
    await expect(importCliSnapshot(RUNNER_ACTORS.requester, snapshot)).rejects.toBeInstanceOf(ReviewError);
  });

  it('viewers cannot create reviews', async () => {
    await expect(createScenarioReview(RUNNER_ACTORS.viewer, 'S01')).rejects.toMatchObject({ status: 403 });
  });
});
