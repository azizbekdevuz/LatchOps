/** Bounds for the v2 evaluation only. Generation settings are not involved. */
export const V2_RATE_LIMIT = {
  /** One token-minute window when the server does not give a usable duration. */
  fallbackMs: 60_000,
  /** A single pause never waits longer than this, including a daily Retry-After. */
  maxWaitMs: 90_000,
  /** Gap between requests so a recovered window is not spent in a tight loop. */
  minPaceMs: 1_000,
  /** Physical retries after the recorded 429. The 429 itself stays the first attempt. */
  maxRecoveriesPerPair: 2,
  maxTotalWaitMs: 6 * 60_000,
  maxRunMs: 20 * 60_000,
} as const;

function scale(value: number, unit: string): number {
  const name = unit.toLowerCase();
  if (name === 'ms') return Math.round(value);
  if (name === 's') return Math.round(value * 1000);
  if (name === 'm') return Math.round(value * 60_000);
  return Math.round(value * 3_600_000);
}

/** Duration from a header or an error sentence. Null when the text is not a duration. */
export function parseRetryDurationMs(source: string | null | undefined, now = Date.now()): number | null {
  if (!source) return null;
  const text = source.trim();
  const embedded = text.match(/retry_after_ms=(\d+)/);
  if (embedded) return Number(embedded[1]);
  const phrase = text.match(/try again in\s+(\d+(?:\.\d+)?)\s*(ms|s|m|h)\b/i);
  if (phrase) return scale(Number(phrase[1]), phrase[2]);
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const seconds = Number(text);
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return Math.round(seconds * 1000);
  }
  const unit = text.match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h)$/i);
  if (unit) return scale(Number(unit[1]), unit[2]);
  const dated = Date.parse(text);
  if (!Number.isNaN(dated) && /[a-z]/i.test(text)) return Math.max(0, dated - now);
  return null;
}

export function boundedWaitMs(parsed: number | null, bounds: { fallbackMs: number; maxWaitMs: number } = V2_RATE_LIMIT): number {
  const value = parsed === null || !Number.isFinite(parsed) ? bounds.fallbackMs : parsed;
  return Math.min(bounds.maxWaitMs, Math.max(0, Math.round(value)));
}

export function retryDelayFromRateLimit(input: {
  retryAfter?: string | null;
  resetTokens?: string | null;
  message?: string | null;
  now?: number;
}, bounds: { fallbackMs: number; maxWaitMs: number } = V2_RATE_LIMIT): number {
  const now = input.now ?? Date.now();
  const parsed = parseRetryDurationMs(input.retryAfter, now)
    ?? parseRetryDurationMs(input.resetTokens, now)
    ?? parseRetryDurationMs(input.message, now);
  return boundedWaitMs(parsed, bounds);
}

export function isTokenRateLimit(error: string | null | undefined): boolean {
  return /Groq HTTP 429|code=rate_limit/.test(error ?? '');
}
