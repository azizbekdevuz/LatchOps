import { afterAll, expect, it } from 'vitest';
import { buildEvidence } from '@/lib/review/evidence';
import { directWireSchema } from '@/lib/review/direct-providers';
import { captureState, createReviewWorkspace, materializeRepo } from '@/lib/review/isolated';
import { evaluateRuntimeExplanation, prepareRuntimeExplanation } from '@/lib/review/runtime-explanation';
import { REVIEW_SCENARIOS } from '@/lib/review/scenarios';
import { STRUCTURED_DECISION_OUTPUT_SCHEMA, STRUCTURED_EVIDENCE_REVISION } from '@/lib/review/structured-pipeline';

const rows: Array<{ scenario: string; choices: number; inspections: number; oldInspect: number; canGenerate: boolean }> = [];

it.concurrent.each(REVIEW_SCENARIOS)('audits the captured decision scopes for $id', async (scenario) => {
  const workspace = createReviewWorkspace();
  try {
    await materializeRepo(workspace, scenario.repo);
    const { evidence, evidenceHash, redaction } = buildEvidence(await captureState(workspace));
    expect(redaction.verifiedClean).toBe(true);
    const id = scenario.id + ':' + evidenceHash;
    const direct = prepareRuntimeExplanation(id, evidence, 'direct');
    const rag = prepareRuntimeExplanation(id, evidence, 'rag');
    const old = JSON.parse(prepareRuntimeExplanation(id, evidence, 'direct', STRUCTURED_EVIDENCE_REVISION).prompt.user);
    const prompt = JSON.parse(direct.prompt.user);
    const actions = prompt.requiredDecisionEvidenceIds;
    expect(JSON.parse(rag.prompt.user).requiredDecisionEvidenceIds).toEqual(actions);
    rows.push({ scenario: scenario.id, choices: actions.chooseObserved.length, inspections: actions.inspectFirst.length,
      oldInspect: old.eligibleFactIds.humanDecisionNeeded['inspect-evidence'].length, canGenerate: direct.context.canGenerate });
    const expectations: Record<string, number[]> = {
      S05: [1, 1], S07: [1, 0], S08: [1, 0], S09: [0, 1], S20: [1, 0],
    };
    const expected = expectations[scenario.id];
    if (expected) expect([actions.chooseObserved.length, actions.inspectFirst.length]).toEqual(expected);
    if (!direct.context.canGenerate) {
      expect(evaluateRuntimeExplanation('', direct.context).validation.status).toBe('rejected');
      return;
    }
    function pick(section: string) {
      const options = Object.entries(prompt.eligibleFactIds[section] as Record<string, string[]>);
      const [kind, ids] = options.find(([, references]) => references.length > 0)!;
      return { kind, factIds: ids.slice(0, 1) };
    }
    const mock = { schemaVersion: prompt.schemaVersion, interpretation: pick('interpretation'), risks: [],
      uncertainties: [pick('uncertainties')], humanDecisionNeeded: actions };
    expect(evaluateRuntimeExplanation(JSON.stringify(mock), direct.context).decisionUsefulness?.status).toBe('pass');
    if (scenario.id === 'S21') {
      expect(actions.chooseObserved).toHaveLength(20);
      expect(new Set(actions.chooseObserved).size).toBe(20);
      expect(actions.inspectFirst).toHaveLength(1);
      expect(direct.schema).toEqual(STRUCTURED_DECISION_OUTPUT_SCHEMA);
      expect(STRUCTURED_DECISION_OUTPUT_SCHEMA.properties.humanDecisionNeeded.properties.chooseObserved).not.toHaveProperty('maxItems');
      expect(directWireSchema(direct.schema)).toMatchObject({ properties: { humanDecisionNeeded: {
        properties: { chooseObserved: { type: 'array', items: { type: 'string' } } },
      } } });
      const wire = directWireSchema(direct.schema) as typeof STRUCTURED_DECISION_OUTPUT_SCHEMA;
      expect(wire.properties.humanDecisionNeeded.properties.chooseObserved).not.toHaveProperty('maxItems');
      expect(Buffer.byteLength(JSON.stringify(mock), 'utf8')).toBeLessThan(1280);
      const partial = { ...mock, humanDecisionNeeded: { ...actions, chooseObserved: actions.chooseObserved.slice(0, 19) } };
      expect(evaluateRuntimeExplanation(JSON.stringify(partial), direct.context)).toMatchObject({
        groundingStatus: 'accepted', validation: { status: 'rejected', schemaValid: true }, decisionUsefulness: { status: 'fail' },
      });
      console.log('S21 response preflight: 20 observed choices, one inspection, ' + Buffer.byteLength(JSON.stringify(mock), 'utf8') + ' compact UTF-8 bytes');
    }
    const omitted = { ...mock, humanDecisionNeeded: { chooseObserved: [], inspectFirst: [] } };
    expect(evaluateRuntimeExplanation(JSON.stringify(omitted), direct.context)).toMatchObject({
      groundingStatus: 'accepted', validation: { status: 'rejected', schemaValid: true }, decisionUsefulness: { status: 'fail' },
    });
  } finally {
    await workspace.dispose();
  }
}, 180_000);

afterAll(() => {
  console.log('Decision scope audit ' + JSON.stringify(rows.sort((a, b) => a.scenario.localeCompare(b.scenario))));
});
