ALTER TABLE "ConsentRecord" ADD COLUMN "model" TEXT;

CREATE TABLE "HostedReviewCharge" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "incidentId" TEXT NOT NULL,
  "consentId" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "reservedNanoUsd" BIGINT NOT NULL CHECK ("reservedNanoUsd" > 0),
  "chargedNanoUsd" BIGINT NOT NULL CHECK ("chargedNanoUsd" >= 0),
  "state" TEXT NOT NULL CHECK ("state" IN ('reserved', 'settled', 'blocked')),
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "settledAt" DATETIME
);

CREATE INDEX "HostedReviewCharge_state_idx" ON "HostedReviewCharge" ("state");
