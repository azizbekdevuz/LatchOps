import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appendAudit, verifyAuditChain } from './audit';
import { resetReviewDbForTests, reviewDb } from './db';
import { persistTerminalAttempt, reconcileExecutionAttempts, renewAttemptHeartbeat } from './lifecycle';
import { groundedResponse } from './fixture-responses';
import { fixtureProvider } from './llm';
import { directProvider } from './direct-providers';
import { STRUCTURED_DECISION_OUTPUT_SCHEMA } from './structured-pipeline';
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
      if (scenario.expected.plantedSecrets) {
        expect(outcome.redactions).toBeGreaterThanOrEqual(scenario.expected.plantedSecrets.length);
        const reviewed = await getReview(outcome.incidentId);
        const persisted = JSON.stringify(reviewed.executions);
        expect(reviewed.executions).toHaveLength(1);
        for (const secret of scenario.expected.plantedSecrets) expect(persisted.includes(secret)).toBe(false);
      }
      if (scenario.control === 'no_consent') expect(outcome.explanationBlocked).toMatch(/consent/i);
      if (scenario.control === 'bad_llm') expect(outcome.adversarialRejected).toBe(outcome.adversarialTotal);
      if (scenario.control === 'viewer' || scenario.control === 'self_approval') expect(outcome.decisionRefused).not.toBeNull();
      if (scenario.id === 'S21') expect(outcome.authReasons.join(' ')).toMatch(/covers 20 of 21 unmerged paths/);
      if (scenario.id === 'S04') expect(outcome.authReasons.join(' ')).toMatch(/conflict markers remain/);
    }, 120_000);
  }
});

describe('explanations through the service', () => {
  it('uses the Claude wire contract through the consent-gated Review service', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S07');
    const { grantConsent, generateExplanation } = await import('./service');
    let calls = 0;
    let stopReason = 'end_turn';
    let omitChoice = false;
    const provider = directProvider('anthropic', {
      apiKey: 'fixture-only', consent: 'fixture', model: 'claude-opus-5-5', maxOutputTokens: 1280,
      schema: STRUCTURED_DECISION_OUTPUT_SCHEMA, effort: 'low', adaptiveThinking: true, anthropicStandardGlobal: true,
      async fetchImpl(_url, request) {
        calls++;
        const wire = JSON.parse(String(request?.body));
        expect(wire).toMatchObject({ service_tier: 'standard_only', inference_geo: 'global', max_tokens: 1280 });
        const prompt = JSON.parse(wire.messages[0].content);
        expect(wire.messages[0].content).not.toContain('결제가');
        const pick = (section: string, kind: string) => ({ kind, factIds: prompt.eligibleFactIds[section][kind] });
        const answer = {
          schemaVersion: prompt.schemaVersion, interpretation: pick('interpretation', 'text-difference'), risks: [],
          uncertainties: [pick('uncertainties', 'intended-text')],
          humanDecisionNeeded: omitChoice ? { chooseObserved: [], inspectFirst: [] } : prompt.requiredDecisionEvidenceIds,
        };
        return Response.json({ model: wire.model, stop_reason: stopReason, content: [{ type: 'text', text: JSON.stringify(answer) }],
          usage: { input_tokens: 100, output_tokens: 40 } });
      },
    });
    const generate = () => generateExplanation(RUNNER_ACTORS.requester, incidentId, 'direct', { provider, structured: true });
    await expect(generate()).rejects.toThrow(/No active consent/);
    expect(calls).toBe(0);
    await grantConsent(RUNNER_ACTORS.requester, incidentId, provider.id);
    expect((await generate()).status).toBe('accepted');
    omitChoice = true;
    expect(await generate()).toMatchObject({ status: 'rejected', report: {
      schemaValid: true, groundingStatus: 'accepted', decisionUsefulness: { status: 'fail' },
    } });
    stopReason = 'max_tokens';
    expect((await generate()).status).toBe('rejected');
    const review = await getReview(incidentId);
    expect(review.explanations.find((item) => item.status === 'accepted')?.output).toMatchObject({
      kind: 'structured-review', text: expect.stringMatching(/ours excerpt: "결제가 정상적으로 완료되었습니다[\s\S]*theirs excerpt: "주문이 접수되었습니다/),
    });
    expect(review.explanations.find((item) => item.status === 'rejected')?.output).toBeNull();
    expect(calls).toBe(3);
  }, 60_000);

  it('keeps an inspection response local when no authorized hunk can ground the contract', async () => {
    const snapshot = builtInBrokenSnapshot();
    snapshot.unmergedFiles = [{ path: 'ambiguous;name.bin', conflictBlocks: [] }];
    const { importCliSnapshot, grantConsent, generateExplanation } = await import('./service');
    const incidentId = await importCliSnapshot(RUNNER_ACTORS.requester, snapshot);
    const provider = fixtureProvider(() => { throw new Error('fixture must not be invoked'); });
    await grantConsent(RUNNER_ACTORS.requester, incidentId, provider.id);
    const result = await generateExplanation(RUNNER_ACTORS.requester, incidentId, 'direct', { provider, structured: true });
    expect(result.status).toBe('inspection');
    const review = await getReview(incidentId);
    expect(review.evidenceInspection).toMatch(/Recapture this unparsed conflict item locally/);
    expect(review.explanations[0].promptTokens).toBeNull();
  });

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
    const again = await getReview(incidentId);
    const failed = (rows: typeof again.audit) => rows.filter((event) => event.action === 'execution.failed').length;
    expect(failed(again.audit)).toBe(failed(review.audit));
  }, 60_000);

  it('does not reconcile a different incident while reading this one', async () => {
    const visible = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    const db = await reviewDb();
    await db.reviewIncident.create({
      data: {
        id: 'inc_other_scope',
        source: 'scenario',
        title: 'other',
        incidentType: 'merge_conflict',
        requestedBy: 'minji',
        status: 'executing',
      },
    });
    await db.executionAttempt.create({
      data: {
        id: 'att_other_scope',
        incidentId: 'inc_other_scope',
        actorId: 'minji',
        previousStatus: 'approved',
        state: 'running',
        commandsStarted: true,
        ownerToken: 'other-owner',
        commandMarkedAt: new Date(),
        heartbeatAt: new Date(Date.now() - 120_000),
      },
    });
    await getReview(visible);
    expect((await db.executionAttempt.findUnique({ where: { id: 'att_other_scope' } }))?.state).toBe('running');
    const swept = await reconcileExecutionAttempts(db, { limit: 20, leaseMs: 45_000 });
    expect(swept.uncertain).toBeGreaterThanOrEqual(1);
    expect((await db.executionAttempt.findUnique({ where: { id: 'att_other_scope' } }))?.state).toBe('uncertain');
    expect(await db.executionRecord.count({ where: { incidentId: 'inc_other_scope' } })).toBe(0);
  }, 60_000);

  it('refreshes a live owner and does not abandon that attempt', async () => {
    const db = await reviewDb();
    const incidentId = 'inc_heartbeat';
    const attemptId = 'att_heartbeat';
    await db.reviewIncident.create({
      data: { id: incidentId, source: 'scenario', title: 'beat', incidentType: 'merge_conflict', requestedBy: 'minji', status: 'executing' },
    });
    await db.executionAttempt.create({
      data: {
        id: attemptId,
        incidentId,
        actorId: 'minji',
        previousStatus: 'approved',
        state: 'running',
        commandsStarted: true,
        ownerToken: 'live-owner',
        commandMarkedAt: new Date(Date.now() - 2 * 60 * 1000),
        heartbeatAt: new Date(Date.now() - 60_000),
      },
    });
    expect(await renewAttemptHeartbeat(db, attemptId, 'live-owner')).toBe(true);
    expect(await renewAttemptHeartbeat(db, attemptId, 'someone-else')).toBe(false);
    const reconciled = await reconcileExecutionAttempts(db, { incidentId, leaseMs: 45_000 });
    expect(reconciled.uncertain).toBe(0);
    expect((await db.executionAttempt.findUnique({ where: { id: attemptId } }))?.state).toBe('running');
  }, 30_000);

  it('does not close an attempt when the owner renews the heartbeat after the stale read', async () => {
    const db = await reviewDb();
    const incidentId = 'inc_stale_read';
    const attemptId = 'att_stale_read';
    await db.reviewIncident.create({
      data: { id: incidentId, source: 'scenario', title: 'stale', incidentType: 'merge_conflict', requestedBy: 'minji', status: 'executing' },
    });
    await db.executionAttempt.create({
      data: {
        id: attemptId,
        incidentId,
        actorId: 'minji',
        previousStatus: 'approved',
        state: 'running',
        commandsStarted: true,
        ownerToken: 'live-owner',
        commandMarkedAt: new Date(),
        heartbeatAt: new Date(Date.now() - 120_000),
      },
    });
    const reconciled = await reconcileExecutionAttempts(db, {
      incidentId,
      leaseMs: 45_000,
      beforeTerminalWrite: async (id) => {
        expect(id).toBe(attemptId);
        expect(await renewAttemptHeartbeat(db, attemptId, 'live-owner')).toBe(true);
      },
    });
    expect(reconciled.uncertain).toBe(0);
    expect((await db.executionAttempt.findUnique({ where: { id: attemptId } }))?.state).toBe('running');
    expect(await db.executionRecord.count({ where: { incidentId } })).toBe(0);
  }, 30_000);

  it('does not accept a result from a worker that lost ownership', async () => {
    const db = await reviewDb();
    const incidentId = 'inc_owner_fence';
    const attemptId = 'att_owner_fence';
    await db.reviewIncident.create({
      data: { id: incidentId, source: 'scenario', title: 'fence', incidentType: 'merge_conflict', requestedBy: 'minji', status: 'executing' },
    });
    await db.executionAttempt.create({
      data: {
        id: attemptId,
        incidentId,
        actorId: 'minji',
        previousStatus: 'approved',
        state: 'running',
        commandsStarted: true,
        ownerToken: 'owner-a',
        commandMarkedAt: new Date(),
        heartbeatAt: new Date(),
      },
    });
    const lost = await db.$transaction((tx) =>
      persistTerminalAttempt(tx, {
        attemptId,
        incidentId,
        fromStates: ['running'],
        ownerToken: 'owner-b',
        attemptState: 'succeeded',
        incidentStatus: 'executed',
        actorId: 'minji',
        auditAction: 'execution.completed',
        auditPayload: { attemptId },
        executionId: 'exec_owner_fence',
        execution: {
          id: 'exec_owner_fence',
          incidentId,
          decisionId: null,
          actorId: 'minji',
          authorized: true,
          authJson: '{}',
          verdict: 'VERIFIED',
          resultJson: null,
        },
      }),
    );
    expect(lost).toBe('lost');
    expect((await db.executionAttempt.findUnique({ where: { id: attemptId } }))?.state).toBe('running');
    expect(await db.executionRecord.count({ where: { incidentId } })).toBe(0);
    expect((await db.reviewIncident.findUnique({ where: { id: incidentId } }))?.status).toBe('executing');
  }, 30_000);

  it('cancels isolated git when the execution deadline has already passed', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    await expect(
      executeReview(RUNNER_ACTORS.requester, incidentId, { executionDeadlineMs: Date.now() - 1_000 }),
    ).rejects.toThrow(/cancelled/);
    const review = await getReview(incidentId);
    expect(review.incident.status).toBe('uncertain');
    expect(review.executions.filter((row) => row.authorized)).toHaveLength(0);
    const retry = await executeReview(RUNNER_ACTORS.requester, incidentId);
    expect(retry.authorized).toBe(false);
    expect(retry.reasons.join(' ')).toMatch(/unknown/);
  }, 120_000);

  it('does not let reconciliation and completion both commit', async () => {
    const db = await reviewDb();
    for (let i = 0; i < 6; i++) {
      const incidentId = `inc_race_${i}`;
      const attemptId = `att_race_${i}`;
      await db.reviewIncident.create({
        data: { id: incidentId, source: 'scenario', title: 'race', incidentType: 'merge_conflict', requestedBy: 'minji', status: 'executing' },
      });
      await db.executionAttempt.create({
        data: {
          id: attemptId,
          incidentId,
          actorId: 'minji',
          previousStatus: 'approved',
          state: 'running',
          commandsStarted: true,
          ownerToken: 'race-owner',
          commandMarkedAt: new Date(),
          heartbeatAt: new Date(Date.now() - 120_000),
        },
      });
      await Promise.all([
        reconcileExecutionAttempts(db, { incidentId, leaseMs: 45_000 }),
        db.$transaction((tx) =>
          persistTerminalAttempt(tx, {
            attemptId,
            incidentId,
            fromStates: ['running'],
            attemptState: 'succeeded',
            incidentStatus: 'executed',
            actorId: 'minji',
            auditAction: 'execution.completed',
            auditPayload: { attemptId },
            executionId: `exec_race_${i}`,
            execution: {
              id: `exec_race_${i}`,
              incidentId,
              decisionId: null,
              actorId: 'minji',
              authorized: true,
              authJson: '{}',
              verdict: 'VERIFIED',
              resultJson: null,
            },
          }),
        ),
      ]);
      const attempt = await db.executionAttempt.findUnique({ where: { id: attemptId } });
      const executions = await db.executionRecord.count({ where: { incidentId } });
      expect(attempt?.state === 'uncertain' || attempt?.state === 'succeeded').toBe(true);
      expect(attempt?.state === 'succeeded' ? executions : 0).toBe(attempt?.state === 'succeeded' ? 1 : 0);
      if (attempt?.state === 'uncertain') expect(executions).toBe(0);
    }
  }, 30_000);

  it('does not reserve when the process stops before reservation', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    await expect(
      executeReview(RUNNER_ACTORS.requester, incidentId, {
        beforeReserve: async () => {
          throw new Error('stopped before reserve');
        },
      }),
    ).rejects.toThrow(/stopped before reserve/);
    const review = await getReview(incidentId);
    expect(review.incident.status).toBe('approved');
    expect(review.attempts).toHaveLength(0);
  }, 60_000);

  it('does not replay when a plan command is interrupted', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    let root = '';
    await expect(
      executeReview(RUNNER_ACTORS.requester, incidentId, {
        observeWorkspace: (repoRoot) => {
          root = repoRoot;
        },
        beforeEachCommand: () => {
          throw new Error('killed during git');
        },
      }),
    ).rejects.toThrow(/killed during git/);
    expect(existsSync(root)).toBe(false);
    const review = await getReview(incidentId);
    expect(review.incident.status).toBe('uncertain');
    expect(review.executions.filter((row) => row.authorized)).toHaveLength(0);
    const retry = await executeReview(RUNNER_ACTORS.requester, incidentId);
    expect(retry.authorized).toBe(false);
    expect(retry.reasons.join(' ')).toMatch(/unknown/);
  }, 120_000);

  it('records a failed workspace cleanup', async () => {
    const incidentId = await createScenarioReview(RUNNER_ACTORS.requester, 'S01');
    await recordDecision(RUNNER_ACTORS.approver, incidentId, {
      decision: 'approve',
      alternativeId: 'complete_merge',
      reason: 'Keep the production contract from the evidence',
    });
    let root = '';
    const held: { process: ChildProcess | null } = { process: null };
    const hold = (file: string) =>
      new Promise<ChildProcess>((resolve, reject) => {
        const child = spawn(
          'powershell.exe',
          [
            '-NoProfile',
            '-Command',
            `$fs = [System.IO.File]::Open('${file.replace(/'/g, "''")}', 'Open', 'Read', 'None'); Write-Output 'locked'; [void][Console]::In.ReadLine(); $fs.Dispose()`,
          ],
          { stdio: ['pipe', 'pipe', 'pipe'] },
        );
        let text = '';
        const timer = setTimeout(() => reject(new Error('lock timeout')), 10_000);
        child.stdout.on('data', (chunk: Buffer) => {
          text += String(chunk);
          if (text.includes('locked')) {
            clearTimeout(timer);
            resolve(child);
          }
        });
        child.on('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
      });
    try {
      await expect(
        executeReview(RUNNER_ACTORS.requester, incidentId, {
          observeWorkspace: (repoRoot) => {
            root = repoRoot;
            writeFileSync(join(repoRoot, 'lock.bin'), 'held');
          },
          beforeIsolate: async () => {
            held.process = await hold(join(root, 'lock.bin'));
            throw new Error('disk gone');
          },
        }),
      ).rejects.toThrow(/disk gone/);
      const review = await getReview(incidentId);
      expect(review.incident.status).not.toBe('executing');
      expect(review.incident.status).not.toBe('uncertain');
      expect(review.audit.some((event) => event.action === 'execution.cleanup_failed')).toBe(true);
      expect(existsSync(root)).toBe(true);
    } finally {
      const holder = held.process;
      if (holder?.stdin && !holder.stdin.destroyed) {
        holder.stdin.write('\n');
        holder.stdin.end();
      }
      if (holder) {
        await new Promise<void>((resolve) => {
          if (holder.exitCode !== null) resolve();
          else holder.once('exit', () => resolve());
          setTimeout(() => {
            holder.kill();
            resolve();
          }, 2_000);
        });
      }
      if (root) {
        try {
          rmSync(root, { recursive: true, force: true });
        } catch {
          // The assertion above already required the directory to survive the product cleanup.
        }
      }
    }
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
