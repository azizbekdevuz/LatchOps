import { readFileSync } from 'node:fs';
import { handleStop } from '../review/review-loop.mjs';

function emit(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

try {
  const raw = readFileSync(0, 'utf8');
  const input = raw.trim() ? JSON.parse(raw) : {};
  if (input.hook_event_name && input.hook_event_name !== 'stop') {
    emit({});
    process.exit(0);
  }
  const root = Array.isArray(input.workspace_roots) && input.workspace_roots[0] ? input.workspace_roots[0] : process.cwd();
  emit(handleStop(root, input));
} catch (error) {
  process.stderr.write(`[review-stop] ${error instanceof Error ? error.message : 'failed'}\n`);
  emit({});
}
