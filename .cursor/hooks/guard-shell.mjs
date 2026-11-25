import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyCommand } from '../review/guard-command.mjs';

function deny(message) {
  return {
    permission: 'deny',
    user_message: message,
    agent_message: `${message} This guard is supplementary. Cursor permissions and human authorization still apply.`,
  };
}

function emit(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function decode(buffer) {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.toString('utf16le');
  if (buffer.length >= 2 && buffer[1] === 0) return buffer.toString('utf16le');
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

try {
  const buffer = readFileSync(0);
  const raw = decode(buffer);
  let input;
  try {
    input = JSON.parse(raw);
  } catch (error) {
    const dir = join(process.cwd(), '.cursor', 'review-runs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'last-hook-input.txt'), raw.slice(0, 2000), 'utf8');
    emit(deny(`Hook input was not JSON (${error instanceof Error ? error.message : 'parse error'}). The command was not allowed.`));
    process.exit(0);
  }
  if (!input || typeof input.command !== 'string' || !input.command.trim()) {
    const dir = join(process.cwd(), '.cursor', 'review-runs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'last-hook-input.txt'), JSON.stringify(Object.keys(input || {})), 'utf8');
    emit(deny('Hook input has no command. The command was not allowed.'));
    process.exit(0);
  }
  emit(classifyCommand(input.command));
} catch (error) {
  process.stderr.write(`[guard-shell] ${error instanceof Error ? error.message : 'failed'}\n`);
  emit(deny('Hook input could not be classified. The command was not allowed.'));
}
