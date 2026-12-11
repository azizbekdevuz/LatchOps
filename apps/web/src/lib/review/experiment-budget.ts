import type { LlmResult } from './llm';

export interface TokenPrices {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  cacheReadUsdPerMillion?: number;
  source: string;
}

export interface Reservation {
  inputTokenCeiling: number;
  outputTokenCeiling: number;
  reservedNanoUsd: number;
}

const NANOS = 1_000_000_000;
export const usd = (nanoUsd: number) => nanoUsd / NANOS;
const nanos = (amount: number) => Math.round(amount * NANOS);

function cost(input: number, output: number, prices: TokenPrices) {
  return Math.ceil((input * prices.inputUsdPerMillion + output * prices.outputUsdPerMillion) * 1000);
}

/** Conservative planning estimate, not a tokenizer or a provider billing guarantee. */
export function reserveFor(promptAndSchema: unknown, maxOutputTokens: number, prices: TokenPrices | null, local: boolean): Reservation | null {
  const inputTokenCeiling = Buffer.byteLength(JSON.stringify(promptAndSchema), 'utf8') + 2048;
  if (!local && (!prices || !Number.isFinite(prices.inputUsdPerMillion) || !Number.isFinite(prices.outputUsdPerMillion)
      || prices.inputUsdPerMillion <= 0 || prices.outputUsdPerMillion <= 0)) return null;
  return {
    inputTokenCeiling,
    outputTokenCeiling: maxOutputTokens,
    reservedNanoUsd: local ? 0 : cost(inputTokenCeiling, maxOutputTokens, prices!),
  };
}

const wholeTokens = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function accountFor(result: LlmResult, reservation: Reservation, prices: TokenPrices | null) {
  if (!prices) return { estimatedCostUsd: null, billingError: null };
  const { promptTokens, outputTokens, reasoningTokens, costUsd } = result;
  if (!wholeTokens(promptTokens) || !wholeTokens(outputTokens)
      || (reasoningTokens != null && (!wholeTokens(reasoningTokens) || reasoningTokens > outputTokens))
      || (result.cacheWriteTokens ?? 0) !== 0
      || (result.provider === 'openrouter' && (costUsd == null || !Number.isFinite(costUsd) || costUsd < 0))) {
    return { estimatedCostUsd: null, billingError: 'Missing or unverifiable billing usage' };
  }
  // Cache credits affect the recorded estimate, never the reservation. Thinking is included in output.
  const cacheRead = result.provider === 'anthropic' && prices.cacheReadUsdPerMillion !== undefined ? result.cacheReadTokens ?? 0 : 0;
  if (!wholeTokens(cacheRead) || cacheRead > promptTokens) return { estimatedCostUsd: null, billingError: 'Invalid cache read usage' };
  const estimated = Math.ceil(((promptTokens - cacheRead) * prices.inputUsdPerMillion
    + cacheRead * (prices.cacheReadUsdPerMillion ?? 0) + outputTokens * prices.outputUsdPerMillion) * 1000);
  const conservative = Math.max(estimated, costUsd == null ? 0 : Math.ceil(costUsd * NANOS));
  const exceeded = promptTokens > reservation.inputTokenCeiling || outputTokens > reservation.outputTokenCeiling
    || conservative > reservation.reservedNanoUsd;
  return { estimatedCostUsd: usd(conservative), billingError: exceeded ? 'Usage exceeded reserved ceiling' : null };
}

export function createExperimentLedger(budgetUsd: number, maxRequests: number) {
  const projectedLimit = Math.floor(nanos(budgetUsd) * 0.8);
  let reservedNanoUsd = 0;
  let requests = 0;
  return {
    projectedLimit,
    get totals() { return { requests, reservedUsd: usd(reservedNanoUsd), projectedLimitUsd: usd(projectedLimit) }; },
    reserve(entry: Reservation) {
      if (requests >= maxRequests) throw new Error('Experiment request limit reached');
      if (reservedNanoUsd + entry.reservedNanoUsd > projectedLimit) throw new Error('Experiment spending guard exhausted');
      reservedNanoUsd += entry.reservedNanoUsd;
      requests++;
    },
  };
}
