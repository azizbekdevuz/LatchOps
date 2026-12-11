import { expect, it } from 'vitest';
import { authorizeExecution, isDeniedCommand } from './authorize';
import { buildEvidence } from './evidence';
import { captureState, createReviewWorkspace, executeAuthorized, materializeRepo } from './isolated';
import { getScenario } from './scenarios';
import { prepareStructuredReview, STRUCTURED_EVIDENCE_REVISION } from './structured-pipeline';

it('checks a markerless conflict against Git index, no-op and merge-tree oracles', async () => {
  const ws = createReviewWorkspace();
  try {
    const scenario = getScenario('S09')!;
    await materializeRepo(ws, scenario.repo);
    const state = await captureState(ws);
    const built = buildEvidence(state);
    const path = 'legacy-routes.json';
    const git = async (...args: string[]) => (await ws.execGit(args)).stdout.trim();
    const head = await git('rev-parse', 'HEAD');
    const mergeHead = await git('rev-parse', 'MERGE_HEAD');
    const index = await git('ls-files', '-u', '--', path);
    expect(index.split('\n').map((row) => row.split('\t')[0].split(' ').at(-1))).toEqual(['1', '2']);
    const items = built.evidence.items;
    const structured = prepareStructuredReview({ incidentId: 'S09-oracle', items, authorizedEvidenceIds: items.map((item) => item.id) }, STRUCTURED_EVIDENCE_REVISION);
    expect(structured.facts.find((fact) => fact.kind === 'markerless')).toMatchObject({
      path, content: 'unknown', stages: { base: { presence: 'observed' }, ours: { presence: 'observed' }, theirs: { presence: 'absent' } },
    });

    const now = new Date();
    const request = {
      actor: { id: 'requester', role: 'requester' as const, name: 'Requester' },
      incident: { incidentType: 'merge_conflict', source: 'scenario', executed: false, requestedBy: 'requester' },
      plan: state.plan, requestedAlternativeId: 'complete_merge', now,
      approvedSnapshot: { evidenceHash: built.evidenceHash, planHash: built.planHash },
      currentEvidenceHash: built.evidenceHash, coverage: built.evidence.coverage,
    };
    const execute = (auth: ReturnType<typeof authorizeExecution>, resolution: Record<string, string>) =>
      executeAuthorized({ ws, plan: state.plan, alternativeId: 'complete_merge', auth, before: state.signals, resolution });
    expect((await execute(authorizeExecution({ ...request, decisions: [] }), scenario.repo.resolution)).verdict).toBe('BLOCKED');
    const auth = authorizeExecution({ ...request, decisions: [{
      id: 'approval', decision: 'approve', actorRole: 'approver', actorId: 'approver', selectedAlternativeId: 'complete_merge',
      evidenceHash: built.evidenceHash, planHash: built.planHash, createdAt: now, expiresAt: new Date(now.getTime() + 600_000),
    }] });
    expect(auth.allowed).toBe(true);
    expect((await execute(auth, {})).reasons).toContain('explicit isolated resolution content is required for exactly the unmerged paths');
    expect(await git('rev-parse', 'HEAD')).toBe(head);
    expect(await git('rev-parse', 'MERGE_HEAD')).toBe(mergeHead);
    expect(await git('ls-files', '-u', '--', path)).toBe(index);

    const result = await execute(auth, scenario.repo.resolution);
    expect(result.verdict).toBe('VERIFIED');
    expect(await git('show', '-s', '--format=%P', 'HEAD')).toBe(head + ' ' + mergeHead);
    expect(await git('ls-files', '-u')).toBe('');
    expect(await git('show', 'HEAD:' + path)).toBe(scenario.repo.resolution[path].trim());
    expect(await git('diff', '--name-only', head, 'HEAD')).toBe('');
    const add = auth.commands.find((cmd) => cmd.args[0] === 'add')!;
    expect(isDeniedCommand({ ...add, args: ['add', '-A'] })).toMatch(/explicit literal/);
    expect(isDeniedCommand({ ...add, args: ['add', '--', ':(literal).'] })).toMatch(/explicit literal/);
    expect(isDeniedCommand({ ...add, args: ['add', '--', '*.json'] })).toMatch(/explicit literal/);
  } finally {
    await ws.dispose();
  }
}, 90_000);
