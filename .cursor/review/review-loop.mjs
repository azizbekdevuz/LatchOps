import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const MAX_CORRECTION_ITERATIONS = 3;
export const REVIEW_SCHEMA_VERSION = 1;

const SECRET_LINE = /gsk_[A-Za-z0-9]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const SECRET_PATH = /(^|\/)\.env($|\.)|(^|\/)credentials\.json$|\.pem$|id_rsa/i;
const MAX_UNTRACKED_BYTES = 100_000;

export function milestonePaths(root) {
  const dir = join(root, '.cursor', 'milestones');
  return { dir, active: join(dir, 'active.json') };
}

export function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
}

function tryGit(root, args) {
  try {
    return git(root, args);
  } catch (error) {
    return '';
  }
}

export function redactPatch(text) {
  const lines = text.split(/\r?\n/).map((line) => (SECRET_LINE.test(line) ? '[REDACTED secret-like line omitted from review artifact]' : line));
  return lines.join('\n');
}

export function fingerprint(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeJson(path, value) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2), 'utf8');
}

function statusPaths(porcelain) {
  return porcelain
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => line.slice(3).replace(/^"|"$/g, ''));
}

function isReviewBookkeeping(path) {
  return path.replace(/\\/g, '/').startsWith('.cursor/review-runs/') || path.replace(/\\/g, '/').startsWith('.cursor/milestones/');
}

function visibleStatus(porcelain) {
  return porcelain
    .split(/\r?\n/)
    .filter((line) => line && !isReviewBookkeeping(line.slice(3)))
    .join('\n');
}

const DIFF_PATHS = ['.', ':(exclude).cursor/review-runs', ':(exclude).cursor/milestones'];

function untrackedPaths(status) {
  return status
    .split(/\r?\n/)
    .filter((line) => line.startsWith('?? '))
    .map((line) => line.slice(3).replace(/^"|"$/g, ''))
    .filter((path) => path && !isReviewBookkeeping(path));
}

function hashUntracked(root, paths) {
  return paths.map((path) => {
    const inspected = inspectUntracked(root, path);
    return { path, status: inspected.status, sha256: inspected.sha256 || null, reason: inspected.reason || null };
  });
}

function inspectUntracked(root, relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  if (SECRET_PATH.test(normalized)) return { path: relPath, status: 'secret-skipped', reason: 'path looks secret; contents were not copied' };
  const absolute = join(root, relPath);
  let stat;
  try {
    stat = statSync(absolute);
  } catch (error) {
    return { path: relPath, status: 'unreadable', reason: error instanceof Error ? error.message : 'unreadable' };
  }
  if (!stat.isFile()) return { path: relPath, status: 'skipped-nonfile', reason: 'not a regular file' };
  if (stat.size > MAX_UNTRACKED_BYTES) return { path: relPath, status: 'oversized', reason: `${stat.size} bytes exceeds ${MAX_UNTRACKED_BYTES}` };
  let buffer;
  try {
    buffer = readFileSync(absolute);
  } catch (error) {
    return { path: relPath, status: 'unreadable', reason: error instanceof Error ? error.message : 'unreadable' };
  }
  if (buffer.subarray(0, 8000).includes(0)) return { path: relPath, status: 'binary', reason: 'file contains a NUL byte' };
  const sha256 = fingerprint(buffer);
  return { path: relPath, status: 'captured', reason: null, sha256, bytes: buffer.length, text: redactPatch(buffer.toString('utf8')) };
}

/**
 * Record the current HEAD and dirty tree. Does not reset, stash, or edit source files.
 * Refuses to replace an existing open milestone.
 */
export function startMilestone(root, input) {
  if (!input?.id || !/^[a-z0-9][a-z0-9-]{0,60}$/.test(input.id)) {
    throw new Error('Milestone id must be a short lowercase slug.');
  }
  const paths = milestonePaths(root);
  if (existsSync(paths.active)) {
    const existing = readJson(paths.active);
    if (existing.status === 'open' && !input.replace) {
      throw new Error(`Milestone ${existing.id} is already open at ${existing.baselineSha}. Refusing to overwrite it.`);
    }
  }
  const baselineSha = git(root, ['rev-parse', 'HEAD']).trim();
  const initialStatus = visibleStatus(tryGit(root, ['status', '--porcelain=v1', '-uall']));
  const initialStaged = tryGit(root, ['diff', '--cached', '--', ...DIFF_PATHS]);
  const initialUnstaged = tryGit(root, ['diff', '--', ...DIFF_PATHS]);
  const preExistingUntracked = hashUntracked(root, untrackedPaths(initialStatus));
  mkdirSync(paths.dir, { recursive: true });
  const snapshotDir = join(paths.dir, input.id);
  mkdirSync(snapshotDir, { recursive: true });
  writeFileSync(join(snapshotDir, 'initial-staged.patch'), redactPatch(initialStaged), 'utf8');
  writeFileSync(join(snapshotDir, 'initial-unstaged.patch'), redactPatch(initialUnstaged), 'utf8');
  const milestone = {
    schemaVersion: REVIEW_SCHEMA_VERSION,
    id: input.id,
    title: input.title || input.id,
    acceptanceCriteria: input.acceptanceCriteria || [],
    requiredCommands: input.requiredCommands || [],
    status: 'open',
    startedAt: new Date().toISOString(),
    baselineSha,
    initialStatus,
    preExistingPaths: statusPaths(initialStatus),
    preExistingUntracked,
    correctionIterations: 0,
    conversationId: null,
    snapshotDir: `.cursor/milestones/${input.id}`,
  };
  writeJson(paths.active, milestone);
  return milestone;
}

export function readActiveMilestone(root) {
  const { active } = milestonePaths(root);
  if (!existsSync(active)) return null;
  return readJson(active);
}

export function saveActiveMilestone(root, milestone) {
  writeJson(milestonePaths(root).active, milestone);
}

export function collectChanges(root, milestone, runId) {
  const headSha = git(root, ['rev-parse', 'HEAD']).trim();
  const status = visibleStatus(tryGit(root, ['status', '--porcelain=v1', '-uall']));
  const committed = tryGit(root, ['diff', '--find-renames', milestone.baselineSha, 'HEAD', '--', ...DIFF_PATHS]);
  const staged = tryGit(root, ['diff', '--cached', '--find-renames', '--', ...DIFF_PATHS]);
  const unstaged = tryGit(root, ['diff', '--find-renames', '--', ...DIFF_PATHS]);
  const worktree = tryGit(root, ['diff', '--find-renames', milestone.baselineSha, '--', ...DIFF_PATHS]);
  const nameOnly = (args) =>
    tryGit(root, args)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !isReviewBookkeeping(line));
  const files = {
    committed: nameOnly(['diff', '--name-only', milestone.baselineSha, 'HEAD', '--', ...DIFF_PATHS]),
    staged: nameOnly(['diff', '--cached', '--name-only', '--', ...DIFF_PATHS]),
    unstaged: nameOnly(['diff', '--name-only', '--', ...DIFF_PATHS]),
    untracked: untrackedPaths(status),
    preExisting: milestone.preExistingPaths || [],
  };
  const previous = new Map((milestone.preExistingUntracked || []).map((entry) => [entry.path, entry.sha256]));
  const untracked = [];
  const incompleteEvidence = [];
  for (const path of files.untracked) {
    const inspected = inspectUntracked(root, path);
    const unchanged = previous.has(path) && previous.get(path) === inspected.sha256;
    if (unchanged) {
      untracked.push({ path, status: 'pre-existing-unchanged', sha256: inspected.sha256 });
      continue;
    }
    if (inspected.status === 'captured') {
      untracked.push({ path, status: 'captured', sha256: inspected.sha256, bytes: inspected.bytes, text: inspected.text });
    } else if (inspected.status === 'skipped-nonfile') {
      untracked.push({ path, status: inspected.status, reason: inspected.reason });
    } else {
      incompleteEvidence.push({ path, status: inspected.status, reason: inspected.reason });
      untracked.push({ path, status: inspected.status, sha256: inspected.sha256 || null, reason: inspected.reason });
    }
  }
  files.untracked = untracked.map((entry) => entry.path);
  const untrackedFingerprint = untracked.map((entry) => `${entry.path}:${entry.sha256 || entry.status}:${entry.reason || ''}`).join('\n');
  const worktreeFingerprint = fingerprint(JSON.stringify({ headSha, status, staged, unstaged, untrackedFingerprint }));
  const runDir = join(root, '.cursor', 'review-runs', milestone.id, runId);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, 'diff-committed.patch'), redactPatch(committed), 'utf8');
  writeFileSync(join(runDir, 'diff-staged.patch'), redactPatch(staged), 'utf8');
  writeFileSync(join(runDir, 'diff-unstaged.patch'), redactPatch(unstaged), 'utf8');
  writeFileSync(join(runDir, 'diff-worktree-vs-baseline.patch'), redactPatch(worktree), 'utf8');
  const manifest = {
    schemaVersion: REVIEW_SCHEMA_VERSION,
    milestoneId: milestone.id,
    runId,
    baselineSha: milestone.baselineSha,
    headSha,
    status,
    files,
    untracked,
    incompleteEvidence,
    worktreeFingerprint,
    collectedAt: new Date().toISOString(),
  };
  writeJson(join(runDir, 'changes.json'), manifest);
  writeJson(join(root, '.cursor', 'review-runs', milestone.id, 'latest.json'), { runId, runDir: `.cursor/review-runs/${milestone.id}/${runId}` });
  return { manifest, runDir };
}

export function evaluateGate({ milestone, manifest, review, testReport }) {
  if (!review) {
    return { ok: false, acceptance: 'incomplete', reason: 'No code-reviewer artifact exists for this run.', findings: [] };
  }
  if (review.authorRole !== 'code-reviewer') {
    return { ok: false, acceptance: 'incomplete', reason: 'Review artifact was not produced by the code-reviewer role.', findings: review.findings || [] };
  }
  if (review.baselineSha !== milestone.baselineSha || review.reviewedHeadSha !== manifest.headSha || review.worktreeFingerprint !== manifest.worktreeFingerprint) {
    return { ok: false, acceptance: 'incomplete', reason: 'Review artifact does not match the current baseline, HEAD, and worktree. A fresh review is required.', findings: review.findings || [] };
  }
  const findings = Array.isArray(review.findings) ? review.findings : [];
  const blocking = findings.filter((finding) => finding.severity === 'critical' || finding.severity === 'high');
  if (manifest.incompleteEvidence?.length) {
    const details = manifest.incompleteEvidence.map((entry) => `${entry.path} (${entry.reason})`).join('; ');
    return { ok: false, acceptance: 'incomplete', reason: `Required evidence could not be inspected: ${details}`, findings };
  }
  const verification = checkVerification(milestone, manifest, testReport);
  const testsOk = verification.ok && review.tests?.status === 'pass';
  if (review.acceptance === 'pass' && (blocking.length > 0 || !testsOk)) {
    return {
      ok: false,
      acceptance: 'incomplete',
      reason: blocking.length > 0 ? 'A passing review disagrees with blocking findings or the test report. Approval was not accepted.' : verification.reason,
      findings,
    };
  }
  if (review.acceptance === 'pass' && testsOk && blocking.length === 0) {
    return { ok: true, acceptance: 'pass', reason: 'Acceptance criteria passed for this baseline and HEAD.', findings };
  }
  if (review.acceptance === 'incomplete' || !review.acceptance) {
    return { ok: false, acceptance: 'incomplete', reason: review.summary || 'Review did not complete.', findings };
  }
  return { ok: false, acceptance: 'fail', reason: review.summary || 'Review found required corrections.', findings };
}

function findingText(finding, index) {
  const line = finding.line ? `:${finding.line}` : '';
  const evidence = String(finding.evidence || '').slice(0, 500);
  return `${index + 1}. [${finding.severity}] ${finding.file || 'unknown'}${line}\nEvidence: ${evidence}\nRequired correction: ${finding.requiredCorrection || 'See the review artifact.'}`;
}

export function followupForGate(gate, runRelativeDir) {
  const header = [
    'The milestone quality gate is not accepted. Do not treat a self-written DONE statement as acceptance.',
    `Run directory: ${runRelativeDir}`,
    `Gate: ${gate.acceptance}. ${gate.reason}`,
    'Delegate a fresh read-only code-reviewer pass and a test-runner pass against this run. Save their artifacts with node .cursor/review/record-review.mjs. Do not edit or delete prior review findings.',
    'Do not push, deploy, change DNS, or contact Trainium or the VPS.',
  ];
  const body = (gate.findings || []).slice(0, 20).map(findingText);
  return [...header, ...body].join('\n\n');
}

/**
 * Pure stop decision. status aborted or error never continues.
 * loop_count and correctionIterations both enforce the cap of 3.
 */
export function decideStop({ status, loopCount, milestone, manifest, review, testReport, runRelativeDir }) {
  if (!milestone || milestone.status !== 'open') return { output: {}, milestoneUpdate: null };
  if (status === 'aborted' || status === 'error' || status == null) {
    return { output: {}, milestoneUpdate: { ...milestone, lastStopStatus: status || 'missing' } };
  }
  const iterations = milestone.correctionIterations || 0;
  const gate = evaluateGate({ milestone, manifest, review, testReport });
  if (gate.ok) {
    return {
      output: {},
      milestoneUpdate: { ...milestone, status: 'accepted', lastStopStatus: status, closedAt: new Date().toISOString() },
    };
  }
  if ((typeof loopCount === 'number' && loopCount >= MAX_CORRECTION_ITERATIONS) || iterations >= MAX_CORRECTION_ITERATIONS) {
    return {
      output: {},
      milestoneUpdate: { ...milestone, status: 'correction-limit', lastStopStatus: status, closedAt: new Date().toISOString() },
    };
  }
  return {
    output: { followup_message: followupForGate(gate, runRelativeDir) },
    milestoneUpdate: { ...milestone, correctionIterations: iterations + 1, lastStopStatus: status, lastGate: gate.acceptance },
  };
}

export function loadReviewArtifacts(runDir) {
  const reviewPath = join(runDir, 'review.json');
  const testPath = join(runDir, 'test-report.json');
  return {
    review: existsSync(reviewPath) ? readJson(reviewPath) : null,
    testReport: existsSync(testPath) ? readJson(testPath) : null,
  };
}

/** A review written for an earlier run still counts when HEAD and the worktree fingerprint are unchanged. */
export function findFreshReview(root, milestone, manifest) {
  const base = join(root, '.cursor', 'review-runs', milestone.id);
  if (!existsSync(base)) return { review: null, testReport: null };
  const runs = readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  let found = { review: null, testReport: null };
  for (const run of runs) {
    const artifacts = loadReviewArtifacts(join(base, run.name));
    const review = artifacts.review;
    if (!review) continue;
    if (review.baselineSha === milestone.baselineSha && review.reviewedHeadSha === manifest.headSha && review.worktreeFingerprint === manifest.worktreeFingerprint) {
      found = artifacts;
    }
  }
  return found;
}

export function handleStop(root, input) {
  const milestone = readActiveMilestone(root);
  if (!milestone || milestone.status !== 'open') return {};
  if (input.conversation_id && !milestone.conversationId) {
    milestone.conversationId = input.conversation_id;
    saveActiveMilestone(root, milestone);
  }
  if (input.conversation_id && milestone.conversationId && input.conversation_id !== milestone.conversationId) return {};
  if (input.status === 'aborted' || input.status === 'error') {
    saveActiveMilestone(root, { ...milestone, lastStopStatus: input.status });
    return {};
  }
  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-stop${input.loop_count ?? 0}`;
  const { manifest, runDir } = collectChanges(root, milestone, runId);
  const { review, testReport } = findFreshReview(root, milestone, manifest);
  const decision = decideStop({
    status: input.status,
    loopCount: input.loop_count,
    milestone,
    manifest,
    review,
    testReport,
    runRelativeDir: `.cursor/review-runs/${milestone.id}/${runId}`,
  });
  if (decision.milestoneUpdate) saveActiveMilestone(root, decision.milestoneUpdate);
  writeJson(join(runDir, 'decision.json'), {
    schemaVersion: REVIEW_SCHEMA_VERSION,
    status: input.status,
    loopCount: input.loop_count ?? null,
    output: decision.output,
    at: new Date().toISOString(),
  });
  return decision.output;
}

export function checkVerification(milestone, manifest, testReport) {
  const required = milestone.requiredCommands || [];
  if (required.length === 0) return { ok: false, reason: 'Milestone does not list required verification commands.' };
  if (!testReport) return { ok: false, reason: 'Test report is missing.' };
  if (testReport.worktreeFingerprint && testReport.worktreeFingerprint !== manifest.worktreeFingerprint) return { ok: false, reason: 'Test report is stale for this worktree.' };
  if (testReport.headSha && testReport.headSha !== manifest.headSha) return { ok: false, reason: 'Test report is stale for this HEAD.' };
  const commands = Array.isArray(testReport.commands) ? testReport.commands : [];
  if (commands.length === 0) return { ok: false, reason: 'Test report lists no executed commands.' };
  for (const requiredCommand of required) {
    const match = commands.find((entry) => entry.command === requiredCommand && entry.exitCode === 0 && String(entry.summary || '').trim().length > 0);
    if (!match) return { ok: false, reason: `No successful execution with output was recorded for: ${requiredCommand}` };
  }
  if (testReport.status !== 'pass') return { ok: false, reason: 'Test report status is not pass.' };
  return { ok: true };
}

export function validateSubmittedReview(review, manifest, testReport, milestone = { requiredCommands: manifest.requiredCommands || [] }) {
  const errors = [];
  if (!review || review.schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (review?.authorRole !== 'code-reviewer') errors.push('authorRole must be code-reviewer');
  if (review?.baselineSha !== manifest.baselineSha) errors.push('baselineSha does not match this run');
  if (review?.reviewedHeadSha !== manifest.headSha) errors.push('reviewedHeadSha does not match this run');
  if (review?.worktreeFingerprint !== manifest.worktreeFingerprint) errors.push('worktreeFingerprint does not match this run');
  if (!['pass', 'fail', 'incomplete'].includes(review?.acceptance)) errors.push('acceptance must be pass, fail, or incomplete');
  if (!Array.isArray(review?.findings)) errors.push('findings must be an array');
  const blocking = (review?.findings || []).filter((finding) => finding.severity === 'critical' || finding.severity === 'high');
  if (review?.acceptance === 'pass' && blocking.length > 0) errors.push('acceptance pass cannot include critical or high findings');
  if (review?.acceptance === 'pass' && testReport?.status !== 'pass') errors.push('acceptance pass requires a passing test report in this run');
  if (review?.acceptance === 'pass') {
    const verification = checkVerification(milestone, manifest, testReport);
    if (!verification.ok) errors.push(verification.reason);
  }
  for (const finding of review?.findings || []) {
    if (!finding.severity || !finding.requiredCorrection) errors.push('each finding needs severity and requiredCorrection');
  }
  return errors;
}
