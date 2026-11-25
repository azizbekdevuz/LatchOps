import { startMilestone } from './review-loop.mjs';

const args = process.argv.slice(2);
function flag(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

const id = flag('--id');
const title = flag('--title') || id;
const criteriaRaw = flag('--criteria') || '';
const acceptanceCriteria = criteriaRaw.split('|').map((item) => item.trim()).filter(Boolean);
const requiredCommands = args.flatMap((arg, index) => (arg === '--require' ? [args[index + 1]] : [])).filter(Boolean);
const replace = args.includes('--replace');

try {
  const milestone = startMilestone(process.cwd(), { id, title, acceptanceCriteria, requiredCommands, replace });
  process.stdout.write(`Milestone ${milestone.id} started at ${milestone.baselineSha}.\n`);
  process.stdout.write('Pre-existing dirty paths were recorded and were not modified.\n');
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : 'Could not start milestone'}\n`);
  process.exit(1);
}
