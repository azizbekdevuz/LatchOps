import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { benchmarkCredentials } from '@/lib/review/benchmark-credentials';
import { hashValue, sha256 } from '@/lib/review/canonical';
import { buildEvidence } from '@/lib/review/evidence';
import { campaignLedger } from '@/lib/review/experiment-campaign';
import { experimentProvider, parseExperimentConfig, runExperiment, type ExperimentCapture } from '@/lib/review/experiment';
import { captureState, createReviewWorkspace, materializeRepo } from '@/lib/review/isolated';
import { detectSecrets } from '@/lib/review/redact';
import { auditDecision } from './final-decision-audit';
import { unseenDecisionFixtures } from './unseen-decision-fixtures';

const mode = process.env.REVIEW_UNSEEN_DECISIONS;
const freezeFile = 'unseen-decisions-v1-freeze.json';
const evidenceDirectory = resolve('../../docs/submission/results/benchmarks');
const finalJournal = join(evidenceDirectory, 'campaign-final-ai-reliability');
const read = (file: string) => readFileSync(file, 'utf8');
type Report = Awaited<ReturnType<typeof runExperiment>>['report'];
const registeredRubric = 'DECISION_QUALITY_2026-12-08.md';
const expectations = Object.fromEntries(unseenDecisionFixtures.map(({ id, title, items }) =>
  [id, { title, items: items.map(({ path, action, rendered, hunks }) => ({ path, action, rendered, hunks })) }]));
const stageBExpected = {
  S08: [{ path: 'services/payments/config/app.yaml', action: 'choice', rendered: ['port — ours: "8443", theirs: "9090"', 'workers — ours: "2", theirs: "4"', 'Observed choices'] }],
  S09: [{ path: 'legacy-routes.json', action: 'inspect', rendered: ['base observed, ours observed, theirs absent', 'Inspect the unmerged index stages'] }],
  S20: [{ path: 'docs/release notes.md', action: 'choice', rendered: ['ours excerpt: "- v1.1 hotfix', 'theirs excerpt: "- v2.0 beta', 'Choose or combine'] }],
} as const;

function stageBAudit() {
  const dispatch = JSON.parse(read(join(finalJournal, 'stage-b-dispatch.json')));
  const stageB = JSON.parse(read(join(evidenceDirectory, 'experiment-' + dispatch.runId + '.json'))) as Report;
  expect(stageB.status).toBe('completed');
  expect(stageB.cases.map((row) => row.scenario)).toEqual(Object.keys(stageBExpected));
  return stageB.cases.map((row) => {
    const expected = stageBExpected[row.scenario as keyof typeof stageBExpected];
    return { scenario: row.scenario, ...auditDecision(row, stageB.captured[row.scenario], expected.map((item) => ({ ...item, rendered: [...item.rendered] }))) };
  });
}

it.skipIf(!mode)('audits Stage B and freezes or runs the twenty unseen cases once', async () => {
  const b = stageBAudit();
  console.log('Stage B independent audit ' + JSON.stringify(b));
  if (mode === 'audit-b') return;
  expect(['freeze', 'dispatch']).toContain(mode);
  const live = mode === 'dispatch';
  const stageBAccepted = b.filter((row) => row.status.startsWith('accepted')).length;
  if (live) expect(stageBAccepted).toBeGreaterThanOrEqual(3);
  const marker = join(finalJournal, 'stage-c-dispatch.json');
  expect(existsSync(marker)).toBe(false);
  const frozenPath = join(evidenceDirectory, freezeFile);
  const frozen = live ? JSON.parse(read(frozenPath)) as Report & { expectationSha256: string; sourceSha256: string; rubricSha256: string } : null;
  const sourcePaths = ['scripts/review/final-unseen-decisions.eval.ts', 'scripts/review/unseen-decision-fixtures.ts',
    'scripts/review/final-decision-audit.ts', 'src/lib/review/decision-quality.ts', 'src/lib/review/structured-pipeline.ts',
    'src/lib/review/runtime-explanation.ts', 'src/lib/review/experiment.ts', 'src/lib/review/direct-providers.ts'];
  const sourceSha256 = hashValue(sourcePaths.map((file) => [file, sha256(read(file))]));
  const expectationSha256 = hashValue(expectations);
  const rubricSha256 = sha256(read(resolve('../../docs/submission', registeredRubric)));
  if (frozen) expect(frozen).toMatchObject({ expectationSha256, sourceSha256, rubricSha256, status: 'dry-run' });
  const historical = join(evidenceDirectory, 'campaign-premium-final-submission');
  const prior = campaignLedger(historical, 5).totals();
  expect(prior).toMatchObject({ requests: 20, outstanding: 0, unverifiable: 0 });
  const historicalAnthropic = readdirSync(historical).filter((name) => name.endsWith('.reserved.json'))
    .map((name) => JSON.parse(read(join(historical, name))))
    .filter((row) => row.provider === 'anthropic')
    .reduce((sum, row) => sum + Math.round(JSON.parse(read(join(historical, row.caseId + '.settled.json'))).estimatedCostUsd * 1e9), 0) / 1e9;
  const campaign = campaignLedger(finalJournal, 2);
  const opening = campaign.totals();
  expect(opening).toMatchObject({ requests: 5, outstanding: 0, unverifiable: 0 });
  const config = parseExperimentConfig({
    ...JSON.parse(read('scripts/review/experiment.decision-quality-preflight.json')),
    scenarios: unseenDecisionFixtures.map(({ id }) => id), maxRequests: 20,
    externalCapsUsd: { anthropic: 2 - historicalAnthropic },
  });
  const credentials = benchmarkCredentials(resolve('../../.env.local'), {});
  const apiKey = credentials.get('anthropic');
  const write = (file: string, value: unknown, replace = false) => {
    const json = JSON.stringify(value, null, 2) + '\n';
    if (detectSecrets(json).length || credentials.secrets.some((secret) => json.includes(secret))) throw Error('Sensitive material in archive');
    const temporary = replace ? file + '.' + randomUUID() + '.tmp' : file;
    writeFileSync(temporary, json, { flag: 'wx', encoding: 'utf8', flush: true });
    if (replace) try { renameSync(temporary, file); }
    finally { if (existsSync(temporary)) unlinkSync(temporary); }
  };
  if (live) expect(apiKey).toBeTruthy();
  let checkpoint: string | undefined;
  const auditRows = (report: Report) => report.cases.map((row) => ({
    scenario: row.scenario, ...auditDecision(row, report.captured[row.scenario], expectations[row.scenario].items),
    providerUsd: row.outcome?.estimatedCostUsd ?? null, validator: row.outcome?.status ?? null,
  }));
  const identities = (cases: Report['cases']) => cases.map((row) =>
    [row.scenario, row.evidenceHash, row.promptSha256, row.schemaSha256, row.target, row.reservation]);
  const { report, review } = await runExperiment({
    config, campaign, live, capsConfirmed: true, campaignCapsVerified: live, secrets: credentials.secrets,
    fingerprints: { sourceSha256, expectationSha256, rubricSha256 },
    credentialReady: (provider) => provider === 'anthropic' && Boolean(apiKey),
    provider: (target, schema) => {
      if (!live || target.provider !== 'anthropic') throw Error('Unexpected transport');
      return experimentProvider(target, schema, apiKey);
    },
    async capture(scenario): Promise<ExperimentCapture> {
      if (frozen) return frozen.captured[scenario];
      const fixture = unseenDecisionFixtures.find((item) => item.id === scenario)!;
      const worktree = createReviewWorkspace();
      try {
        await materializeRepo(worktree, fixture.repo);
        const state = await captureState(worktree);
        const { evidence, evidenceHash, planHash, redaction } = buildEvidence(state);
        expect(redaction.verifiedClean).toBe(true);
        return { evidence, evidenceHash, planHash, plan: state.plan, signals: state.signals };
      } finally {
        await worktree.dispose();
      }
    },
    persist(value) {
      const snapshot = value as Report;
      if (!checkpoint) {
        const projected = snapshot.projection.estimatedWorstCaseUsd!;
        expect(opening.reservedUsd + projected).toBeLessThanOrEqual(1.6);
        expect(historicalAnthropic + opening.reservedUsd + projected).toBeLessThanOrEqual(2);
        expect(prior.knownEstimatedCostUsd + opening.reservedUsd + projected).toBeLessThanOrEqual(5);
        if (frozen) {
          expect(snapshot.status).toBe('running');
          expect(hashValue(identities(snapshot.cases))).toBe(hashValue(identities(frozen.cases)));
          write(marker, { runId: snapshot.runId, frozenSha256: sha256(read(frozenPath)), stageBAccepted, projected,
            capSource: 'Prior owner-confirmed $2 restriction and current owner waiver of Console recheck; local records do not verify account-wide billing.' });
        } else {
          expect(auditRows(snapshot).filter((row) => row.notes.length), JSON.stringify(auditRows(snapshot))).toEqual([]);
        }
      }
      const file = checkpoint ?? (live ? join(evidenceDirectory, 'experiment-' + snapshot.runId + '.json') : frozenPath);
      write(file, { ...snapshot, expectationSha256, sourceSha256, rubricSha256, expectations, target: { accepted: 16, planned: 20 } }, Boolean(checkpoint));
      checkpoint = file;
    },
  });
  const audit = auditRows(report);
  if (live) {
    write(join(evidenceDirectory, 'experiment-review-' + report.runId + '.json'), review);
    write(join(evidenceDirectory, 'unseen-decisions-audit-' + report.runId + '.json'), {
      kind: 'independent-internal-source-audit', evaluator: 'local source oracle', denominator: 20,
      accepted: audit.filter((row) => row.status.startsWith('accepted')).length, audit, stageBAudit: b,
    });
  }
  console.log(JSON.stringify({ checkpoint, status: report.status, projection: report.projection, audit }));
  expect(report.status).toBe(live ? 'completed' : 'dry-run');
}, 600_000);
