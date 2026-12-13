import { randomUUID } from 'node:crypto';
import { usingDemoActors } from './actors';
import { reviewDb } from './db';
import { directProvider, directWireSchema } from './direct-providers';
import { accountFor, reserveFor } from './experiment-budget';
import type { BuiltPrompt } from './prompt';
import { detectSecrets } from './redact';
import { STRUCTURED_DECISION_OUTPUT_SCHEMA } from './structured-pipeline';

export const HOSTED_REVIEW_MODEL = 'claude-opus-5-5';

export function selectedReviewProvider() {
  return process.env.REVIEW_MODEL_PROVIDER === 'ollama' ? 'ollama' : 'anthropic';
}
const MAX_OUTPUT_TOKENS = 1280;
const PRICES = {
  inputUsdPerMillion: 4, outputUsdPerMillion: 20, cacheReadUsdPerMillion: 0.2,
  source: 'Anthropic standard global Opus 5.5, reviewed 2026-12-11',
};

function hostedConfiguration() {
  const key = process.env.REVIEW_ANTHROPIC_API_KEY?.trim();
  const allowance = process.env.REVIEW_ANTHROPIC_VERIFIED_ALLOWANCE_USD ?? '';
  if (selectedReviewProvider() !== 'anthropic' || usingDemoActors()
      || !key || key.startsWith('<') || /\s/.test(key) || !/^\d{1,2}(?:\.\d{1,2})?$/.test(allowance)
      || Number(allowance) <= 0 || Number(allowance) > 10) return null;
  return { key, limit: BigInt(Math.round(Number(allowance) * 100)) * 8_000_000n };
}

export function hostedReviewConfigured() {
  return hostedConfiguration() !== null;
}

type ChargeScope = {
  incidentId: string;
  snapshotId: string;
  evidenceHash: string;
  consentId: string;
  actorId: string;
};

export class HostedReviewError extends Error {}

export async function completeHostedReview(prompt: BuiltPrompt, scope: ChargeScope) {
  const config = hostedConfiguration();
  if (!config) throw new HostedReviewError('Claude is unavailable. Review the evidence locally.');
  const promptText = prompt.system + '\n' + prompt.user;
  if (detectSecrets(promptText).length || promptText.includes(config.key)) {
    throw new HostedReviewError('The prompt could not be shared safely. Review the evidence locally.');
  }
  const provider = directProvider('anthropic', {
    model: HOSTED_REVIEW_MODEL, apiKey: config.key, consent: 'granted',
    maxOutputTokens: MAX_OUTPUT_TOKENS, schema: STRUCTURED_DECISION_OUTPUT_SCHEMA,
    effort: 'low', adaptiveThinking: true, anthropicStandardGlobal: true,
  });
  const reservation = reserveFor({
    system: prompt.system, user: prompt.user, schema: directWireSchema(STRUCTURED_DECISION_OUTPUT_SCHEMA),
  }, MAX_OUTPUT_TOKENS, PRICES, false)!;
  const id = randomUUID();
  const amount = BigInt(reservation.reservedNanoUsd);
  const db = await reviewDb();
  // One write serializes balance, consent and snapshot checks across callers.
  const reserved = await db.$executeRaw`
    INSERT INTO "HostedReviewCharge" ("id", "incidentId", "consentId", "model", "reservedNanoUsd", "chargedNanoUsd", "state")
    SELECT ${id}, ${scope.incidentId}, ${scope.consentId}, ${HOSTED_REVIEW_MODEL}, ${amount}, ${amount}, 'reserved'
    WHERE COALESCE((SELECT SUM("chargedNanoUsd") FROM "HostedReviewCharge"), 0) + ${amount} <= ${config.limit}
      AND NOT EXISTS (SELECT 1 FROM "HostedReviewCharge" WHERE "state" = 'blocked')
      AND EXISTS (
        SELECT 1 FROM "ConsentRecord"
        WHERE "id" = ${scope.consentId} AND "incidentId" = ${scope.incidentId} AND "actorId" = ${scope.actorId}
          AND "snapshotId" = ${scope.snapshotId} AND "evidenceHash" = ${scope.evidenceHash} AND "revokedAt" IS NULL
          AND "provider" = 'anthropic' AND "model" = ${HOSTED_REVIEW_MODEL} AND "scope" = 'redacted_evidence_only'
      )
      AND ${scope.snapshotId} = (
        SELECT "id" FROM "EvidenceSnapshotRecord" WHERE "incidentId" = ${scope.incidentId}
        ORDER BY "createdAt" DESC, "id" DESC LIMIT 1
      )
  `;
  if (!reserved) throw new HostedReviewError('Claude spending or consent checks blocked this request. Review the evidence locally.');

  try {
    const result = await provider.complete(prompt);
    const billing = accountFor(result, reservation, PRICES);
    const expectedBilling = result.actualModel === HOSTED_REVIEW_MODEL
      && (!result.serviceTier || result.serviceTier === 'standard')
      && (!result.inferenceGeo || result.inferenceGeo === 'global')
      && (!result.speed || result.speed === 'standard');
    const charged = billing.estimatedCostUsd === null ? amount : BigInt(Math.ceil(billing.estimatedCostUsd * 1e9));
    const settled = expectedBilling && !billing.billingError && charged <= amount + 1n;
    await db.hostedReviewCharge.update({
      where: { id }, data: {
        state: settled ? 'settled' : 'blocked', settledAt: new Date(),
        chargedNanoUsd: settled || charged > amount ? charged : amount,
      },
    });
    if (settled) {
      if (result.raw.includes(config.key)) return { ...result, raw: '', stopReason: 'sensitive_output' };
      return result;
    }
  } catch {
    // On ambiguous or failed requests, hold the reservation and stop future dispatch.
    await db.hostedReviewCharge.updateMany({
      where: { id, state: 'reserved' }, data: { state: 'blocked', settledAt: new Date() },
    });
  }
  throw new HostedReviewError('Claude failed or its usage could not be verified. Review the evidence locally.');
}
