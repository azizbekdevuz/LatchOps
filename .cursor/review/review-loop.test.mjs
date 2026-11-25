import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyCommand } from './guard-command.mjs';
import {
  MAX_CORRECTION_ITERATIONS,
  collectChanges,
  decideStop,
  handleStop,
  readActiveMilestone,
  startMilestone,
} from './review-loop.mjs';

const latchopsRoot = join(import.meta.dirname, '..', '..');
const keep = [];

function git(cwd, args) {
  execFileSync('git', ['-C', cwd, '-c', 'user.email=review@example.com', '-c', 'user.name=Review', ...args], {
    encoding: 'utf8',
    windowsHide: true,
    stdio: 'pipe',
  });
}

function tempRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'latchops-review-'));
  keep.push(cwd);
  git(cwd, ['init']);
  writeFileSync(join(cwd, 'README.md'), 'base\n', 'utf8');
  git(cwd, ['add', 'README.md']);
  git(cwd, ['commit', '-m', 'baseline']);
  return cwd;
}

function passingReview(manifest, milestone) {
  return {
    schemaVersion: 1,
    authorRole: 'code-reviewer',
    milestoneId: milestone.id,
    runId: manifest.runId,
    baselineSha: milestone.baselineSha,
    reviewedHeadSha: manifest.headSha,
    worktreeFingerprint: manifest.worktreeFingerprint,
    acceptance: 'pass',
    summary: 'Criteria met.',
    findings: [],
    tests: { status: 'pass', reportPath: 'test-report.json' },
  };
}

after(() => {
  for (const cwd of keep) rmSync(cwd, { recursive: true, force: true });
});

describe('baseline and diff', () => {
  it('records HEAD and pre-existing edits without overwriting an open milestone', () => {
    const cwd = tempRepo();
    writeFileSync(join(cwd, 'README.md'), 'user edit\n', 'utf8');
    const milestone = startMilestone(cwd, { id: 'demo', title: 'Demo', acceptanceCriteria: ['Keep the user edit'] });
    assert.equal(milestone.baselineSha, execFileSync('git', ['-C', cwd, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
    assert.ok(milestone.preExistingPaths.includes('README.md'));
    assert.equal(readFileSync(join(cwd, 'README.md'), 'utf8'), 'user edit\n');
    assert.throws(() => startMilestone(cwd, { id: 'other' }), /already open/);
  });

  it('records committed, staged, and unstaged changes separately', () => {
    const cwd = tempRepo();
    const milestone = startMilestone(cwd, { id: 'range', acceptanceCriteria: ['See every change'] });
    writeFileSync(join(cwd, 'committed.txt'), 'c\n', 'utf8');
    git(cwd, ['add', 'committed.txt']);
    git(cwd, ['commit', '-m', 'add committed']);
    writeFileSync(join(cwd, 'staged.txt'), 's\n', 'utf8');
    git(cwd, ['add', 'staged.txt']);
    writeFileSync(join(cwd, 'README.md'), 'unstaged edit\n', 'utf8');
    writeFileSync(join(cwd, 'untracked.txt'), 'new\n', 'utf8');
    const { manifest } = collectChanges(cwd, milestone, 'run-1');
    assert.deepEqual(manifest.files.committed, ['committed.txt']);
    assert.deepEqual(manifest.files.staged, ['staged.txt']);
    assert.deepEqual(manifest.files.unstaged, ['README.md']);
    assert.deepEqual(manifest.files.untracked, ['untracked.txt']);
    const captured = manifest.untracked.find((entry) => entry.path === 'untracked.txt');
    assert.equal(captured.status, 'captured');
    assert.match(captured.text, /new/);
    assert.equal(manifest.baselineSha, milestone.baselineSha);
    const committedPatch = readFileSync(join(cwd, '.cursor', 'review-runs', 'range', 'run-1', 'diff-committed.patch'), 'utf8');
    assert.match(committedPatch, /committed\.txt/);
    assert.doesNotMatch(committedPatch, /unstaged\.txt/);
  });
});

describe('stop decisions', () => {
  const milestone = { id: 'm', status: 'open', baselineSha: 'abc', correctionIterations: 0, preExistingPaths: [], requiredCommands: ['node --test ok'] };
  const manifest = { headSha: 'abc', worktreeFingerprint: 'fp', baselineSha: 'abc', runId: 'r', incompleteEvidence: [] };
  const testReport = { status: 'pass', headSha: 'abc', worktreeFingerprint: 'fp', commands: [{ command: 'node --test ok', exitCode: 0, summary: 'pass 1' }] };

  it('does not continue after abort, error, or a missing status', () => {
    for (const status of ['aborted', 'error', undefined]) {
      const decision = decideStop({ status, loopCount: 0, milestone, manifest, review: null, testReport: null, runRelativeDir: 'run' });
      assert.deepEqual(decision.output, {});
      assert.notEqual(decision.milestoneUpdate.status, 'accepted');
    }
  });

  it('requests a follow-up with findings when the gate fails', () => {
    const review = {
      ...passingReview(manifest, milestone),
      acceptance: 'fail',
      findings: [{ id: 'F1', severity: 'high', file: 'app.js', line: 4, evidence: 'returns 1', requiredCorrection: 'return 0' }],
      tests: { status: 'fail' },
    };
    const decision = decideStop({ status: 'completed', loopCount: 0, milestone, manifest, review, testReport: { status: 'fail', commands: [] }, runRelativeDir: 'run' });
    assert.match(decision.output.followup_message, /return 0/);
    assert.match(decision.output.followup_message, /app\.js:4/);
    assert.equal(decision.milestoneUpdate.correctionIterations, 1);
  });

  it('stops after three correction follow-ups and still accepts a passing review', () => {
    const exhausted = decideStop({
      status: 'completed',
      loopCount: 1,
      milestone: { ...milestone, correctionIterations: MAX_CORRECTION_ITERATIONS },
      manifest,
      review: null,
      testReport: null,
      runRelativeDir: 'run',
    });
    assert.deepEqual(exhausted.output, {});
    assert.equal(exhausted.milestoneUpdate.status, 'correction-limit');

    const cappedByCursor = decideStop({
      status: 'completed',
      loopCount: MAX_CORRECTION_ITERATIONS,
      milestone,
      manifest,
      review: null,
      testReport: null,
      runRelativeDir: 'run',
    });
    assert.deepEqual(cappedByCursor.output, {});

    const accepted = decideStop({
      status: 'completed',
      loopCount: 2,
      milestone: { ...milestone, correctionIterations: 2 },
      manifest,
      review: passingReview(manifest, milestone),
      testReport,
      runRelativeDir: 'run',
    });
    assert.deepEqual(accepted.output, {});
    assert.equal(accepted.milestoneUpdate.status, 'accepted');
  });

  it('rejects a passing verdict that still has a high finding or a stale HEAD', () => {
    const dirty = decideStop({
      status: 'completed',
      loopCount: 0,
      milestone,
      manifest,
      review: { ...passingReview(manifest, milestone), findings: [{ severity: 'high', file: 'a.js', line: 1, evidence: 'x', requiredCorrection: 'y' }] },
      testReport,
      runRelativeDir: 'run',
    });
    assert.match(dirty.output.followup_message, /Approval was not accepted/);

    const stale = decideStop({
      status: 'completed',
      loopCount: 0,
      milestone,
      manifest,
      review: { ...passingReview(manifest, milestone), reviewedHeadSha: 'other' },
      testReport,
      runRelativeDir: 'run',
    });
    assert.match(stale.output.followup_message, /fresh review/);
  });

  it('does not accept a passing report that executed no required command', () => {
    const decision = decideStop({
      status: 'completed',
      loopCount: 0,
      milestone,
      manifest,
      review: passingReview(manifest, milestone),
      testReport: { status: 'pass', commands: [], headSha: 'abc', worktreeFingerprint: 'fp' },
      runRelativeDir: 'run',
    });
    assert.match(decision.output.followup_message, /no executed commands/);
  });
});

describe('hook process on Windows', () => {
  it('emits an empty object when the session is aborted', () => {
    const cwd = tempRepo();
    startMilestone(cwd, { id: 'hook', acceptanceCriteria: ['Do not continue'] });
    const result = spawnSync(process.execPath, [join(latchopsRoot, '.cursor', 'hooks', 'review-stop.mjs')], {
      input: JSON.stringify({ hook_event_name: 'stop', status: 'aborted', loop_count: 0, conversation_id: 'conv-1', workspace_roots: [cwd] }),
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), {});
    assert.equal(readActiveMilestone(cwd).lastStopStatus, 'aborted');
  });

  it('follows up once when a completed stop has no review, then stops at the cap', () => {
    const cwd = tempRepo();
    startMilestone(cwd, { id: 'hook-loop', acceptanceCriteria: ['Need a review'] });
    const outputs = [];
    for (let index = 0; index < 4; index += 1) {
      const result = spawnSync(process.execPath, [join(latchopsRoot, '.cursor', 'hooks', 'review-stop.mjs')], {
        input: JSON.stringify({ hook_event_name: 'stop', status: 'completed', loop_count: index, conversation_id: 'conv-2', workspace_roots: [cwd] }),
        encoding: 'utf8',
        windowsHide: true,
      });
      assert.equal(result.status, 0, result.stderr);
      outputs.push(JSON.parse(result.stdout));
    }
    assert.match(outputs[0].followup_message, /quality gate is not accepted/);
    assert.match(outputs[1].followup_message, /quality gate is not accepted/);
    assert.match(outputs[2].followup_message, /quality gate is not accepted/);
    assert.deepEqual(outputs[3], {});
    assert.equal(readActiveMilestone(cwd).status, 'correction-limit');
    assert.ok(existsSync(join(cwd, '.cursor', 'review-runs', 'hook-loop', 'latest.json')));
  });

  it('accepts a fresh reviewer artifact and ignores a different conversation', () => {
    const cwd = tempRepo();
    const milestone = startMilestone(cwd, { id: 'hook-pass', acceptanceCriteria: ['Pass'], requiredCommands: ['node --test ok'] });
    const { manifest, runDir } = collectChanges(cwd, milestone, 'reviewed');
    writeFileSync(
      join(runDir, 'test-report.json'),
      JSON.stringify({
        schemaVersion: 1,
        authorRole: 'test-runner',
        status: 'pass',
        headSha: manifest.headSha,
        worktreeFingerprint: manifest.worktreeFingerprint,
        commands: [{ command: 'node --test ok', exitCode: 0, summary: 'pass 1' }],
      }),
      'utf8',
    );
    writeFileSync(join(runDir, 'review.json'), JSON.stringify(passingReview(manifest, milestone)), 'utf8');
    const same = spawnSync(process.execPath, [join(latchopsRoot, '.cursor', 'hooks', 'review-stop.mjs')], {
      input: JSON.stringify({ hook_event_name: 'stop', status: 'completed', loop_count: 0, conversation_id: 'conv-pass', workspace_roots: [cwd] }),
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.deepEqual(JSON.parse(same.stdout), {});
    assert.equal(readActiveMilestone(cwd).status, 'accepted');
    writeFileSync(join(cwd, '.cursor', 'milestones', 'active.json'), JSON.stringify({ ...readActiveMilestone(cwd), status: 'open', conversationId: 'conv-pass' }), 'utf8');
    const other = spawnSync(process.execPath, [join(latchopsRoot, '.cursor', 'hooks', 'review-stop.mjs')], {
      input: JSON.stringify({ hook_event_name: 'stop', status: 'completed', loop_count: 0, conversation_id: 'someone-else', workspace_roots: [cwd] }),
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.deepEqual(JSON.parse(other.stdout), {});
    assert.equal(readActiveMilestone(cwd).conversationId, 'conv-pass');
  });
});

describe('untracked evidence', () => {
  it('changes the fingerprint when an untracked file changes and marks an oversized file incomplete', () => {
    const cwd = tempRepo();
    const milestone = startMilestone(cwd, { id: 'untracked', requiredCommands: ['node --test ok'] });
    writeFileSync(join(cwd, 'note.txt'), 'one\n', 'utf8');
    const first = collectChanges(cwd, milestone, 'u1');
    writeFileSync(join(cwd, 'note.txt'), 'two\n', 'utf8');
    const second = collectChanges(cwd, milestone, 'u2');
    assert.notEqual(first.manifest.worktreeFingerprint, second.manifest.worktreeFingerprint);
    assert.match(second.manifest.untracked.find((entry) => entry.path === 'note.txt').text, /two/);
    writeFileSync(join(cwd, 'big.bin'), 'x'.repeat(100_001), 'utf8');
    const third = collectChanges(cwd, milestone, 'u3');
    assert.ok(third.manifest.incompleteEvidence.some((entry) => entry.path === 'big.bin' && entry.status === 'oversized'));
    const blocked = decideStop({
      status: 'completed',
      loopCount: 0,
      milestone,
      manifest: third.manifest,
      review: passingReview(third.manifest, milestone),
      testReport: { status: 'pass', commands: [{ command: 'node --test ok', exitCode: 0, summary: 'pass 1' }] },
      runRelativeDir: 'run',
    });
    assert.match(blocked.output.followup_message, /could not be inspected/);
  });
});

describe('shell guard', () => {
  it('returns deny JSON from the hook process', () => {
    const result = spawnSync(process.execPath, [join(latchopsRoot, '.cursor', 'hooks', 'guard-shell.mjs')], {
      input: JSON.stringify({ command: 'git push --force origin main', cwd: 'D:\\repo', sandbox: false }),
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).permission, 'deny');
  });

  it('denies push, deploy, and Anthropic calls, and allows local git status', () => {
    assert.equal(classifyCommand('git push origin HEAD').permission, 'deny');
    assert.equal(classifyCommand('git reset --hard HEAD').permission, 'deny');
    assert.equal(classifyCommand('npx wrangler deploy').permission, 'deny');
    assert.equal(classifyCommand('curl https://api.anthropic.com/v1/messages').permission, 'deny');
    const invalid = spawnSync(process.execPath, [join(latchopsRoot, '.cursor', 'hooks', 'guard-shell.mjs')], {
      input: '{',
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(JSON.parse(invalid.stdout).permission, 'deny');
    const missing = spawnSync(process.execPath, [join(latchopsRoot, '.cursor', 'hooks', 'guard-shell.mjs')], {
      input: JSON.stringify({ cwd: 'D:\\repo' }),
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(JSON.parse(missing.stdout).permission, 'deny');
    assert.equal(classifyCommand('git status --short').permission, 'allow');
    assert.equal(classifyCommand('git diff HEAD').permission, 'allow');
  });
});
