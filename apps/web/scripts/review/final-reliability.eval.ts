import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { hashValue } from '@/lib/review/canonical';
import type { ExperimentCapture } from '@/lib/review/experiment';
import { detectSecrets } from '@/lib/review/redact';
import { evaluateRuntimeExplanation, prepareRuntimeExplanation } from '@/lib/review/runtime-explanation';
import { STRUCTURED_EVIDENCE_REVISION } from '@/lib/review/structured-pipeline';

const archivePath = process.env.REVIEW_FINAL_RELIABILITY_ARCHIVE;
const oracles = [
  { id: 'S05', path: '.env.production', categories: ['competing-values', 'intended-values', 'choose-values'],
    pairs: [['DB_HOST', 'db.internal', 'db-new.internal'], ['DB_POOL', '10', '20']] },
  { id: 'S07', path: 'messages/checkout.txt', categories: ['text-difference', 'intended-text', 'choose-text'],
    text: ['결제가 정상적으로 완료되었습니다.', '주문이 접수되었습니다. 결제가 완료되었습니다.'] },
  { id: 'S08', path: 'services/payments/config/app.yaml', categories: ['competing-values', 'intended-values', 'choose-values'],
    pairs: [['port', '8443', '9090'], ['workers', '2', '4']] },
  { id: 'S09', path: 'legacy-routes.json', categories: ['inspection-required', 'inspection-needed', 'inspect-evidence'] },
  { id: 'S20', path: 'docs/release notes.md', categories: ['text-difference', 'intended-text', 'choose-text'],
    text: ['- v1.1 hotfix', '- v2.0 beta'] },
] as const;

it.skipIf(!archivePath)('checks five production-equivalent dry cases against independent Git-side oracles', () => {
  const archive = JSON.parse(readFileSync(archivePath!, 'utf8')) as {
    dryRun: boolean; captured: Record<string, ExperimentCapture>;
    cases: Array<{ scenario: string; promptSha256: string; evidenceHash: string; outcome: unknown }>;
  };
  expect(archive.dryRun).toBe(true);
  expect(archive.cases.map((item) => item.scenario)).toEqual(oracles.map((oracle) => oracle.id));
  for (const oracle of oracles) {
    const recorded = archive.cases.find((item) => item.scenario === oracle.id)!;
    const capture = archive.captured[oracle.id];
    expect(recorded.outcome).toBeNull();
    expect(hashValue(capture.evidence)).toBe(recorded.evidenceHash);
    const { context, prompt } = prepareRuntimeExplanation(oracle.id + ':' + capture.evidenceHash, capture.evidence, 'direct', STRUCTURED_EVIDENCE_REVISION);
    expect(hashValue(prompt)).toBe(recorded.promptSha256);
    expect(context.canGenerate).toBe(true);
    expect(detectSecrets(prompt.system + '\n' + prompt.user)).toEqual([]);
    const facts = context.facts.filter((fact) => 'path' in fact && fact.path === oracle.path);
    const ids: string[] = [];
    for (const [key, ours, theirs] of ('pairs' in oracle ? oracle.pairs : [])) {
      const fact = facts.find((item) => item.kind === 'assignment' && item.key === key);
      expect(fact).toMatchObject({ ours: { presence: 'observed', value: ours }, theirs: { presence: 'observed', value: theirs } });
      if (fact?.kind !== 'assignment') throw new Error('Required assignment is missing');
      const source = context.evidence.find((item) => item.id === fact.evidenceId)!;
      const boundary = source.text.indexOf('\ntheirs (MERGE_HEAD, incoming branch):\n');
      expect(fact.ours.span.end).toBeLessThanOrEqual(boundary);
      expect(fact.theirs.span.start).toBeGreaterThan(boundary);
      const separator = oracle.id === 'S08' ? ': ' : '=';
      expect(source.text.slice(fact.ours.span.start, fact.ours.span.end)).toBe(key + separator + ours);
      expect(source.text.slice(fact.theirs.span.start, fact.theirs.span.end)).toBe(key + separator + theirs);
      ids.push(fact.id);
    }
    if ('text' in oracle) {
      const fact = facts.find((item) => item.kind === 'text-difference');
      if (fact?.kind !== 'text-difference') throw new Error('Required text difference is missing');
      expect(fact.ours.excerpt).toContain(oracle.text[0]);
      expect(fact.theirs.excerpt).toContain(oracle.text[1]);
      expect(prompt.user).not.toContain(oracle.text[0]);
      expect(prompt.user).not.toContain(oracle.text[1]);
      ids.push(fact.id);
    }
    if (oracle.id === 'S09') {
      const fact = facts.find((item) => item.kind === 'markerless');
      expect(fact).toMatchObject({ content: 'unknown', stages: { base: { presence: 'observed' }, ours: { presence: 'observed' }, theirs: { presence: 'absent' } } });
      ids.push(fact!.id);
    }
    const pick = (kind: string) => ({ kind, factIds: ids });
    const reply = { schemaVersion: 'structured-facts-v1', interpretation: pick(oracle.categories[0]), risks: [],
      uncertainties: [pick(oracle.categories[1])], humanDecisionNeeded: pick(oracle.categories[2]) };
    const result = evaluateRuntimeExplanation(JSON.stringify(reply), context);
    expect(result.validation.status, oracle.id).toBe('accepted');
    expect(result.renderedExplanation).toContain(oracle.path);
    expect(result.renderedExplanation).toMatch(/Developer decision\n(?:Which|Can you inspect)/);
    expect(detectSecrets(result.renderedExplanation)).toEqual([]);
    if (oracle.id === 'S05') expect(result.renderedExplanation).toContain('observed value masked');
    if (oracle.id === 'S09') expect(result.renderedExplanation).toContain('content unknown');
  }
});
