import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, validateSubmittedReview, writeJson } from './review-loop.mjs';

const args = process.argv.slice(2);
const runFlag = args.indexOf('--run');
const runDir = runFlag >= 0 ? args[runFlag + 1] : '';
if (!runDir) {
  process.stderr.write('Usage: node .cursor/review/record-review.mjs --run .cursor/review-runs/<milestone>/<run>\n');
  process.exit(1);
}
const root = process.cwd();
const absolute = join(root, runDir);
const changesPath = join(absolute, 'changes.json');
const reviewPath = join(absolute, 'review.json');
if (!existsSync(changesPath)) {
  process.stderr.write('This run has no changes.json. Refusing to invent a review.\n');
  process.exit(1);
}
if (existsSync(reviewPath)) {
  process.stderr.write('A review.json already exists for this run. Fresh corrections require a new run. Refusing to overwrite findings.\n');
  process.exit(1);
}
const raw = readFileSync(0, 'utf8');
let review;
try {
  review = JSON.parse(raw);
} catch {
  process.stderr.write('Review stdin is not JSON. Nothing was written.\n');
  process.exit(1);
}
const manifest = readJson(changesPath);
const testPath = join(absolute, 'test-report.json');
const testReport = existsSync(testPath) ? readJson(testPath) : null;
const milestonePath = join(root, '.cursor', 'milestones', 'active.json');
const milestone = existsSync(milestonePath) ? readJson(milestonePath) : { requiredCommands: [] };
const errors = validateSubmittedReview(review, manifest, testReport, milestone);
if (errors.length > 0) {
  process.stderr.write(`Review rejected: ${errors.join('; ')}\n`);
  process.exit(1);
}
writeJson(reviewPath, review);
process.stdout.write(`Recorded review for ${manifest.headSha}.\n`);
