import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { benchmarkCredentials } from '@/lib/review/benchmark-credentials';
import { hashValue, sha256 } from '@/lib/review/canonical';
import { experimentProvider, parseExperimentConfig, runExperiment, type ExperimentCapture } from '@/lib/review/experiment';
import { campaignLedger } from '@/lib/review/experiment-campaign';
import { detectSecrets } from '@/lib/review/redact';

const runId = 'f9a5702d-3462-42dc-a28b-874fef841fb8';
const freezeHash = '22c0b0011926ba6d5fdabb8835892595a780424d16cb5b86fcdeadfd25b43b70';
const journalHash = 'a649044e520fdb3cdbf52ffc01a4f47ec668e0afccca6714987400077a1284be';
const protocolHash = '2a3305b7ec774d1427eb2765139cdd90196d2587d13dad1efb051d9635f36aa2';
const mode = process.env.REVIEW_PREMIUM_HELD_OUT_MODE;

type Report = Awaited<ReturnType<typeof runExperiment>>['report'];
const read = (file: string) => readFileSync(file, 'utf8');
const plan = (cases: Report['cases']) => cases.map((entry) => ({
  scenario: entry.scenario, mode: entry.mode, pipeline: entry.pipeline, target: entry.target, settings: entry.settings,
  evidenceHash: entry.evidenceHash, prompt: entry.prompt, schema: entry.sentSchema, reservation: entry.reservation,
  facts: entry.facts, authorizedFactIds: entry.authorizedFactIds, promptRevision: entry.structuredPromptRevision,
}));

it.skipIf(mode !== 'check' && mode !== 'owner-authorized-once')('runs the frozen held-out phase at most once', async () => {
  const live = mode === 'owner-authorized-once';
  const output = resolve('../../docs/submission/results/benchmarks');
  const campaign = join(output, 'campaign-premium-final-submission');
  const marker = join(campaign, 'held-out-dispatch.json');
  const archive = read(join(output, 'experiment-' + runId + '.json'));
  expect(sha256(archive)).toBe(freezeHash);
  expect(sha256(read(resolve('../../docs/submission/HELD_OUT_PROTOCOL_2026-12-07.md')))).toBe(protocolHash);
  const frozen = JSON.parse(archive) as Report & { captured: Record<string, ExperimentCapture> };
  const config = parseExperimentConfig(JSON.parse(read(resolve('scripts/review/experiment.premium-held-out.json'))));
  expect(hashValue(config)).toBe(hashValue(frozen.config));
  expect(frozen.dryRun && frozen.cases.length === 6 && frozen.cases.every((entry) => entry.outcome === null)).toBe(true);
  const sourcePaths: Record<string, string> = {
    runner: 'scripts/review/benchmark-providers.eval.ts',
    lockfile: '../../pnpm-lock.yaml',
    stateEngineDiscovery: '../../packages/state-engine/src/discovery.ts',
  };
  for (const [name, fingerprint] of Object.entries(frozen.fingerprints)) {
    expect(sha256(read(resolve(sourcePaths[name] ?? join('src/lib/review', name))))).toBe(fingerprint);
  }
  const checkJournal = () => {
    const files = readdirSync(campaign);
    expect(files).not.toContain('reserve.lock');
    expect(existsSync(marker)).toBe(false);
    const evidence = files.filter((name) => /\.(reserved|settled)\.json$/.test(name)).sort()
      .map((name) => [name, sha256(read(join(campaign, name)))]);
    expect(sha256(JSON.stringify(evidence))).toBe(journalHash);
  };
  checkJournal();
  const credentials = benchmarkCredentials(resolve('../../.env.local'), {});
  const key = credentials.get('anthropic');
  if (!key || !/^sk-ant-[^\s]+$/.test(key)) throw new Error('Dedicated Anthropic inference credential unavailable');
  const write = (path: string, value: unknown, update = false) => {
    const json = JSON.stringify(value, null, 2) + '\n';
    if (detectSecrets(json).length || credentials.secrets.some((secret) => json.includes(secret))) {
      throw new Error('Refusing to archive credentials');
    }
    const target = update ? path + '.' + randomUUID() + '.tmp' : path;
    writeFileSync(target, json, { flag: 'wx', encoding: 'utf8', flush: true });
    if (update) {
      try { renameSync(target, path); }
      finally { if (existsSync(target)) unlinkSync(target); }
    }
  };
  let path: string | undefined;
  const attestation = 'Account owner confirmed the dedicated hard cap and explicitly waived a separate Console check. Account-wide costs were unavailable; the local journal and its original reservation ceilings were used.';
  const { report, review } = await runExperiment({
    config, live, secrets: credentials.secrets,
    fingerprints: { ...frozen.fingerprints, heldOutDispatchRunner: sha256(read(resolve('scripts/review/held-out-premium.eval.ts'))) },
    campaign: campaignLedger(campaign, config.budgetUsd),
    campaignCapsVerified: live,
    capsConfirmed: true,
    credentialReady: (provider) => provider === 'anthropic',
    provider: (target, schema) => {
      if (!live || target.provider !== 'anthropic') throw new Error('Unexpected transport');
      return experimentProvider(target, schema, key);
    },
    async capture(id) {
      if (!frozen.captured[id]) throw new Error('Scenario absent from the frozen capture');
      return frozen.captured[id];
    },
    persist(value) {
      const report = value as Report;
      if (!path) {
        expect(hashValue(plan(report.cases))).toBe(hashValue(plan(frozen.cases)));
        expect(report.projection.estimatedWorstCaseUsd).toBe(0.335604);
        expect(report.projection.campaign).toMatchObject({
          requests: 14, reservedNanoUsd: 2_940_808_000, outstanding: 0, unverifiable: 0,
          providerReservations: { anthropic: 1_650_888_000, openai: 1_289_920_000 },
        });
        if (!live) return;
        if (report.status !== 'running') throw new Error('Dispatch preflight blocked: ' + report.stopReason);
        checkJournal();
        write(marker, {
          runId: report.runId, frozenRunId: runId, freezeHash, protocolHash, journalHash,
          authorizedCalls: 6, reservedCeilingUsd: 0.335604, capsUsd: config.externalCapsUsd, attestation,
        });
      }
      const nextPath = path ?? join(output, 'experiment-' + report.runId + '.json');
      write(nextPath, { ...report, frozenRunId: runId, heldOutProtocolSha256: protocolHash }, path !== undefined);
      path = nextPath;
    },
  });
  if (live && review.cases.length) write(join(output, 'experiment-review-' + report.runId + '.json'), review);
  console.log(JSON.stringify({
    status: report.status, path, stopReason: report.stopReason, reservationUsd: report.projection.estimatedWorstCaseUsd,
    rows: report.cases.map((entry) => ({ scenario: entry.scenario, status: entry.outcome?.status,
      category: entry.outcome?.category, estimatedUsd: entry.outcome?.estimatedCostUsd })),
  }));
  expect(report.status).toBe(live ? 'completed' : 'dry-run');
}, 900_000);
