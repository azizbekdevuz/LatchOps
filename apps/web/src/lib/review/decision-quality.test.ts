import { expect, it } from 'vitest';
import { evaluateRuntimeExplanation } from './runtime-explanation';
import { prepareStructuredReview, STRUCTURED_DECISION_REVISION } from './structured-pipeline';
import type { EvidenceItem } from './types';

function hunk(id: string, path: string, ours: string, theirs: string): EvidenceItem {
  return { id, kind: 'conflict', label: 'Conflict', untrusted: true,
    source: 'snapshot.unmergedFiles[' + path + '].conflictBlocks[0]',
    text: 'path=' + path + '; block=1; lines=1-6\nours (HEAD, current branch):\n' + ours
      + '\ntheirs (MERGE_HEAD, incoming branch):\n' + theirs };
}

it('requires independently scoped choices and inspections even when every submitted citation is valid', () => {
  const items = [
    hunk('E1', '.env.production', 'DB_POOL=10\nDB_PASSWORD=[REDACTED:secret]', 'DB_POOL=20\nDB_PASSWORD=[REDACTED:secret]'),
    hunk('E2', 'notes.md', 'older note', 'newer note'),
  ];
  const context = prepareStructuredReview({ incidentId: 'sample', items, authorizedEvidenceIds: ['E1', 'E2'] }, STRUCTURED_DECISION_REVISION);
  expect(context.prompt.system).toContain('zero to three risks, and one to three uncertainties');
  const assignment = context.facts.find((fact) => fact.kind === 'assignment' && fact.key === 'DB_POOL')!;
  const row = { kind: 'intended-values', factIds: [assignment.id] };
  const grade = (chooseObserved: string[], inspectFirst: string[]) => evaluateRuntimeExplanation(JSON.stringify({
    schemaVersion: 'structured-facts-v1', interpretation: { ...row, kind: 'competing-values' }, risks: [],
    uncertainties: [row], humanDecisionNeeded: { chooseObserved, inspectFirst },
  }), context);
  for (const [choose, inspect, reason] of [
    [[], ['E1'], 'chooseObserved: missing required scope E1, E2'],
    [['E1', 'E2'], [], 'inspectFirst: missing required scope E1'],
    [['E1'], ['E1'], 'chooseObserved: missing required scope E2'],
    [['E1', 'E2'], ['E1', 'E2'], 'inspectFirst: irrelevant scope E2'],
    [['E1', 'E1', 'E2'], ['E1'], 'chooseObserved: duplicate scope'],
  ] as [string[], string[], string][]) {
    expect(grade(choose, inspect)).toMatchObject({ groundingStatus: 'accepted', validation: { status: 'rejected', schemaValid: true },
      decisionUsefulness: { status: 'fail', reasons: expect.arrayContaining([reason]) } });
    expect(grade(choose, inspect).renderedExplanation).toContain('No validated model interpretation');
  }
  const valid = grade(['E1', 'E2'], ['E1']);
  expect(valid).toMatchObject({ groundingStatus: 'accepted', validation: { status: 'accepted' }, decisionUsefulness: { status: 'pass' } });
  expect(valid.renderedExplanation).toMatch(/Inspect before resolving[\s\S]*Keep credential values private[\s\S]*Observed choices after inspection[\s\S]*DB_POOL[\s\S]*Choose or combine/);
  expect(grade(['E1', 'E2'], ['E999']).groundingStatus).toBe('rejected');
});

it('does not request a value choice from markerless or unparsed conflict evidence', () => {
  const items = [
    { ...hunk('E1', 'removed.json', '', ''), source: 'snapshot.unmergedFiles[removed.json]',
      text: 'path=removed.json; no conflict-marker blocks found\nindex stages (porcelain v2): observed, observed, absent' },
    hunk('E2', 'binary.bin', 'opaque', 'other opaque'),
  ];
  const context = prepareStructuredReview({ incidentId: 'sample', items, authorizedEvidenceIds: ['E1', 'E2'] }, STRUCTURED_DECISION_REVISION);
  expect(JSON.parse(context.prompt.user).requiredDecisionEvidenceIds).toEqual({ chooseObserved: [], inspectFirst: ['E1', 'E2'] });
  const view = evaluateRuntimeExplanation('', context).renderedExplanation;
  expect(view).toMatch(/Inspect the unmerged index stages[\s\S]*Compare the original hunk/);
  expect(view).not.toContain('Observed choices');
});
