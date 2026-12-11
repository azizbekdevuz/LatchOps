import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { benchmarkCredentials } from './benchmark-credentials';
import { campaignLedger } from './experiment-campaign';

function withTemp(test: (path: string) => void) {
  const directory = mkdtempSync(join(tmpdir(), 'latchops-campaign-'));
  try { test(directory); }
  finally {
    for (const file of readdirSync(directory)) unlinkSync(join(directory, file));
    rmdirSync(directory);
  }
}

it('loads the provider credentials without propagating settings and supports the legacy spelling', () => withTemp((directory) => {
  const file = join(directory, '.env.local');
  writeFileSync(file, 'ANTHROPIC_API_KEY="canonical-value"\nATHROPIC_API_KEY=legacy-value\nREVIEW_EXPERIMENT_LIVE=1\n');
  const loaded = benchmarkCredentials(file, {});
  expect(loaded.get('anthropic')).toBe('canonical-value');
  expect(loaded.secrets).toEqual(['canonical-value', 'legacy-value']);
  expect(benchmarkCredentials(file, { ANTHROPIC_API_KEY: 'process-value' }).get('anthropic')).toBe('process-value');
  writeFileSync(file, 'ATHROPIC_API_KEY=legacy-value\n');
  expect(benchmarkCredentials(file, {}).get('anthropic')).toBe('legacy-value');
  expect(benchmarkCredentials(join(directory, 'missing'), {}).get('anthropic')).toBeUndefined();
}));

it('never recovers campaign reservations across invocations or dispatches after unknown usage', () => withTemp((directory) => {
  const campaign = campaignLedger(directory, 5);
  const entry = { caseId: randomUUID(), runId: randomUUID(), provider: 'anthropic', model: 'mock' };
  const reservation = { inputTokenCeiling: 400, outputTokenCeiling: 100, reservedNanoUsd: 2_500_000_000 };
  campaign.reserve(entry, reservation);
  const restarted = campaignLedger(directory, 5);
  expect(restarted.totals()).toMatchObject({ reservedUsd: 2.5, outstanding: 1 });
  expect(() => restarted.reserve({ ...entry, caseId: randomUUID() }, reservation)).toThrow(/Unreconciled/);
  campaign.settle({ caseId: entry.caseId, estimatedCostUsd: 0.1, status: 'accepted' });
  expect(() => restarted.reserve({ ...entry, caseId: randomUUID() }, reservation)).toThrow(/exhausted/);
  const small = { ...entry, caseId: randomUUID() };
  restarted.reserve(small, { ...reservation, reservedNanoUsd: 20_000_000 });
  restarted.settle({ caseId: small.caseId, estimatedCostUsd: null, status: 'error' });
  expect(() => restarted.reserve({ ...entry, caseId: randomUUID() }, reservation)).toThrow(/Unreconciled/);
  expect(() => campaignLedger(directory, 4).totals()).toThrow(/budget changed/);
}));
