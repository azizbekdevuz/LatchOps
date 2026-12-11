import type { StructuredGitFact } from './structured-facts';
import type { EvidenceItem } from './types';

type Scope = { evidenceId: string; location: string; settings: string[]; text: boolean; checks: string[] };
export type DeveloperActions = { chooseObserved: string[]; inspectFirst: string[] };
export type DecisionUsefulness = { status: 'pass' | 'fail'; reasons: string[] };

export function buildDecisionScopes(facts: readonly StructuredGitFact[], evidence: readonly EvidenceItem[]): Scope[] {
  return evidence.flatMap((item) => {
    const rows = facts.filter((fact) => fact.evidenceId === item.id);
    const hunk = rows.find((fact) => fact.kind === 'hunk');
    const markerless = rows.find((fact) => fact.kind === 'markerless');
    const gap = rows.find((fact) => fact.kind === 'capture-gap');
    if (item.kind !== 'conflict' && !gap) return [];
    const assignments = rows.filter((fact) => fact.kind === 'assignment');
    const text = rows.some((fact) => fact.kind === 'text-difference');
    const settings = assignments.filter((row) => row.ours.presence === 'observed'
      && row.theirs.presence === 'observed' && row.ours.value !== row.theirs.value).map((row) => row.key);
    const checks: string[] = [];
    if (gap) {
      if (gap.omittedPaths) checks.push('Recapture all omitted unmerged paths.');
      if (gap.omittedBlocks) checks.push('Recapture all omitted conflict blocks.');
    } else if (markerless) {
      checks.push('Inspect the unmerged index stages and compare the available versions before deciding whether to keep or remove the path.');
    } else if (hunk) {
      const clipped = (['ours', 'theirs'] as const).filter((side) => hunk.sides[side].status === 'truncated');
      if (clipped.length) checks.push('Inspect the full ' + clipped.join(' and ') + ' side of this truncated hunk.');
      if (assignments.some((row) => [row.ours.presence, row.theirs.presence].includes('masked'))) {
        checks.push('Compare the masked settings locally. Keep credential values private.');
      }
      if (assignments.some((row) => [row.ours.presence, row.theirs.presence].some((side) => side === 'absent' || side === 'unknown'))) {
        checks.push('Check missing or unverified settings against both index versions.');
      }
      if (!text && (!settings.length || (!clipped.length && (!hunk.sides.ours.fullyParsed || !hunk.sides.theirs.fullyParsed)))) {
        checks.push('Compare the original hunk and both index versions for differences the capture could not verify.');
      }
    } else {
      checks.push('Recapture this unparsed conflict item locally and compare the available index stages.');
    }
    const location = hunk ? hunk.path + ' hunk ' + hunk.hunk : markerless?.path ?? (gap ? 'Incident coverage' : 'Unparsed conflict item');
    return [{ evidenceId: item.id, location, settings, text, checks }];
  });
}

export function requiredDeveloperActions(scopes: readonly Scope[]): DeveloperActions {
  return {
    chooseObserved: scopes.filter((scope) => scope.settings.length || scope.text).map((scope) => scope.evidenceId),
    inspectFirst: scopes.filter((scope) => scope.checks.length).map((scope) => scope.evidenceId),
  };
}

export function gradeDeveloperActions(actions: DeveloperActions, scopes: readonly Scope[]): DecisionUsefulness {
  const expected = requiredDeveloperActions(scopes);
  const reasons: string[] = [];
  for (const key of ['chooseObserved', 'inspectFirst'] as const) {
    if (new Set(actions[key]).size !== actions[key].length) reasons.push(key + ': duplicate scope');
    const missing = expected[key].filter((id) => !actions[key].includes(id));
    const irrelevant = actions[key].filter((id) => !expected[key].includes(id));
    if (missing.length) reasons.push(key + ': missing required scope ' + missing.join(', '));
    if (irrelevant.length) reasons.push(key + ': irrelevant scope ' + irrelevant.join(', '));
  }
  return { status: reasons.length ? 'fail' : 'pass', reasons };
}

export function renderDeveloperActions(actions: DeveloperActions, scopes: readonly Scope[]): string[] {
  const inspect = scopes.filter((scope) => actions.inspectFirst.includes(scope.evidenceId)).flatMap((scope) =>
    scope.checks.map((check) => scope.location + ' — ' + check + ' [' + scope.evidenceId + ']'));
  const choices = scopes.filter((scope) => actions.chooseObserved.includes(scope.evidenceId)).flatMap((scope) => [
    ...(scope.settings.length ? ['Choose the displayed values to keep in ' + scope.location + ' (' + scope.settings.join(', ') + '). [' + scope.evidenceId + ']'] : []),
    ...(scope.text ? ['Choose or combine the displayed wording in ' + scope.location + '. [' + scope.evidenceId + ']'] : []),
  ]);
  return [
    ...(inspect.length ? ['Inspect before resolving', ...inspect] : []),
    ...(choices.length ? [inspect.length ? 'Observed choices after inspection' : 'Observed choices', ...choices] : []),
  ];
}
