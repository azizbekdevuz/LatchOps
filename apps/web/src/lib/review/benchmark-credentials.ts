import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const KEYS = {
  anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY', groq: 'GROQ_API_KEY',
} as const;
type HostedProvider = keyof typeof KEYS;

/** Reads only for the standalone runner. No process.env mutation or logging. */
export function benchmarkCredentials(path: string, env: Readonly<Record<string, string | undefined>> = process.env) {
  let source: string | undefined;
  try {
    source = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Cannot read benchmark credential file');
  }
  let file: Record<string, string | undefined> = {};
  try {
    if (source !== undefined) file = parseEnv(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Cannot parse benchmark credential file');
  }
  const names = [...Object.values(KEYS), 'ATHROPIC_API_KEY'];
  const configured = (value: string | undefined) => value?.trim() || undefined;
  const value = (name: string) => configured(env[name]) ?? configured(file[name]);
  return {
    get(provider: HostedProvider) {
      return value(KEYS[provider]) ?? (provider === 'anthropic' ? value('ATHROPIC_API_KEY') : undefined);
    },
    // Scan for both spellings, even when the fallback is not used for transport.
    secrets: [...new Set(names.flatMap((key) => [configured(env[key]), configured(file[key])].filter((item): item is string => Boolean(item))))],
  };
}
