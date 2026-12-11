import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { benchmarkCredentials } from '@/lib/review/benchmark-credentials';
import { hashValue, sha256 } from '@/lib/review/canonical';
import { campaignLedger } from '@/lib/review/experiment-campaign';
import { experimentProvider, parseExperimentConfig, runExperiment } from '@/lib/review/experiment';
import { detectSecrets } from '@/lib/review/redact';

const stage = process.env.REVIEW_FINAL_RELIABILITY_STAGE;
const live = process.env.REVIEW_FINAL_RELIABILITY_LIVE === '1';
const frozenId = stage === 'b' ? '747e8218-e57e-41f7-adc1-c7f14fd400a0' : '15a12911-b9ae-427c-9414-d9612ed20525';
const frozenHash = stage === 'b' ? '1f2178b434ab7b4096543c229603f5223010d9ce65da0dd86a5312555c1c7ac1'
  : 'da0183d08a8a645b81526683498c75fae6268bc37f37072b550f63192b38eec8';
const historicalCap = 2;
const cumulativeAuthorization = 5;
const currentLedgerBudget = 2;
const read = (path: string) => readFileSync(path, 'utf8');
type Report = Awaited<ReturnType<typeof runExperiment>>['report'];

function comparable(row: Report['cases'][number]) {
  const { scenario, mode, pipeline, target, settings, evidenceHash, promptSha256, schemaSha256, reservation, facts } = row;
  return { scenario, mode, pipeline, target, settings, evidenceHash, promptSha256, schemaSha256, reservation, facts };
}

it.skipIf(stage !== 'a' && stage !== 'b')('dispatches one authorized final reliability stage at most once', async () => {
  const directory = resolve('../../docs/submission/results/benchmarks');
  const journalPath = join(directory, 'campaign-final-ai-reliability');
  const marker = join(journalPath, 'stage-' + stage + '-dispatch.json');
  expect(existsSync(marker)).toBe(false);
  const archive = read(join(directory, 'experiment-' + frozenId + '.json'));
  expect(sha256(archive)).toBe(frozenHash);
  const frozen = JSON.parse(archive) as Report;
  expect(frozen.dryRun && frozen.cases.every((row) => row.outcome === null)).toBe(true);
  const sourcePaths: Record<string, string> = {
    runner: 'scripts/review/benchmark-providers.eval.ts',
    lockfile: '../../pnpm-lock.yaml',
    stateEngineDiscovery: '../../packages/state-engine/src/discovery.ts',
  };
  for (const [name, fingerprint] of Object.entries(frozen.fingerprints)) {
    expect(sha256(read(resolve(sourcePaths[name] ?? join('src/lib/review', name))))).toBe(fingerprint);
  }
  const historicalPath = join(directory, 'campaign-premium-final-submission');
  const historical = campaignLedger(historicalPath, cumulativeAuthorization).totals();
  expect(historical).toMatchObject({ requests: 20, outstanding: 0, unverifiable: 0, reservedNanoUsd: 3_276_412_000 });
  let priorAnthropicNanoUsd = 0;
  for (const file of readdirSync(historicalPath).filter((name) => name.endsWith('.reserved.json'))) {
    const reservation = JSON.parse(read(join(historicalPath, file))) as { provider: string; caseId: string };
    if (reservation.provider !== 'anthropic') continue;
    const outcome = JSON.parse(read(join(historicalPath, reservation.caseId + '.settled.json')));
    priorAnthropicNanoUsd += Math.round(outcome.estimatedCostUsd * 1e9);
  }
  expect(priorAnthropicNanoUsd).toBe(547_320_000);
  const campaign = campaignLedger(journalPath, currentLedgerBudget);
  const priorFinal = campaign.totals();
  if (stage === 'b') {
    const audit = JSON.parse(read(join(journalPath, 'stage-a-audit.json')));
    const dispatch = JSON.parse(read(join(journalPath, 'stage-a-dispatch.json')));
    const stageAArchive = read(join(directory, 'experiment-' + dispatch.runId + '.json'));
    expect(audit).toMatchObject({ archiveSha256: sha256(stageAArchive), stageBReady: false });
    expect(JSON.parse(stageAArchive).status).toBe('completed');
    expect(priorFinal.requests).toBe(2);
    const offline = JSON.parse(read(join(directory, 'decision-quality-offline-2026-12-08.json')));
    expect(offline.originalStageAArchiveSha256).toBe(sha256(stageAArchive));
    expect(offline.scenarioAudit).toHaveLength(21);
    expect(offline.stageAReplays.map((row: { scenario: string; adaptedDecisionUsefulness: { status: string } }) =>
      [row.scenario, row.adaptedDecisionUsefulness.status])).toEqual([['S05', 'fail'], ['S07', 'pass']]);
  } else {
    expect(priorFinal.requests).toBe(0);
  }
  const scenarios = stage === 'a' ? ['S05', 'S07'] : ['S08', 'S09', 'S20'];
  const availableFromLocalRecords = (Math.round(historicalCap * 1e9) - priorAnthropicNanoUsd) / 1e9;
  const config = parseExperimentConfig({
    ...frozen.config, scenarios, maxRequests: scenarios.length,
    externalCapsUsd: { anthropic: availableFromLocalRecords },
  });
  const credentials = benchmarkCredentials(resolve('../../.env.local'), {});
  const key = credentials.get('anthropic');
  if (!key || !/^sk-ant-[^\s]+$/.test(key)) throw new Error('Repository Anthropic credential unavailable');
  const write = (path: string, value: unknown, replace = false) => {
    const json = JSON.stringify(value, null, 2) + '\n';
    if (detectSecrets(json).length || credentials.secrets.some((secret) => json.includes(secret))) {
      throw new Error('Refusing to archive sensitive material');
    }
    const temporary = replace ? path + '.' + randomUUID() + '.tmp' : path;
    writeFileSync(temporary, json, { flag: 'wx', encoding: 'utf8', flush: true });
    if (replace) {
      try { renameSync(temporary, path); }
      finally { if (existsSync(temporary)) unlinkSync(temporary); }
    }
  };
  let path: string | undefined;
  const { report, review } = await runExperiment({
    config, live, campaign, capsConfirmed: true, campaignCapsVerified: live, secrets: credentials.secrets,
    fingerprints: { ...frozen.fingerprints, finalReliabilityDispatch: sha256(read('scripts/review/final-reliability-live.eval.ts')) },
    credentialReady: (provider) => provider === 'anthropic',
    provider: (target, schema) => {
      if (!live || target.provider !== 'anthropic') throw new Error('Unexpected provider transport');
      return experimentProvider(target, schema, key);
    },
    capture: async (scenario) => frozen.captured[scenario],
    persist(value) {
      const checkpoint = value as Report;
      if (!path) {
        const rows = frozen.cases.filter((row) => scenarios.includes(row.scenario));
        expect(hashValue(checkpoint.cases.map(comparable))).toBe(hashValue(rows.map(comparable)));
        const worstCase = checkpoint.projection.estimatedWorstCaseUsd!;
        expect(historical.knownEstimatedCostUsd + priorFinal.reservedUsd + worstCase).toBeLessThan(cumulativeAuthorization);
        expect(priorFinal.reservedUsd + worstCase).toBeLessThan(availableFromLocalRecords);
        if (!live) return;
        if (checkpoint.status !== 'running') throw new Error('Dispatch blocked: ' + checkpoint.stopReason);
        write(marker, { runId: checkpoint.runId, stage, frozenId, frozenHash, scenarios, worstCase, cumulativeAuthorization,
          historicalProviderCapUsd: historicalCap, priorAnthropicEstimatedUsd: priorAnthropicNanoUsd / 1e9, availableFromLocalRecords,
          providerCapSource: 'Previously owner-confirmed hard cap. Owner waived a fresh Console check. Account-wide billed usage is unavailable.' });
      }
      const next = path ?? join(directory, 'experiment-' + checkpoint.runId + '.json');
      write(next, { ...checkpoint, finalReliabilityStage: stage, frozenRunId: frozenId }, path !== undefined);
      path = next;
    },
  });
  if (live && review.cases.length) write(join(directory, 'experiment-review-' + report.runId + '.json'), review);
  console.log(JSON.stringify({ path, status: report.status, stopReason: report.stopReason, projection: report.projection,
    cases: report.cases.map((row) => ({ scenario: row.scenario, status: row.outcome?.status,
      category: row.outcome?.category, estimatedUsd: row.outcome?.estimatedCostUsd })) }));
  expect(report.status).toBe(live ? 'completed' : 'dry-run');
}, 600_000);
